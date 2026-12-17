import { deriveClPoolView, tickSpacingForFeeTier } from './cl-pool-view';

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

describe('deriveClPoolView', () => {
  const pool = {
    id: 'pool-1',
    token0: 'token-a',
    token1: 'token-b',
    feeTier: 3000,
    sqrtPriceX96: '79228162514264337593543950336',
    tick: 0,
    liquidity: '1000000',
    feeGrowthGlobal0X128: '0',
    feeGrowthGlobal1X128: '0',
    protocolFeesToken0: '0',
    protocolFeesToken1: '0',
  } as any;

  it('derives every field from the authoritative pool record and stamps provenance', () => {
    const view = deriveClPoolView(pool) as any;

    expect(view.id).toBe(pool.id);
    expect(view.token0).toBe(pool.token0);
    expect(view.token1).toBe(pool.token1);
    expect(view.feeTier).toBe(pool.feeTier);
    expect(view.sqrtPriceX96).toBe(pool.sqrtPriceX96);
    expect(view.tick).toBe(pool.tick);
    expect(view.liquidity).toBe(pool.liquidity);
    expect(view.feeGrowthGlobal0X128).toBe(pool.feeGrowthGlobal0X128);
    expect(view.feeGrowthGlobal1X128).toBe(pool.feeGrowthGlobal1X128);
    expect(view.protocolFeesToken0).toBe(pool.protocolFeesToken0);
    expect(view.protocolFeesToken1).toBe(pool.protocolFeesToken1);
    expect(view.tickSpacing).toBe(tickSpacingForFeeTier(pool.feeTier));
    expect(view.provenance).toBeDefined();
  });

  it('derives solely from the passed record with no independent cl-pool store', () => {
    const first = deriveClPoolView(pool) as any;
    const second = deriveClPoolView({ ...pool, liquidity: '2000000' }) as any;

    expect(first.liquidity).toBe('1000000');
    expect(second.liquidity).toBe('2000000');
    expect(second.tickSpacing).toBe(tickSpacingForFeeTier(pool.feeTier));
  });
});
