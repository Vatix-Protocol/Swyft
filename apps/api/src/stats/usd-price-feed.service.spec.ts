import { USD_PRICE_CACHE_KEY } from './usd-price-feed.service';

describe('USD_PRICE_CACHE_KEY', () => {
  it('is the cache key written for each token USD price and read by StatsWorker.getUsdPrice()', () => {
    expect(USD_PRICE_CACHE_KEY).toBe('usd_price');
  });
});
