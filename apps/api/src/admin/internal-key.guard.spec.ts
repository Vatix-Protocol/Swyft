import { checkKeyRing, correlationId, safeEqual, validateInternalApiKeyConfig } from './internal-key.guard';

describe('safeEqual', () => {
  it('returns true for equal inputs', () => {
    expect(safeEqual('secret-key', 'secret-key')).toBe(true);
  });

  it('returns false for differing inputs of the same length', () => {
    expect(safeEqual('secret-key', 'secret-kez')).toBe(false);
  });

  it('returns false without throwing on length mismatch', () => {
    expect(() => safeEqual('short', 'a-much-longer-value')).not.toThrow();
    expect(safeEqual('short', 'a-much-longer-value')).toBe(false);
  });
});

describe('correlationId', () => {
  it('atomically claims a nonce and returns false when already used', () => {
    const nonce = `nonce-${Date.now()}-${Math.random()}`;
    expect(correlationId(nonce)).toBe(true);
    expect(correlationId(nonce)).toBe(false);
  });
});

describe('validateInternalApiKeyConfig', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  it('refuses to boot in production when INTERNAL_API_KEY is unset', () => {
    process.env = { ...originalEnv, NODE_ENV: 'production' };
    delete process.env.INTERNAL_API_KEY;

    expect(() => validateInternalApiKeyConfig()).toThrow();
  });

  it('refuses to boot in production when INTERNAL_API_KEY is the .env.example placeholder', () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      INTERNAL_API_KEY: 'change-me-in-production',
    };

    expect(() => validateInternalApiKeyConfig()).toThrow();
  });

  it('refuses to boot in production when a PREVIOUS rotation key is misconfigured', () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      INTERNAL_API_KEY: 'a-valid-production-internal-api-key',
      INTERNAL_API_KEY_PREVIOUS: 'change-me-in-production',
    };

    expect(() => validateInternalApiKeyConfig()).toThrow();
  });

  it('boots in production with a valid key and valid rotation configuration', () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      INTERNAL_API_KEY: 'a-valid-production-internal-api-key',
      INTERNAL_API_KEY_PREVIOUS: 'a-valid-previous-internal-api-key',
    };

    expect(() => validateInternalApiKeyConfig()).not.toThrow();
  });
});

describe('checkKeyRing', () => {
  const ring = { current: 'current-secret', previous: 'previous-secret' };

  it('accepts a key present in the ring', () => {
    const result = checkKeyRing('current-secret', ring);
    expect(result).toBe(true);
  });

  it('rejects a missing or unknown key', () => {
    expect(checkKeyRing(undefined, ring)).toBe(false);
    expect(checkKeyRing('not-in-ring', ring)).toBe(false);
  });
});
