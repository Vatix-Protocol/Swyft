import { resolveJwtSecret } from './auth.module';

describe('resolveJwtSecret', () => {
  const originalEnv = process.env;

  afterEach(() => {
    process.env = originalEnv;
  });

  it('rejects the placeholder secret shipped in .env.example when NODE_ENV=production', () => {
    process.env = { ...originalEnv, NODE_ENV: 'production', JWT_SECRET: 'change-me-in-production' };

    expect(() => resolveJwtSecret()).toThrow();
  });

  it('accepts a non-placeholder secret in production', () => {
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      JWT_SECRET: 'a-real-production-secret-value',
    };

    expect(resolveJwtSecret()).toBe('a-real-production-secret-value');
  });
});
