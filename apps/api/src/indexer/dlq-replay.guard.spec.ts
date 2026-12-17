import { requestCorrelationId, resolveDlqReplayPolicy } from './dlq-replay.guard';

describe('resolveDlqReplayPolicy', () => {
  it('refuses replay by default (kill switch off)', () => {
    const policy = resolveDlqReplayPolicy({});
    expect(policy.allowed).toBe(false);
  });

  it('refuses replay when the kill switch is explicitly disabled', () => {
    const policy = resolveDlqReplayPolicy({ enabled: false });
    expect(policy.allowed).toBe(false);
  });

  it('allows replay only when explicitly enabled', () => {
    const policy = resolveDlqReplayPolicy({ enabled: true });
    expect(policy.allowed).toBe(true);
  });
});

describe('requestCorrelationId', () => {
  it('resolves a correlation id from the incoming request headers', () => {
    const correlationId = requestCorrelationId({
      headers: { 'x-correlation-id': 'corr-123' },
    });
    expect(correlationId).toBe('corr-123');
  });

  it('reuses the resolved correlation id for the handler', () => {
    const request = { headers: { 'x-correlation-id': 'corr-456' } };
    const resolved = requestCorrelationId(request);
    const handlerCorrelationId = requestCorrelationId(request);
    expect(handlerCorrelationId).toBe(resolved);
    expect(handlerCorrelationId).toBe('corr-456');
  });

  it('generates a correlation id when the request does not provide one', () => {
    const correlationId = requestCorrelationId({ headers: {} });
    expect(typeof correlationId).toBe('string');
    expect(correlationId.length).toBeGreaterThan(0);
  });
});
