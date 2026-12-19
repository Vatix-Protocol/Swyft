import { describe, expect, it } from 'vitest';
import { resolvePreset } from './networks';

describe('resolvePreset', () => {
  it('resolves known network identifiers to their preset', () => {
    expect(resolvePreset('public')).toBeDefined();
    expect(resolvePreset('testnet')).toBeDefined();
  });

  it('throws a descriptive error for unknown or malformed identifiers', () => {
    expect(() => resolvePreset('testnet ')).toThrow();
    expect(() => resolvePreset('PUBLIC')).toThrow();
    expect(() => resolvePreset('unknown-network')).toThrow();
  });
});
