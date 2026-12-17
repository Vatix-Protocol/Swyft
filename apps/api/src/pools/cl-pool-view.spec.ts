import { tickSpacingForFeeTier } from './cl-pool-view';

describe('tickSpacingForFeeTier', () => {
  it('maps fee tiers (hundredths of a bip) to the tick spacing fixed at pool initialization', () => {
    // Mirrors fee_tier_to_tick_spacing in packages/contract/contracts/cl-pool.
    expect(tickSpacingForFeeTier(100)).toBe(1);
    expect(tickSpacingForFeeTier(500)).toBe(10);
    expect(tickSpacingForFeeTier(3000)).toBe(60);
    expect(tickSpacingForFeeTier(10000)).toBe(200);
  });

  it('returns a deterministic spacing for each supported fee tier', () => {
    const tiers = [100, 500, 3000, 10000];
    for (const tier of tiers) {
      expect(tickSpacingForFeeTier(tier)).toBe(tickSpacingForFeeTier(tier));
    }
  });
});
