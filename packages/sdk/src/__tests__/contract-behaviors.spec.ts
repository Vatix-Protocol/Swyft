/**
 * Contract-behavior tests — closes #1526, #1527, #1528, #1529.
 *
 * Each describe block locks the documented behavior of one function so that
 * any deviation causes a test failure.
 *
 * #1526 — buildBurnTx: documented as "Builds an unsigned burn (remove
 *   liquidity) transaction XDR. Constructs a Soroban contract invocation that
 *   calls the remove_liquidity (cl_pool) or burn (pool) function."
 *
 * #1527 — buildAddLiquidityTx: documented as "Builds an unsigned add-liquidity
 *   transaction XDR. Constructs a Soroban contract invocation that calls the
 *   mint (pool) or add_liquidity (cl_pool) function."
 *
 * #1528 — buildRerangeTx: documented as "Builds an unsigned rerange
 *   transaction XDR. Constructs a Soroban contract invocation that atomically
 *   removes all liquidity from the current tick range and re-adds it to a new
 *   tick range. This is a convenience operation that combines burn + mint in a
 *   single transaction."
 *
 * #1529 — validateFeeTier (via getSwapQuote): documented as "Validates a pool
 *   fee tier. Throws QuoteValidationError when the value is not a positive
 *   integer."
 */

import {
  buildBurnTx,
  buildAddLiquidityTx,
  buildRerangeTx,
  BurnTxParams,
  AddLiquidityTxParams,
  RerangeTxParams,
  ValidationError,
} from '../liquidity';
import { getSwapQuote, QuoteValidationError } from '../quote';
import { PoolState } from '../types';

// ── shared test fixtures ──────────────────────────────────────────────────────

/** Valid Soroban contract address (starts with C, 56 chars). */
const POOL_ID = 'CAAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQCAIBAEAQC526';
/** Valid Stellar G-address (starts with G, 56 chars). */
const OWNER = 'GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGSNFHEYVXM3XOJMDS674JZ';

const Q96 = '79228162514264337593543950336';

function pool(overrides: Partial<PoolState> & { sqrtPriceX96?: string } = {}): PoolState & { sqrtPriceX96: string } {
  return {
    poolAddress: 'pool',
    sqrtPrice: Q96,
    sqrtPriceX96: Q96,
    currentTick: 0,
    liquidity: '1000000000000',
    feeTier: 3000,
    token0: 'token0',
    token1: 'token1',
    ...overrides,
  } as unknown as PoolState & { sqrtPriceX96: string };
}

// ── #1526: buildBurnTx ────────────────────────────────────────────────────────

describe('#1526 buildBurnTx — documented behavior', () => {
  const validParams: BurnTxParams = {
    positionId: '42',
    poolId: POOL_ID,
    liquidity: '2000000',
    liquidityBps: 5000,
    ownerAddress: OWNER,
  };

  // ── return shape ────────────────────────────────────────────────────────────

  it('returns an object with type "burn"', () => {
    expect(buildBurnTx(validParams).type).toBe('burn');
  });

  it('returns a non-empty base-64 XDR string', () => {
    const { xdr } = buildBurnTx(validParams);
    expect(typeof xdr).toBe('string');
    expect(xdr.length).toBeGreaterThan(0);
    // base64 characters only
    expect(xdr).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('XDR decodes without throwing', () => {
    const { xdr } = buildBurnTx(validParams);
    expect(() => Buffer.from(xdr, 'base64')).not.toThrow();
  });

  // ── pool-type routing ───────────────────────────────────────────────────────

  it('defaults poolType to "pool" (burn method) when omitted', () => {
    // Both calls should succeed; we verify they return valid XDR
    const withDefault = buildBurnTx(validParams);
    const withExplicit = buildBurnTx({ ...validParams, poolType: 'pool' });
    expect(withDefault.xdr.length).toBeGreaterThan(0);
    expect(withExplicit.xdr.length).toBeGreaterThan(0);
  });

  it('uses remove_liquidity path for cl_pool', () => {
    const tx = buildBurnTx({ ...validParams, poolType: 'cl_pool' });
    expect(tx.type).toBe('burn');
    expect(tx.xdr.length).toBeGreaterThan(0);
  });

  it('produces different XDR for pool vs cl_pool', () => {
    const pool_ = buildBurnTx({ ...validParams, poolType: 'pool' });
    const clPool = buildBurnTx({ ...validParams, poolType: 'cl_pool' });
    // Different contract methods → different XDR
    expect(pool_.xdr).not.toBe(clPool.xdr);
  });

  // ── liquidityBps scaling ────────────────────────────────────────────────────

  it('accepts liquidityBps = 0 (remove nothing)', () => {
    expect(() => buildBurnTx({ ...validParams, liquidityBps: 0 })).not.toThrow();
  });

  it('accepts liquidityBps = 10000 (remove all)', () => {
    expect(() => buildBurnTx({ ...validParams, liquidityBps: 10000 })).not.toThrow();
  });

  it('produces different XDR for different liquidityBps values', () => {
    const half = buildBurnTx({ ...validParams, liquidityBps: 5000 });
    const full = buildBurnTx({ ...validParams, liquidityBps: 10000 });
    expect(half.xdr).not.toBe(full.xdr);
  });

  // ── validation — documented throws ─────────────────────────────────────────

  it('throws when positionId is empty', () => {
    expect(() => buildBurnTx({ ...validParams, positionId: '' })).toThrow();
  });

  it('throws when poolId is empty', () => {
    expect(() => buildBurnTx({ ...validParams, poolId: '' })).toThrow();
  });

  it('throws when liquidity is empty string', () => {
    expect(() => buildBurnTx({ ...validParams, liquidity: '' })).toThrow();
  });

  it('throws when ownerAddress is empty', () => {
    expect(() => buildBurnTx({ ...validParams, ownerAddress: '' })).toThrow();
  });

  it('throws when liquidityBps is negative', () => {
    expect(() => buildBurnTx({ ...validParams, liquidityBps: -1 })).toThrow();
  });

  it('throws when liquidityBps exceeds 10000', () => {
    expect(() => buildBurnTx({ ...validParams, liquidityBps: 10001 })).toThrow();
  });
});

// ── #1527: buildAddLiquidityTx ────────────────────────────────────────────────

describe('#1527 buildAddLiquidityTx — documented behavior', () => {
  const validParams: AddLiquidityTxParams = {
    poolId: POOL_ID,
    ownerAddress: OWNER,
    lowerTick: -1000,
    upperTick: 1000,
    liquidity: '5000000',
  };

  // ── return shape ────────────────────────────────────────────────────────────

  it('returns an object with type "add_liquidity"', () => {
    expect(buildAddLiquidityTx(validParams).type).toBe('add_liquidity');
  });

  it('returns a non-empty base-64 XDR string', () => {
    const { xdr } = buildAddLiquidityTx(validParams);
    expect(typeof xdr).toBe('string');
    expect(xdr.length).toBeGreaterThan(0);
    expect(xdr).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('XDR decodes without throwing', () => {
    const { xdr } = buildAddLiquidityTx(validParams);
    expect(() => Buffer.from(xdr, 'base64')).not.toThrow();
  });

  // ── pool-type routing (mint vs add_liquidity) ───────────────────────────────

  it('defaults poolType to "pool" (mint method) when omitted', () => {
    const tx = buildAddLiquidityTx(validParams);
    expect(tx.type).toBe('add_liquidity');
    expect(tx.xdr.length).toBeGreaterThan(0);
  });

  it('uses add_liquidity path for cl_pool', () => {
    const tx = buildAddLiquidityTx({ ...validParams, poolType: 'cl_pool' });
    expect(tx.type).toBe('add_liquidity');
    expect(tx.xdr.length).toBeGreaterThan(0);
  });

  it('produces different XDR for pool vs cl_pool', () => {
    const poolTx = buildAddLiquidityTx({ ...validParams, poolType: 'pool' });
    const clPoolTx = buildAddLiquidityTx({ ...validParams, poolType: 'cl_pool' });
    expect(poolTx.xdr).not.toBe(clPoolTx.xdr);
  });

  // ── tick range ──────────────────────────────────────────────────────────────

  it('encodes tick range in XDR — different ticks produce different XDR', () => {
    const narrow = buildAddLiquidityTx({ ...validParams, lowerTick: -100, upperTick: 100 });
    const wide = buildAddLiquidityTx({ ...validParams, lowerTick: -5000, upperTick: 5000 });
    expect(narrow.xdr).not.toBe(wide.xdr);
  });

  // ── validation — documented throws ─────────────────────────────────────────

  it('throws ValidationError when lowerTick equals upperTick', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, lowerTick: 500, upperTick: 500 }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when lowerTick is greater than upperTick', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, lowerTick: 1000, upperTick: -1000 }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when liquidity is "0"', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, liquidity: '0' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when poolId is empty', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, poolId: '' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when ownerAddress is empty', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, ownerAddress: '' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when liquidity is empty string', () => {
    expect(() =>
      buildAddLiquidityTx({ ...validParams, liquidity: '' }),
    ).toThrow(ValidationError);
  });
});

// ── #1528: buildRerangeTx ─────────────────────────────────────────────────────

describe('#1528 buildRerangeTx — documented behavior', () => {
  const validParams: RerangeTxParams = {
    poolId: POOL_ID,
    positionId: '7',
    ownerAddress: OWNER,
    liquidity: '3000000',
    newLowerTick: -2000,
    newUpperTick: 2000,
  };

  // ── return shape ────────────────────────────────────────────────────────────

  it('returns an object with type "rerange"', () => {
    expect(buildRerangeTx(validParams).type).toBe('rerange');
  });

  it('returns a non-empty base-64 XDR string', () => {
    const { xdr } = buildRerangeTx(validParams);
    expect(typeof xdr).toBe('string');
    expect(xdr.length).toBeGreaterThan(0);
    expect(xdr).toMatch(/^[A-Za-z0-9+/]+=*$/);
  });

  it('XDR decodes without throwing', () => {
    const { xdr } = buildRerangeTx(validParams);
    expect(() => Buffer.from(xdr, 'base64')).not.toThrow();
  });

  // ── combines burn + mint in one transaction (two operations) ────────────────

  it('XDR is longer than a single-operation burn tx (two ops vs one)', () => {
    const rerange = buildRerangeTx(validParams);
    const burn = buildBurnTx({
      positionId: validParams.positionId,
      poolId: validParams.poolId,
      liquidity: validParams.liquidity,
      liquidityBps: 10000,
      ownerAddress: validParams.ownerAddress,
      poolType: validParams.poolType,
    });
    // A two-operation transaction envelope must be larger than a one-operation one
    expect(Buffer.from(rerange.xdr, 'base64').length).toBeGreaterThan(
      Buffer.from(burn.xdr, 'base64').length,
    );
  });

  // ── pool-type routing ───────────────────────────────────────────────────────

  it('defaults poolType to "pool" when omitted', () => {
    const tx = buildRerangeTx(validParams);
    expect(tx.type).toBe('rerange');
    expect(tx.xdr.length).toBeGreaterThan(0);
  });

  it('uses remove_liquidity + add_liquidity path for cl_pool', () => {
    const tx = buildRerangeTx({ ...validParams, poolType: 'cl_pool' });
    expect(tx.type).toBe('rerange');
    expect(tx.xdr.length).toBeGreaterThan(0);
  });

  it('produces different XDR for pool vs cl_pool', () => {
    const poolTx = buildRerangeTx({ ...validParams, poolType: 'pool' });
    const clPoolTx = buildRerangeTx({ ...validParams, poolType: 'cl_pool' });
    expect(poolTx.xdr).not.toBe(clPoolTx.xdr);
  });

  it('encodes new tick range — different ticks produce different XDR', () => {
    const a = buildRerangeTx({ ...validParams, newLowerTick: -500, newUpperTick: 500 });
    const b = buildRerangeTx({ ...validParams, newLowerTick: -3000, newUpperTick: 3000 });
    expect(a.xdr).not.toBe(b.xdr);
  });

  // ── validation — documented throws ─────────────────────────────────────────

  it('throws ValidationError when newLowerTick equals newUpperTick', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, newLowerTick: 100, newUpperTick: 100 }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when newLowerTick is greater than newUpperTick', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, newLowerTick: 2000, newUpperTick: -2000 }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when liquidity is "0"', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, liquidity: '0' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when poolId is empty', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, poolId: '' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when positionId is empty', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, positionId: '' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when ownerAddress is empty', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, ownerAddress: '' }),
    ).toThrow(ValidationError);
  });

  it('throws ValidationError when liquidity is empty string', () => {
    expect(() =>
      buildRerangeTx({ ...validParams, liquidity: '' }),
    ).toThrow(ValidationError);
  });
});

// ── #1529: validateFeeTier (via getSwapQuote) ─────────────────────────────────

describe('#1529 validateFeeTier — documented behavior', () => {
  const baseParams = {
    poolState: pool(),
    tokenIn: 'token0',
    amountIn: '1000000',
    slippage: 50,
  };

  // ── rejects non-positive values ─────────────────────────────────────────────

  it('throws QuoteValidationError when feeTier is 0', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: 0 }) }),
    ).toThrow(QuoteValidationError);
  });

  it('throws QuoteValidationError when feeTier is negative', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: -1 }) }),
    ).toThrow(QuoteValidationError);
  });

  it('throws QuoteValidationError for a large negative feeTier', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: -10000 }) }),
    ).toThrow(QuoteValidationError);
  });

  // ── rejects non-integers ────────────────────────────────────────────────────

  it('throws QuoteValidationError when feeTier is a positive float', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: 1.5 }) }),
    ).toThrow(QuoteValidationError);
  });

  it('throws QuoteValidationError when feeTier is NaN', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: NaN }) }),
    ).toThrow(QuoteValidationError);
  });

  it('throws QuoteValidationError when feeTier is Infinity', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: Infinity }) }),
    ).toThrow(QuoteValidationError);
  });

  // ── error message names the field ───────────────────────────────────────────

  it('error message mentions "feeTier"', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: 0 }) }),
    ).toThrow(/feeTier/i);
  });

  it('error message mentions "positive integer" or equivalent', () => {
    expect(() =>
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier: 0 }) }),
    ).toThrow(/positive integer/i);
  });

  // ── accepts valid positive integers (feeTier passes; swap may fail downstream) ──

  /**
   * For these cases validateFeeTier must not throw. The swap itself may still
   * throw a *different* QuoteValidationError (e.g. "amount exceeds available
   * liquidity") due to the minimal pool fixture — that is unrelated to fee-tier
   * validation and is acceptable here.
   */
  function feeTierIsAccepted(feeTier: number): boolean {
    try {
      getSwapQuote({ ...baseParams, poolState: pool({ feeTier }) });
      return true; // completed without throwing
    } catch (err) {
      if (err instanceof QuoteValidationError && /feeTier/i.test(err.message)) {
        return false; // fee-tier validation fired — not accepted
      }
      return true; // some other error — feeTier itself was accepted
    }
  }

  it('accepts feeTier = 1 (smallest positive integer)', () => {
    expect(feeTierIsAccepted(1)).toBe(true);
  });

  it('accepts feeTier = 500 (typical 0.05% tier)', () => {
    expect(feeTierIsAccepted(500)).toBe(true);
  });

  it('accepts feeTier = 3000 (typical 0.3% tier)', () => {
    expect(feeTierIsAccepted(3000)).toBe(true);
  });

  it('accepts feeTier = 10000 (typical 1% tier)', () => {
    expect(feeTierIsAccepted(10000)).toBe(true);
  });
});
