/**
 * Behavioral tests for scU32 (#1533) and scU128 (#1534) in test-integration.ts.
 *
 * These tests pin the documented serialization contract so that any change to
 * the output format causes an immediate failure here rather than a silent
 * on-chain breakage.
 */

import { describe, it, expect } from 'vitest';
import { scU32, scU128 } from '../test-integration.js';

// #1533 — scU32 documented behavior
describe('scU32', () => {
  it('serializes zero as {"u32":0}', () => {
    expect(scU32(0)).toBe('{"u32":0}');
  });

  it('serializes a mid-range value with the u32 key', () => {
    const result = JSON.parse(scU32(500));
    expect(result).toEqual({ u32: 500 });
  });

  it('serializes the maximum u32 value (4 294 967 295)', () => {
    const result = JSON.parse(scU32(4_294_967_295));
    expect(result).toEqual({ u32: 4_294_967_295 });
  });

  it('produces valid JSON that round-trips to the original number', () => {
    const n = 3_000;
    const parsed = JSON.parse(scU32(n));
    expect(parsed.u32).toBe(n);
  });

  it('uses exactly the key name "u32" and no other keys', () => {
    const parsed = JSON.parse(scU32(1));
    expect(Object.keys(parsed)).toEqual(['u32']);
  });
});

// #1534 — scU128 documented behavior
describe('scU128', () => {
  it('serializes zero with hi=0 and lo=0', () => {
    const result = JSON.parse(scU128(BigInt(0)));
    expect(result).toEqual({ u128: { hi: 0, lo: 0 } });
  });

  it('places values below 2^64 entirely in lo with hi=0', () => {
    const n = BigInt(1_000_000);
    const result = JSON.parse(scU128(n));
    expect(result.u128.hi).toBe(0);
    expect(result.u128.lo).toBe(1_000_000);
  });

  it('splits a value that spans both halves correctly', () => {
    // 2^64 + 1  →  hi=1, lo=1
    const n = (BigInt(1) << BigInt(64)) + BigInt(1);
    const result = JSON.parse(scU128(n));
    expect(result.u128.hi).toBe(1);
    expect(result.u128.lo).toBe(1);
  });

  it('uses exactly the key name "u128" containing "hi" and "lo"', () => {
    const parsed = JSON.parse(scU128(BigInt(42)));
    expect(Object.keys(parsed)).toEqual(['u128']);
    expect(Object.keys(parsed.u128).sort()).toEqual(['hi', 'lo']);
  });

  it('produces valid JSON that round-trips hi/lo back to the original value', () => {
    const n = BigInt(2) ** BigInt(96); // Q64.96 price used in the integration script
    const { hi, lo } = JSON.parse(scU128(n)).u128;
    const reconstructed = (BigInt(hi) << BigInt(64)) | BigInt(lo);
    expect(reconstructed).toBe(n);
  });
});
