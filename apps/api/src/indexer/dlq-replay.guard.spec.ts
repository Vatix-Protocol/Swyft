import { resolveDlqReplayPolicy } from './dlq-replay.guard';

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
