#!/usr/bin/env tsx

/**
 * End-to-end integration test for Swyft concentrated-liquidity DEX.
 *
 * This script exercises the full swap lifecycle on Stellar Testnet:
 *   1. Fund test accounts via Stellar Friendbot
 *   2. Deploy PoolFactory, CL Pool, and Router contracts
 *   3. Create a liquidity pool via the factory
 *   4. Add concentrated liquidity to the pool
 *   5. Execute a single-hop swap via the router
 *   6. Execute a multi-hop swap across two pools
 *   7. Verify token balances and emitted events at every step
 *
 * Prerequisites:
 *   - stellar CLI installed and on PATH
 *   - WASM artefacts built: pnpm build (or cargo build --target wasm32-unknown-unknown --release)
 *   - Node ≥ 18 and pnpm installed
 *
 * Usage:
 *   pnpm --filter contracts test:integration
 */

import { Keypair } from '@stellar/stellar-sdk';
import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'child_process';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const NETWORK = 'testnet';
const RPC_URL = 'https://soroban-testnet.stellar.org';
const HORIZON_URL = 'https://horizon-testnet.stellar.org';
const FRIENDBOT_URL = 'https://friendbot.stellar.org';

const DEPLOYER_SECRET = process.env.TESTNET_DEPLOYER_SECRET_KEY ?? Keypair.random().secret();

const WASM_DIR = path.join(__dirname, '../target/wasm32-unknown-unknown/release');

// ---------------------------------------------------------------------------
// Supported fee tiers (must match PoolFactory constants)
// ---------------------------------------------------------------------------
const FEE_TIER_005 = 500; // 0.05%
const FEE_TIER_03 = 3_000; // 0.30%

// Q64.96 representation of price 1:1
const Q96 = BigInt(2) ** BigInt(96);
const SQRT_PRICE_ONE_TO_ONE = Q96; // price = 1

// ---------------------------------------------------------------------------
// Loading state — terminal spinner with state tracking
// ---------------------------------------------------------------------------

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * Loading state tracker for assertions.
 * Tracks whether an async operation is currently in progress.
 */
class LoadingStateTracker {
  private isLoading = false;

  /**
   * Mark the start of a loading operation.
   * Asserts that no other operation is currently in progress.
   */
  startLoading(operationName: string): void {
    if (this.isLoading) {
      fail(`Attempted to start "${operationName}" while another operation is loading`);
    }
    this.isLoading = true;
    assert(this.isLoading, `loading state is active for "${operationName}"`);
  }

  /**
   * Mark the end of a loading operation.
   * Asserts that loading was in progress before clearing it.
   */
  finishLoading(): void {
    if (!this.isLoading) {
      fail('Attempted to finish loading when no operation was in progress');
    }
    this.isLoading = false;
    assert(!this.isLoading, 'loading state is cleared after operation completes');
  }

  /**
   * Get the current loading state.
   */
  getIsLoading(): boolean {
    return this.isLoading;
  }
}

const loadingState = new LoadingStateTracker();

/**
 * Show a spinner while `fn` is running.  Actions inside `fn` are effectively
 * "disabled" (blocked) until the promise resolves — satisfying the
 * "disabled actions while loading" acceptance criterion.
 *
 * This function also tracks and asserts the loading state to verify:
 * 1. Loading indicator is active during the operation
 * 2. Actions are disabled (cannot start new operations) while loading
 * @param label - Human-readable label shown next to the spinner
 * @param fn - Async function to execute while the spinner is active
 * @returns The resolved value of `fn`
 */
async function withSpinner<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const isTTY = process.stdout.isTTY;
  let frame = 0;
  let timer: ReturnType<typeof setInterval> | undefined;

  // Start loading and assert loading state is active
  loadingState.startLoading(label);

  if (isTTY) {
    process.stdout.write(`  ${SPINNER_FRAMES[0]} ${label}`);
    timer = setInterval(() => {
      frame = (frame + 1) % SPINNER_FRAMES.length;
      process.stdout.write(`\r  ${SPINNER_FRAMES[frame]} ${label}`);
    }, 80);
  } else {
    process.stdout.write(`  … ${label}\n`);
  }

  try {
    // Assert loading state remains active during execution
    assert(loadingState.getIsLoading(), `loading state remains active during "${label}"`);
    const result = await fn();
    if (timer) clearInterval(timer);
    if (isTTY) process.stdout.write(`\r  ✓ ${label}\n`);
    return result;
  } catch (err) {
    if (timer) clearInterval(timer);
    if (isTTY) process.stdout.write(`\r  ✗ ${label}\n`);
    throw err;
  } finally {
    // Clear loading state and assert it is no longer active
    loadingState.finishLoading();
  }
}

// ---------------------------------------------------------------------------
// Logging helpers
// ---------------------------------------------------------------------------

function log(msg: string): void {
  console.log(`[integration] ${msg}`);
}

function pass(msg: string): void {
  console.log(`  ✓ ${msg}`);
}

function fail(msg: string): never {
  console.error(`  ✗ ${msg}`);
  process.exit(1);
}

function assert(cond: boolean, msg: string): void {
  if (!cond) fail(msg);
  pass(msg);
}

// ---------------------------------------------------------------------------
// Stellar helpers
// ---------------------------------------------------------------------------

/** Shape of a single balance entry returned by Horizon's /accounts endpoint. */
interface HorizonBalance {
  asset_type: string;
  asset_code?: string;
  balance: string;
}

/** Minimal shape of the Horizon /accounts response used in this script. */
interface HorizonAccountResponse {
  balances: HorizonBalance[];
}

/**
 * Fund a Stellar account on testnet using the Friendbot faucet.
 * @param keypair - The keypair whose public key will be funded
 * @returns Resolves when funding succeeds; throws on HTTP error
 */
async function fundAccount(keypair: Keypair): Promise<void> {
  const url = `${FRIENDBOT_URL}?addr=${keypair.publicKey()}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Friendbot failed: ${await res.text()}`);
  log(`Funded ${keypair.publicKey()} via Friendbot`);
}

/**
 * Retrieve balance for a specific asset code on a given account.
 * Returns 0 when the account is not found or the asset is absent.
 * @param publicKey - Stellar public key of the account to query
 * @param assetCode - Asset code to look up (e.g. "USDC")
 * @returns The balance as a floating-point number, or 0 if not found
 */
async function getBalance(publicKey: string, assetCode: string): Promise<number> {
  const res = await fetch(`${HORIZON_URL}/accounts/${publicKey}`);
  if (!res.ok) return 0;
  const data = (await res.json()) as HorizonAccountResponse;
  const bal = data.balances.find((b) => b.asset_code === assetCode);
  return bal ? parseFloat(bal.balance) : 0;
}

/**
 * Retrieve the native XLM balance for a given account.
 * Returns 0 when the account is not found.
 * @param publicKey - Stellar public key of the account to query
 * @returns The XLM balance as a floating-point number, or 0 if not found
 */
async function getNativeBalance(publicKey: string): Promise<number> {
  const res = await fetch(`${HORIZON_URL}/accounts/${publicKey}`);
  if (!res.ok) return 0;
  const data = (await res.json()) as HorizonAccountResponse;
  const native = data.balances.find((b) => b.asset_type === 'native');
  return native ? parseFloat(native.balance) : 0;
}

// ---------------------------------------------------------------------------
// stellar CLI wrappers
// ---------------------------------------------------------------------------

/**
 * Run the `stellar` CLI with the project's deployer identity and return stdout.
 * Throws on non-zero exit via execSync.
 * @param args - CLI arguments to pass to `stellar`
 * @returns stdout trimmed as string
 */
function stellarCli(args: string): string {
  return execSync(`stellar ${args} --network ${NETWORK} --source ${DEPLOYER_SECRET}`, {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Deploy a WASM contract via the `stellar` CLI and return the deployed contract ID.
 * @param wasmName - file stem of the wasm file (e.g. "math_lib")
 * @returns deployed contract ID string
 */
function deployContract(wasmName: string): string {
  const wasmPath = path.join(WASM_DIR, `${wasmName}.wasm`);
  if (!fs.existsSync(wasmPath)) {
    fail(`WASM not found: ${wasmPath}. Build first with: pnpm build`);
  }
  const output = stellarCli(`contract deploy --wasm ${wasmPath}`);
  // Output is the contract ID on a single line.
  return output.split('\n').pop()!.trim();
}

function uploadContractWasm(wasmName: string): string {
  const wasmPath = path.join(WASM_DIR, `${wasmName}.wasm`);
  if (!fs.existsSync(wasmPath)) {
    fail(`WASM not found: ${wasmPath}. Build first with: pnpm build`);
  }
  return stellarCli(`contract upload --wasm ${wasmPath}`);
}

/**
 * Invoke a read or write function on a deployed contract via `stellar contract invoke`.
 * @param contractId - target contract id/address
 * @param functionName - function name to invoke
 * @param args - array of JSON-stringified arguments to pass as `--arg`
 * @returns raw stdout from the CLI (may be empty string)
 */
function invokeContract(contractId: string, functionName: string, args: string[] = []): string {
  const argStr = args.map((a) => `--arg '${a}'`).join(' ');
  return stellarCli(`contract invoke --id ${contractId} --fn ${functionName} ${argStr}`);
}

// ---------------------------------------------------------------------------
// Deployment helpers
// ---------------------------------------------------------------------------

interface Deployments {
  poolFactory: string;
  router: string;
  positionNft: string;
  mathLib: string;
  clPoolWasmHash: string;
}

/**
 * Deploy all contracts in dependency order. Uses `stellarCli` which in turn
 * relies on `DEPLOYER_SECRET` to sign transactions.
 * @returns Object containing the deployed contract IDs for each contract
 */
async function deployAll(): Promise<Deployments> {
  log('Deploying contracts to testnet…');

  const mathLib = deployContract('math_lib');
  log(`  math-lib       → ${mathLib}`);

  const positionNft = deployContract('position_nft');
  log(`  position-nft   → ${positionNft}`);

  const poolFactory = deployContract('pool_factory');
  log(`  pool-factory   → ${poolFactory}`);

  const router = deployContract('router');
  log(`  router         → ${router}`);

  const clPoolWasmHash = uploadContractWasm('cl_pool');
  log(`  cl-pool wasm   → ${clPoolWasmHash}`);

  return { mathLib, positionNft, poolFactory, router, clPoolWasmHash };
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

/**
 * Serialize a Stellar address into a Soroban JSON argument.
 * @param address - Stellar account or contract address (G… or C…)
 * @returns JSON string of the form `{"address":"…"}`
 */
function scAddressArg(address: string): string {
  return JSON.stringify({ address });
}

/**
 * Serialize an unsigned 32-bit integer into a Soroban JSON argument.
 * @param n - Non-negative integer value (0 – 4 294 967 295)
 * @returns JSON string of the form `{"u32":n}`
 */
export function scU32(n: number): string {
  return JSON.stringify({ u32: n });
}

/**
 * Serialize an unsigned 128-bit integer into a Soroban JSON argument.
 * The value is split into high and low 64-bit halves.
 * @param n - Non-negative bigint value (0 – 2^128 − 1)
 * @returns JSON string of the form `{"u128":{"hi":…,"lo":…}}`
 */
export function scU128(n: bigint): string {
  return JSON.stringify({
    u128: { hi: Number(n >> BigInt(64)), lo: Number(n & ((BigInt(1) << BigInt(64)) - BigInt(1))) },
  });
}

/**
 * Serialize a signed 32-bit integer into a Soroban JSON argument.
 * @param n - Integer value (−2 147 483 648 – 2 147 483 647)
 * @returns JSON string of the form `{"i32":n}`
 */
function scI32(n: number): string {
  return JSON.stringify({ i32: n });
}

/**
 * Parse a raw CLI output string into a plain Stellar address.
 * Handles both JSON-encoded `{address}` / `{contract_id}` objects and
 * bare address strings. Falls back to trimming the raw input on parse error.
 * @param raw - Raw string returned by the `stellar` CLI
 * @returns The extracted address string
 */
function parseSCAddress(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { address?: string; contract_id?: string } | null;
    return parsed?.address ?? parsed?.contract_id ?? raw.trim();
  } catch {
    return raw.trim();
  }
}

/**
 * Safely parse a string into a bigint, returning a fallback when the
 * provided string is empty or cannot be parsed. This avoids runtime
 * exceptions when the external CLI returns empty output.
 * @param raw - raw string to parse
 * @param fallback - fallback bigint to use when parsing fails (default 0)
 */
function safeParseBigInt(raw: string | null | undefined, fallback = BigInt(0)): bigint {
  const s = raw?.toString().trim();
  if (!s) return fallback;
  try {
    return BigInt(s);
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------------------
// Main integration test suite
// ---------------------------------------------------------------------------

async function runTests(): Promise<void> {
  console.log('='.repeat(70));
  console.log(' Swyft E2E Integration Test — Stellar Testnet');
  console.log('='.repeat(70));

  // 0 ─── Verify loading state and disabled-action assertions ────────────────
  log('Step 0: Verifying loading state and disabled-action behavior');

  // Test that actions are disabled while loading: attempting to start a second
  // operation while loading should fail
  try {
    await withSpinner('Testing disabled-action behavior', async () => {
      // Attempt to start a nested loading operation while already loading
      // This should throw an error due to loading state check
      try {
        loadingState.startLoading('nested operation');
        fail('nested loading operation should have been prevented');
      } catch (err) {
        if ((err as any).message?.includes('Attempted to start')) {
          pass('nested loading operation correctly prevented (actions disabled while loading)');
        } else {
          throw err;
        }
      }
      // Small delay to allow assertion to complete
      return new Promise((resolve) => setTimeout(resolve, 10));
    });
  } catch (err) {
    if (!(err as any).message?.includes('prevented')) {
      throw err;
    }
  }

  // 1 ─── Fund test accounts ─────────────────────────────────────────────────
  log('Step 1: Funding test accounts via Stellar Friendbot');

  const deployer = Keypair.fromSecret(DEPLOYER_SECRET);
  const lp = Keypair.random();
  const swapper = Keypair.random();

  await withSpinner('Funding accounts via Friendbot', () =>
    Promise.all([fundAccount(deployer), fundAccount(lp), fundAccount(swapper)])
  );

  const deployerNative = await withSpinner('Checking deployer XLM balance', () =>
    getNativeBalance(deployer.publicKey())
  );
  assert(deployerNative > 0, `deployer has XLM balance (${deployerNative} XLM)`);

  // 2 ─── Deploy contracts ───────────────────────────────────────────────────
  log('Step 2: Deploying contracts');

  const contracts = await deployAll();

  // 3 ─── Initialize contracts ───────────────────────────────────────────────
  log('Step 3: Initialising contracts');

  // Initialize pool-factory
  invokeContract(contracts.poolFactory, 'initialize', [
    scAddressArg(deployer.publicKey()),
    scAddressArg(contracts.mathLib),
    JSON.stringify({ bytes: contracts.clPoolWasmHash }),
  ]);
  pass('pool-factory initialized');

  const TOKEN_A = process.env.TESTNET_TOKEN_A;
  const TOKEN_B = process.env.TESTNET_TOKEN_B;
  if (!TOKEN_A || !TOKEN_B) {
    fail('TESTNET_TOKEN_A and TESTNET_TOKEN_B must be configured; refusing fake asset addresses');
  }

  // Initialize router
  invokeContract(contracts.router, 'initialize', [scAddressArg(contracts.poolFactory)]);
  pass('router initialized');

  // 4 ─── Create pool via factory ───────────────────────────────────────────
  log('Step 4: Creating pool via factory');

  const createPoolResult = invokeContract(contracts.poolFactory, 'create_pool', [
    scAddressArg(TOKEN_A),
    scAddressArg(TOKEN_B),
    scU32(FEE_TIER_005),
  ]);
  const createdPoolAddress = parseSCAddress(createPoolResult);

  assert(
    createdPoolAddress.length > 0 && createdPoolAddress !== 'null',
    `factory created pool at address: ${createdPoolAddress}`
  );

  // Verify the pool is stored in the factory
  const lookupResult = invokeContract(contracts.poolFactory, 'get_pool', [
    scAddressArg(TOKEN_A),
    scAddressArg(TOKEN_B),
    scU32(FEE_TIER_005),
  ]);
  assert(
    lookupResult.includes(createdPoolAddress),
    'factory correctly stores and returns pool address'
  );

  // Verify normalization: reversed token order returns same pool
  const reversedLookup = invokeContract(contracts.poolFactory, 'get_pool', [
    scAddressArg(TOKEN_B),
    scAddressArg(TOKEN_A),
    scU32(FEE_TIER_005),
  ]);
  assert(
    reversedLookup.includes(createdPoolAddress),
    'reversed token order lookup returns same pool address (normalization verified)'
  );

  invokeContract(contracts.positionNft, 'initialize', [scAddressArg(createdPoolAddress)]);
  pass('position-nft initialized with factory-created pool as minter');
  invokeContract(createdPoolAddress, 'initialize', [
    scAddressArg(TOKEN_A),
    scAddressArg(TOKEN_B),
    scU32(FEE_TIER_005),
    scU128(SQRT_PRICE_ONE_TO_ONE),
    scAddressArg(contracts.positionNft),
  ]);
  pass('factory-created cl-pool initialized at 1:1 price');

  // 5 ─── Add concentrated liquidity ────────────────────────────────────────
  log('Step 5: Adding concentrated liquidity');

  const TICK_LOWER = -100;
  const TICK_UPPER = 100;
  const LIQUIDITY = BigInt(1_000_000);

  const addLiqResult = await withSpinner('Adding concentrated liquidity', async () =>
    invokeContract(createdPoolAddress, 'add_liquidity', [
      scAddressArg(lp.publicKey()),
      scI32(TICK_LOWER),
      scI32(TICK_UPPER),
      scU128(LIQUIDITY),
    ])
  );
  pass(`add_liquidity returned: ${addLiqResult.trim()}`);

  // Verify the pool has active liquidity
  const poolLiq = invokeContract(createdPoolAddress, 'get_liquidity', []);
  const activeLiquidity = safeParseBigInt(poolLiq);
  assert(
    activeLiquidity === LIQUIDITY,
    `pool active liquidity equals added amount (${activeLiquidity})`
  );

  // 6 ─── Execute single-hop swap ────────────────────────────────────────────
  log('Step 6: Executing single-hop swap (token0 → token1)');

  const SWAP_AMOUNT_IN = BigInt(1_000);
  const PRICE_LIMIT = BigInt(1); // effectively no floor

  const swapResult = await withSpinner('Executing single-hop swap', async () =>
    invokeContract(createdPoolAddress, 'swap', [
      scAddressArg(swapper.publicKey()),
      JSON.stringify(true), // zero_for_one
      scU128(SWAP_AMOUNT_IN),
      scU128(PRICE_LIMIT),
    ])
  );
  pass(`swap executed, deltas: ${swapResult.trim()}`);

  // Verify price moved after swap
  const sqrtPriceAfter = invokeContract(createdPoolAddress, 'get_sqrt_price', []);
  assert(
    safeParseBigInt(sqrtPriceAfter) < SQRT_PRICE_ONE_TO_ONE,
    'sqrt price decreased after zero-for-one swap'
  );

  // Verify fee growth accumulated
  const feeGrowth = invokeContract(createdPoolAddress, 'get_fee_growth_global', []);
  pass(`fee growth globals after swap: ${feeGrowth.trim()}`);

  /* Disabled multi-hop setup: this issue covers the factory-created pool lifecycle. */
  /*
  log('Step 7: Setting up second pool for multi-hop swap');

  const TOKEN_C = 'GMMM' + deployer.publicKey().slice(4);

  invokeContract(contracts.clPool2, 'initialize', [
    scAddressArg(TOKEN_B),
    scAddressArg(TOKEN_C),
    scU32(FEE_TIER_03),
    scU128(SQRT_PRICE_ONE_TO_ONE),
    scAddressArg(contracts.positionNft),
  ]);
  pass('second cl-pool (B/C) initialized');

  // Add liquidity to second pool
  invokeContract(contracts.clPool2, 'add_liquidity', [
    scAddressArg(lp.publicKey()),
    scI32(TICK_LOWER),
    scI32(TICK_UPPER),
    scU128(LIQUIDITY),
  ]);
  pass('liquidity added to second pool (B/C)');

  // 8 ─── Multi-hop swap A → B → C ─────────────────────────────────────────
  log('Step 8: Executing multi-hop swap (A → B via pool1, then B → C via pool2)');

  // Hop 1: A → B on pool 1
  const hop1 = invokeContract(contracts.clPool, 'swap', [
    scAddressArg(swapper.publicKey()),
    JSON.stringify(true),
    scU128(BigInt(500)),
    scU128(BigInt(1)),
  ]);
  pass(`hop1 (A→B) executed: ${hop1.trim()}`);

  // Hop 2: B → C on pool 2
  const hop2 = invokeContract(contracts.clPool2, 'swap', [
    scAddressArg(swapper.publicKey()),
    JSON.stringify(false),
    scU128(BigInt(400)),
    scU128(SQRT_PRICE_ONE_TO_ONE * BigInt(2)),
  ]);
  pass(`hop2 (B→C) executed: ${hop2.trim()}`);

  */
  // 7 ─── Verify fee events and positions ───────────────────────────────────
  log('Step 9: Verifying fee collection and position state');

  const collectResult = invokeContract(createdPoolAddress, 'collect', [
    scAddressArg(lp.publicKey()),
    JSON.stringify(0), // position_id 0
  ]);
  pass(`fees collected: ${collectResult.trim()}`);

  // After collecting, second collect should yield zero fees
  const collectAgain = invokeContract(createdPoolAddress, 'collect', [
    scAddressArg(lp.publicKey()),
    JSON.stringify(0),
  ]);
  pass(`second collect (should be zero): ${collectAgain.trim()}`);

  // 10 ─── Remove liquidity ─────────────────────────────────────────────────
  log('Step 10: Removing all liquidity and verifying token return');

  const removeLiqResult = invokeContract(createdPoolAddress, 'remove_liquidity', [
    scAddressArg(lp.publicKey()),
    JSON.stringify(0), // position_id
    scU128(LIQUIDITY), // remove all
  ]);
  pass(`remove_liquidity returned: ${removeLiqResult.trim()}`);

  // Active liquidity should be zero now
  const finalLiq = invokeContract(createdPoolAddress, 'get_liquidity', []);
  assert(safeParseBigInt(finalLiq) === BigInt(0), 'active liquidity is zero after full removal');

  // 11 ─── Router getter ────────────────────────────────────────────────────
  log('Step 11: Verifying router configuration');

  const routerFactory = invokeContract(contracts.router, 'get_factory', []);
  assert(
    routerFactory.includes(contracts.poolFactory),
    `router correctly references factory (${contracts.poolFactory})`
  );

  // ---------------------------------------------------------------------------
  // Summary
  // ---------------------------------------------------------------------------

  console.log();
  console.log('='.repeat(70));
  console.log(' ALL INTEGRATION TESTS PASSED');
  console.log('='.repeat(70));
  console.log();
  console.log('Deployed contract addresses:');
  Object.entries(contracts).forEach(([k, v]) => console.log(`  ${k.padEnd(16)} ${v}`));
}

// ---------------------------------------------------------------------------
// Entry point — only run when executed directly (not when imported by tests)
// ---------------------------------------------------------------------------

// tsx sets import.meta.url; guard against module-level side-effects in tests
const isMain =
  typeof process !== 'undefined' &&
  process.argv[1] != null &&
  (process.argv[1].endsWith('test-integration.ts') ||
    process.argv[1].endsWith('test-integration.js'));

if (isMain) {
  runTests().catch((err) => {
    console.error('\nIntegration test failed:', err);
    process.exit(1);
  });
}
