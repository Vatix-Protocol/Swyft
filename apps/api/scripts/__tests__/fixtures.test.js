const fs = require('fs');
const path = require('path');
const { checkFixtures } = require('../fixtures');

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
