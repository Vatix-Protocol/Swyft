const fs = require('fs');
const path = require('path');
const { checkFixtures, writeFixtures } = require('../fixtures');

describe('checkFixtures', () => {
  it('runs every fixture invariant and is read-only', () => {
    const fixturesPath = require.resolve('../fixtures');
    const before = fs.readFileSync(fixturesPath, 'utf8');

    const result = checkFixtures();

    expect(result).toBeDefined();
    expect(result.ok).toBe(true);
    expect(Array.isArray(result.errors)).toBe(true);
    expect(result.errors).toHaveLength(0);

    const after = fs.readFileSync(fixturesPath, 'utf8');
    expect(after).toBe(before);
  });
});

describe('writeFixtures', () => {
  const originalCi = process.env.CI;

  afterEach(() => {
    if (originalCi === undefined) {
      delete process.env.CI;
    } else {
      process.env.CI = originalCi;
    }
    jest.restoreAllMocks();
  });

  it('re-canonicalises fixtures, syncs mirrors and refreshes manifest hashes', () => {
    delete process.env.CI;

    const result = writeFixtures();

    expect(result).toBeDefined();
    expect(result.ok).toBe(true);
    expect(Array.isArray(result.errors)).toBe(true);
    expect(result.errors).toHaveLength(0);

    // After writing, the fixtures must still satisfy every invariant.
    const check = checkFixtures();
    expect(check.ok).toBe(true);
    expect(check.errors).toHaveLength(0);
  });

  it('refuses to run under CI', () => {
    process.env.CI = 'true';

    expect(() => writeFixtures()).toThrow(/CI/i);
  });

  it('fails closed when non-repairable errors exist', () => {
    delete process.env.CI;

    jest.spyOn(require('../fixtures'), 'checkFixtures').mockReturnValue({
      ok: false,
      errors: [{ message: 'non-repairable fixture error' }],
    });

    expect(() => writeFixtures()).toThrow();
  });
});
