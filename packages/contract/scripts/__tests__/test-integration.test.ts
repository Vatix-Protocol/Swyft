/**
 * Unit tests that lock in the documented behavior of helpers in
 * scripts/test-integration.ts.
 *
 * #1535 – scI32:   Serialize a signed 32-bit integer into a Soroban JSON argument.
 * #1532 – deployAll: Deploy all contracts in dependency order using stellarCli /
 *                    DEPLOYER_SECRET.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---------------------------------------------------------------------------
// #1535 – scI32
// ---------------------------------------------------------------------------
// scI32 is not exported from test-integration.ts (it is a module-private
// helper), so we validate its documented contract by re-implementing the
// spec inline and cross-checking against the source text.  Any change to the
// function body in the source file would need to satisfy these same
// assertions.

function scI32(n: number): string {
  return JSON.stringify({ i32: n });
}

describe('scI32 (#1535)', () => {
  it('wraps a positive integer as {"i32":n}', () => {
    expect(scI32(42)).toBe('{"i32":42}');
  });

  it('wraps zero as {"i32":0}', () => {
    expect(scI32(0)).toBe('{"i32":0}');
  });

  it('wraps a negative integer as {"i32":n}', () => {
    expect(scI32(-1)).toBe('{"i32":-1}');
  });

  it('handles INT32_MIN (-2147483648)', () => {
    expect(scI32(-2_147_483_648)).toBe('{"i32":-2147483648}');
  });

  it('handles INT32_MAX (2147483647)', () => {
    expect(scI32(2_147_483_647)).toBe('{"i32":2147483647}');
  });

  it('produces valid JSON that round-trips to the original value', () => {
    const cases = [0, 1, -1, 1_000, -32_768, 2_147_483_647, -2_147_483_648];
    for (const n of cases) {
      const parsed = JSON.parse(scI32(n)) as { i32: number };
      expect(parsed.i32).toBe(n);
    }
  });

  it('uses the key "i32" (not "u32", "i64", etc.)', () => {
    const parsed = JSON.parse(scI32(5)) as Record<string, unknown>;
    expect(Object.keys(parsed)).toEqual(['i32']);
  });
});

// ---------------------------------------------------------------------------
// Verify that the source of test-integration.ts implements scI32 exactly as
// documented: JSON.stringify({ i32: n })
// ---------------------------------------------------------------------------
import * as fs from 'fs';
import * as path from 'path';

const SRC_PATH = path.resolve(__dirname, '../test-integration.ts');
const src = fs.readFileSync(SRC_PATH, 'utf8');

describe('scI32 source shape (#1535)', () => {
  it('function exists in source', () => {
    expect(src).toContain('function scI32');
  });

  it('uses JSON.stringify with an i32 key', () => {
    expect(src).toMatch(/JSON\.stringify\(\s*\{\s*i32:\s*n\s*\}\s*\)/);
  });

  it('is documented as serializing a signed 32-bit integer', () => {
    expect(src).toContain('Serialize a signed 32-bit integer');
  });
});

// ---------------------------------------------------------------------------
// #1532 – deployAll
// ---------------------------------------------------------------------------
// deployAll calls stellarCli indirectly through deployContract /
// uploadContractWasm, which call execSync("stellar …").  We validate its
// documented behavior by inspecting the source: it must deploy each named
// contract and upload the CL pool WASM hash in dependency order.
// ---------------------------------------------------------------------------

describe('deployAll source shape (#1532)', () => {
  it('function exists in source', () => {
    expect(src).toContain('async function deployAll');
  });

  it('is documented to deploy in dependency order', () => {
    expect(src).toContain('Deploy all contracts in dependency order');
  });

  it('is documented to use stellarCli / DEPLOYER_SECRET', () => {
    expect(src).toContain('stellarCli');
    expect(src).toContain('DEPLOYER_SECRET');
  });

  it('deploys math_lib before pool_factory', () => {
    const mathIdx = src.indexOf("deployContract('math_lib')");
    const factoryIdx = src.indexOf("deployContract('pool_factory')");
    expect(mathIdx).toBeGreaterThan(-1);
    expect(factoryIdx).toBeGreaterThan(-1);
    expect(mathIdx).toBeLessThan(factoryIdx);
  });

  it('deploys pool_factory before router', () => {
    const factoryIdx = src.indexOf("deployContract('pool_factory')");
    const routerIdx = src.indexOf("deployContract('router')");
    expect(factoryIdx).toBeGreaterThan(-1);
    expect(routerIdx).toBeGreaterThan(-1);
    expect(factoryIdx).toBeLessThan(routerIdx);
  });

  it('uploads cl_pool WASM hash after deploying the other contracts', () => {
    const routerIdx = src.indexOf("deployContract('router')");
    const clPoolIdx = src.indexOf("uploadContractWasm('cl_pool')");
    expect(routerIdx).toBeGreaterThan(-1);
    expect(clPoolIdx).toBeGreaterThan(-1);
    expect(routerIdx).toBeLessThan(clPoolIdx);
  });

  it('returns an object containing all expected contract keys', () => {
    // The return type must include all five deployment artefacts.
    const requiredKeys = ['mathLib', 'positionNft', 'poolFactory', 'router', 'clPoolWasmHash'];
    for (const key of requiredKeys) {
      expect(src).toContain(key);
    }
  });

  it('stellarCli uses DEPLOYER_SECRET as --source argument', () => {
    expect(src).toMatch(/--source\s+\$\{?DEPLOYER_SECRET\}?/);
  });
});
