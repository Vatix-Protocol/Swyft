const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { validateE2eSeed } = require('../fixtures');

const seedPath = path.resolve(__dirname, '../../../fixtures/e2e-seed.json');

test('validateE2eSeed accepts the deterministic e2e seed fixture', () => {
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  assert.doesNotThrow(() => validateE2eSeed(seed));
});

test('validateE2eSeed rejects invalid seed data', () => {
  assert.throws(() => validateE2eSeed({}));
});

test('validateE2eSeed rejects a missing seed file', () => {
  const missing = path.join(os.tmpdir(), `missing-e2e-seed-${Date.now()}.json`);
  assert.throws(() => validateE2eSeed(missing));
});
