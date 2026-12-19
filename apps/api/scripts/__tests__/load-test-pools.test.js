const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ERROR_CODES,
  LoadTestError,
  resolveConfig,
  runLoadTest,
} = require('../load-test-pools');
const {
  parseRustTickVectors,
  sanitizeCorrelationId,
  isSafeRelativePath,
} = require('../fixtures');

const validEnv = {
  SWYFT_API_BASE_URL: 'https://staging.example.com',
  SWYFT_LOADTEST_TOKEN: 'test-token',
  SWYFT_NETWORK: 'testnet',
  NODE_ENV: 'staging',
};

test('allows a non-production testnet target', () => {
  assert.equal(resolveConfig(validEnv).network, 'testnet');
});

test('rejects mainnet even when writes are disabled', () => {
  assert.throws(
    () =>
      resolveConfig({
        ...validEnv,
        SWYFT_NETWORK: 'mainnet',
        SWYFT_LOADTEST_ALLOW_WRITES: 'false',
      }),
    (error) =>
      error instanceof LoadTestError &&
      error.code === ERROR_CODES.MAINNET_BLOCKED,
  );
});

test('rejects production targets even when configured as testnet', () => {
  assert.throws(
    () => resolveConfig({ ...validEnv, NODE_ENV: 'production' }),
    (error) =>
      error instanceof LoadTestError &&
      error.code === ERROR_CODES.MAINNET_BLOCKED,
  );
});

function createRecorder() {
  const requests = [];
  const request = async (method, path, options = {}) => {
    requests.push({ method, path, options });
    return { status: 200, body: {} };
  };
  return { requests, request };
}

test('runLoadTest always allows reads', async () => {
  const config = resolveConfig({ ...validEnv, SWYFT_LOADTEST_ALLOW_WRITES: 'false' });
  const recorder = createRecorder();

  await runLoadTest(config, {
    request: recorder.request,
    iterations: 1,
    readPaths: ['/health'],
    writePaths: [],
  });

  assert.ok(recorder.requests.length > 0, 'expected at least one read request');
  assert.ok(
    recorder.requests.every((r) => r.method === 'GET'),
    'reads should be issued as GET requests',
  );
});

test('runLoadTest blocks writes unless opt-in is enabled', async () => {
  const config = resolveConfig({ ...validEnv, SWYFT_LOADTEST_ALLOW_WRITES: 'false' });
  const recorder = createRecorder();

  await runLoadTest(config, {
    request: recorder.request,
    iterations: 1,
    readPaths: [],
    writePaths: ['/pools'],
  });

  assert.equal(
    recorder.requests.filter((r) => r.method !== 'GET').length,
    0,
    'writes must not be issued when opt-in is disabled',
  );
});

test('runLoadTest issues writes with idempotency keys when opt-in is enabled', async () => {
  const config = resolveConfig({ ...validEnv, SWYFT_LOADTEST_ALLOW_WRITES: 'true' });
  const recorder = createRecorder();

  await runLoadTest(config, {
    request: recorder.request,
    iterations: 2,
    readPaths: [],
    writePaths: ['/pools'],
  });

  const writes = recorder.requests.filter((r) => r.method !== 'GET');
  assert.ok(writes.length > 0, 'expected write requests when opt-in is enabled');
  for (const write of writes) {
    const headers = write.options.headers || {};
    const key = headers['Idempotency-Key'] || headers['idempotency-key'];
    assert.ok(key, 'write requests must carry an idempotency key');
  }
});

test('runLoadTest surfaces failures from the request layer', async () => {
  const config = resolveConfig({ ...validEnv, SWYFT_LOADTEST_ALLOW_WRITES: 'false' });
  const failingRequest = async () => {
    throw new Error('boom');
  };

  await assert.rejects(
    () =>
      runLoadTest(config, {
        request: failingRequest,
        iterations: 1,
        readPaths: ['/health'],
        writePaths: [],
      }),
    /boom/,
  );
});

test('parseRustTickVectors parses (tick, sqrt_price) tuples from fixture_tests', () => {
  const source = [
    'mod fixture_tests {',
    '    fn ticks() -> Vec<(i32, u128)> {',
    '        vec![',
    '            (100, 123456789),',
    '            (-200, 987654321),',
    '        ]',
    '    }',
    '}',
  ].join('\n');

  const vectors = parseRustTickVectors(source);

  assert.deepEqual(vectors, [
    { tick: 100, sqrtPrice: 123456789 },
    { tick: -200, sqrtPrice: 987654321 },
  ]);
});

test('parseRustTickVectors returns an empty list when no tuples are present', () => {
  const source = 'mod fixture_tests { fn ticks() -> Vec<(i32, u128)> { vec![] } }';

  assert.deepEqual(parseRustTickVectors(source), []);
});

test('sanitizeCorrelationId restricts ids to a log-safe charset', () => {
  const sanitized = sanitizeCorrelationId('abc-123_XYZ.9');
  assert.match(sanitized, /^[A-Za-z0-9._-]+$/);
  assert.equal(sanitized, 'abc-123_XYZ.9');
});

test('sanitizeCorrelationId strips characters that could inject log lines', () => {
  const sanitized = sanitizeCorrelationId('abc\nINFO injected\r\n\u0000');
  assert.doesNotMatch(sanitized, /[\r\n\u0000]/);
  assert.match(sanitized, /^[A-Za-z0-9._-]*$/);
});

test('isSafeRelativePath accepts repo-relative paths that stay inside the repo', () => {
  assert.equal(isSafeRelativePath('scripts/fixtures.js'), true);
  assert.equal(isSafeRelativePath('a/b/c.txt'), true);
});

test('isSafeRelativePath rejects absolute paths', () => {
  assert.equal(isSafeRelativePath('/etc/passwd'), false);
  assert.equal(isSafeRelativePath('/scripts/fixtures.js'), false);
});

test('isSafeRelativePath rejects .. escapes', () => {
  assert.equal(isSafeRelativePath('../outside.txt'), false);
  assert.equal(isSafeRelativePath('a/../../outside.txt'), false);
});
});
