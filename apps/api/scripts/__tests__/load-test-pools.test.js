const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ERROR_CODES,
  LoadTestError,
  resolveConfig,
  runLoadTest,
} = require('../load-test-pools');
const { isValidStellarPublicKey } = require('../fixtures');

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

test('isValidStellarPublicKey accepts a checksum-valid Stellar account id', () => {
  assert.equal(
    isValidStellarPublicKey('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7'),
    true,
  );
});

test('isValidStellarPublicKey rejects invalid values', () => {
  assert.equal(isValidStellarPublicKey(''), false);
  assert.equal(isValidStellarPublicKey('not-a-key'), false);
  assert.equal(
    isValidStellarPublicKey('SAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN7'),
    false,
  );
  assert.equal(
    isValidStellarPublicKey('GAAZI4TCR3TY5OJHCTJC2A4QSY6CJWJH5IAJTGKIN2ER7LBNVKOCCWN8'),
    false,
  );
});
