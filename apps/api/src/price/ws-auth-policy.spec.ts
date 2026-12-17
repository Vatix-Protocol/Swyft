import { describe, expect, it } from 'vitest';
import { isActionAllowed } from './ws-auth-policy';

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
