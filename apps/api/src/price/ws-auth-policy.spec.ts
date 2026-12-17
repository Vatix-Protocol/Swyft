import { describe, expect, it } from 'vitest';
import { isActionAllowed, isValidPoolId } from './ws-auth-policy';

describe('isActionAllowed', () => {
  it('allows anonymous sessions to perform read-only actions', () => {
    expect(isActionAllowed('subscribe')).toBe(true);
    expect(isActionAllowed('unsubscribe')).toBe(true);
  });

  it('rejects non-read-only actions for anonymous sessions', () => {
    expect(isActionAllowed('publish')).toBe(false);
    expect(isActionAllowed('write')).toBe(false);
  });
});

describe('isValidPoolId', () => {
  it('accepts contract ids and slugs', () => {
    expect(isValidPoolId('SP1234ABCDEFGHIJKLMNOPQRSTUVWXYZ.pool-token')).toBe(true);
    expect(isValidPoolId('pool-slug')).toBe(true);
  });

  it('rejects adversarial or malformed input', () => {
    expect(isValidPoolId('')).toBe(false);
    expect(isValidPoolId('   ')).toBe(false);
    expect(isValidPoolId('../etc/passwd')).toBe(false);
    expect(isValidPoolId('pool id with spaces')).toBe(false);
    expect(isValidPoolId('pool<script>')).toBe(false);
  });
});
