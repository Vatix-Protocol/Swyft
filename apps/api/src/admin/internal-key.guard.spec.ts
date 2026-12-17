import { validateInternalApiKeyConfig } from './internal-key.guard';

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
