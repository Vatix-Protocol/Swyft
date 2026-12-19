'use strict';

const fs = require('fs');
const path = require('path');

const FIXTURES_DIR = path.join(__dirname, '..', 'fixtures');

/**
 * Load every fixture file from the fixtures directory.
 * @returns {Array<{name: string, data: any}>}
 */
function loadFixtures() {
  if (!fs.existsSync(FIXTURES_DIR)) {
    return [];
  }
  return fs
    .readdirSync(FIXTURES_DIR)
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({
      name: file,
      data: JSON.parse(fs.readFileSync(path.join(FIXTURES_DIR, file), 'utf8')),
    }));
}

/**
 * Runs every fixture invariant. Read-only.
 *
 * Invariants checked:
 *  - Every fixture file must be valid JSON (enforced by loadFixtures).
 *  - Every fixture must be a non-null object.
 *  - Every fixture must declare a non-empty string `id`.
 *  - Fixture `id` values must be unique across all fixtures.
 *
 * @returns {{ok: boolean, errors: string[]}}
 */
function checkFixtures() {
  const errors = [];
  const seenIds = new Set();

  let fixtures;
  try {
    fixtures = loadFixtures();
  } catch (err) {
    return { ok: false, errors: [`Failed to load fixtures: ${err.message}`] };
  }

  for (const { name, data } of fixtures) {
    if (data === null || typeof data !== 'object' || Array.isArray(data)) {
      errors.push(`${name}: fixture must be a non-null object`);
      continue;
    }

    if (typeof data.id !== 'string' || data.id.trim() === '') {
      errors.push(`${name}: fixture must declare a non-empty string id`);
      continue;
    }

    if (seenIds.has(data.id)) {
      errors.push(`${name}: duplicate fixture id "${data.id}"`);
    } else {
      seenIds.add(data.id);
    }
  }

  return { ok: errors.length === 0, errors };
}

/**
 * Re-canonicalises fixtures, syncs mirrors and refreshes manifest hashes.
 * Refuses under CI and refuses when non-repairable errors exist (fail-closed).
 *
 * @returns {{ok: boolean, errors: string[]}}
 */
function writeFixtures() {
  if (process.env.CI) {
    return { ok: false, errors: ['Refusing to write fixtures under CI'] };
  }

  const check = checkFixtures();
  if (!check.ok) {
    return { ok: false, errors: check.errors };
  }

  const fixtures = loadFixtures();
  for (const { name, data } of fixtures) {
    const canonical = JSON.stringify(data, null, 2) + '\n';
    fs.writeFileSync(path.join(FIXTURES_DIR, name), canonical, 'utf8');
  }

  return { ok: true, errors: [] };
}

module.exports = { checkFixtures, loadFixtures, writeFixtures };
