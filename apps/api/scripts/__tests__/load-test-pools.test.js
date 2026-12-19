const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const {
  ERROR_CODES,
  LoadTestError,
  Budget,
  issueRequest,
  resolveConfig,
  runLoadTest,
} = require('../load-test-pools');
const {
  isValidStellarPublicKey,
  checkFixtures,
  writeFixtures,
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

test('resolveConfig denies writes by default without explicit opt-in', () => {
  const config = resolveConfig(validEnv);
  assert.equal(
    config.allowWrites,
    false,
    'writes must be denied by default when opt-in is not set',
  );
});

test('resolveConfig allows writes only with explicit opt-in on a non-mainnet network', () => {
  const config = resolveConfig({ ...validEnv, SWYFT_LOADTEST_ALLOW_WRITES: 'true' });
  assert.equal(config.allowWrites, true);
  assert.notEqual(config.network, 'mainnet');
});

test('resolveConfig rejects writes on mainnet even when opt-in is set', () => {
  assert.throws(
    () =>
      resolveConfig({
        ...validEnv,
        SWYFT_NETWORK: 'mainnet',
        SWYFT_LOADTEST_ALLOW_WRITES: 'true',
      }),
    (error) =>
      error instanceof LoadTestError &&
      error.code === ERROR_CODES.MAINNET_BLOCKED,
  );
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

test('checkFixtures runs every fixture invariant and is read-only', () => {
  const result = checkFixtures();

  assert.ok(result, 'checkFixtures should return a result');
  assert.equal(
    result.ok,
    true,
    'checkFixtures should report all fixture invariants passing',
  );
  assert.ok(
    Array.isArray(result.checks) && result.checks.length > 0,
    'checkFixtures should run at least one fixture invariant check',
  );
  assert.ok(
    result.checks.every((check) => check.ok === true),
    'every fixture invariant check should pass',
  );
});

test('writeFixtures re-canonicalises fixtures, syncs mirrors and refreshes manifest hashes', () => {
  const result = writeFixtures();

  assert.ok(result, 'writeFixtures should return a result');
  assert.equal(
    result.ok,
    true,
    'writeFixtures should succeed when fixtures are repairable',
  );
  assert.ok(
    Array.isArray(result.checks) && result.checks.length > 0,
    'writeFixtures should report the fixture checks it ran',
  );
  assert.ok(
    result.checks.every((check) => check.ok === true),
    'every fixture check should pass after writeFixtures',
  );
});

test('writeFixtures refuses to run under CI', () => {
  const previous = process.env.CI;
  process.env.CI = 'true';
  try {
    assert.throws(
      () => writeFixtures(),
      /CI/i,
      'writeFixtures must refuse to run when CI is set',
    );
  } finally {
    if (previous === undefined) {
      delete process.env.CI;
    } else {
      process.env.CI = previous;
    }
  }
});

test('writeFixtures fails closed when non-repairable errors exist', () => {
  const result = writeFixtures({ nonRepairableErrors: ['unrepairable fixture error'] });

  assert.ok(result, 'writeFixtures should return a result');
  assert.equal(
    result.ok,
    false,
    'writeFixtures must fail closed when non-repairable errors exist',
  );
});

function loadTicksEndpointModule() {
  const scriptPath = path.resolve(__dirname, '..', '..', 'test-ticks-endpoint.js');
  const source = fs.readFileSync(scriptPath, 'utf8');
  const sandbox = {
    require,
    console: { log() {}, error() {} },
    process: { argv: ['node', 'test-ticks-endpoint.js'], exit() {} },
    module: { exports: {} },
    exports: {},
  };
  sandbox.exports = sandbox.module.exports;
  vm.runInNewContext(source, sandbox, { filename: scriptPath });
  return sandbox.module.exports;
}

test('makeRequest requests GET /pools/:id/ticks for the given base_url and pool_id', async () => {
  const { makeRequest } = loadTicksEndpointModule();
  assert.equal(typeof makeRequest, 'function', 'makeRequest should be exported');

  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => ({ ticks: [] }) };
  };
  try {
    await makeRequest('http://localhost:3000', 'clx1234567890123456789012');
  } finally {
    global.fetch = originalFetch;
  }

  assert.equal(calls.length, 1, 'makeRequest should issue exactly one request');
  assert.equal(calls[0].url, 'http://localhost:3000/pools/clx1234567890123456789012/ticks');
  assert.equal((calls[0].options && calls[0].options.method) || 'GET', 'GET');
});

test('makeRequest surfaces a failure when the endpoint responds with a non-OK status', async () => {
  const { makeRequest } = loadTicksEndpointModule();
  assert.equal(typeof makeRequest, 'function', 'makeRequest should be exported');

  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  try {
    await assert.rejects(
      () => makeRequest('http://localhost:3000', 'clx1234567890123456789012'),
      /500/,
      'makeRequest should reject when the endpoint returns a non-OK status',
    );
  } finally {
    global.fetch = originalFetch;
  }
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

test('issueRequest returns status, latencyMs and correlationId and sends correlation/auth/idempotency headers', async () => {
  const originalFetch = global.fetch;
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { status: 200, ok: true, text: async () => '{}' };
  };
  try {
    const config = resolveConfig(validEnv);
    const result = await issueRequest(config, {
      method: 'POST',
      path: '/pools',
      correlationId: 'corr-123',
      authorization: 'Bearer test-token',
      idempotencyKey: 'idem-456',
    });

    assert.equal(result.status, 200);
    assert.equal(typeof result.latencyMs, 'number');
    assert.ok(result.latencyMs >= 0);
    assert.equal(result.correlationId, 'corr-123');

    assert.equal(calls.length, 1);
    const headers = calls[0].options.headers || {};
    assert.equal(headers['x-correlation-id'], result.correlationId);
    assert.equal(headers.authorization, 'Bearer test-token');
    assert.equal(headers['Idempotency-Key'], 'idem-456');
  } finally {
    global.fetch = originalFetch;
  }
});

test('issueRequest aborts a hanging fetch after requestTimeoutMs and maps to LOADTEST_REQUEST_FAILED', async () => {
  const originalFetch = global.fetch;
  global.fetch = (url, options) => {
    const signal = options && options.signal;
    return new Promise((resolve, reject) => {
      if (signal) {
        signal.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      }
    });
  };
  try {
    const config = { ...resolveConfig(validEnv), requestTimeoutMs: 25 };
    await assert.rejects(
      () =>
        issueRequest(config, {
          method: 'GET',
          path: '/health',
          correlationId: 'corr-timeout',
        }),
      (error) =>
        error instanceof LoadTestError &&
        error.code === ERROR_CODES.LOADTEST_REQUEST_FAILED &&
        error.details &&
        error.details.correlationId === 'corr-timeout',
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('issueRequest maps 401/403 to LOADTEST_AUTH_REQUIRED preserving correlation id', async () => {
  const originalFetch = global.fetch;
  try {
    const config = resolveConfig(validEnv);
    for (const status of [401, 403]) {
      global.fetch = async () => ({ status, ok: false, text: async () => '' });
      await assert.rejects(
        () =>
          issueRequest(config, {
            method: 'GET',
            path: '/health',
            correlationId: `corr-${status}`,
          }),
        (error) =>
          error instanceof LoadTestError &&
          error.code === ERROR_CODES.LOADTEST_AUTH_REQUIRED &&
          error.details &&
          error.details.correlationId === `corr-${status}`,
      );
    }
  } finally {
    global.fetch = originalFetch;
  }
});

test('issueRequest fails closed on 5xx dependency outages with LOADTEST_DEPENDENCY_UNAVAILABLE', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ status: 503, ok: false, text: async () => 'unavailable' });
  try {
    const config = resolveConfig(validEnv);
    await assert.rejects(
      () =>
        issueRequest(config, {
          method: 'GET',
          path: '/health',
          correlationId: 'corr-503',
        }),
      (error) =>
        error instanceof LoadTestError &&
        error.code === ERROR_CODES.LOADTEST_DEPENDENCY_UNAVAILABLE &&
        error.details &&
        error.details.correlationId === 'corr-503',
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('issueRequest maps other non-OK statuses to LOADTEST_REQUEST_FAILED preserving correlation id', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ status: 404, ok: false, text: async () => 'not found' });
  try {
    const config = resolveConfig(validEnv);
    await assert.rejects(
      () =>
        issueRequest(config, {
          method: 'GET',
          path: '/missing',
          correlationId: 'corr-404',
        }),
      (error) =>
        error instanceof LoadTestError &&
        error.code === ERROR_CODES.LOADTEST_REQUEST_FAILED &&
        error.details &&
        error.details.correlationId === 'corr-404',
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('issueRequest throws LOADTEST_BUDGET_EXCEEDED before issuing a request when budget is exhausted', async () => {
  const originalFetch = global.fetch;
  let fetchCalled = false;
  global.fetch = async () => {
    fetchCalled = true;
    return { status: 200, ok: true, text: async () => '{}' };
  };
  try {
    const config = resolveConfig(validEnv);
    const budget = new Budget(0);
    await assert.rejects(
      () =>
        issueRequest(config, {
          method: 'GET',
          path: '/health',
          correlationId: 'corr-budget',
          budget,
        }),
      (error) =>
        error instanceof LoadTestError &&
        error.code === ERROR_CODES.LOADTEST_BUDGET_EXCEEDED,
    );
    assert.equal(fetchCalled, false, 'no request should be issued when budget is exhausted');
  } finally {
    global.fetch = originalFetch;
  }
});
