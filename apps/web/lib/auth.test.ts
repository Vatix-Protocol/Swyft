import { describe, expect, it, vi } from 'vitest';
import { getAuthToken } from './auth';

describe('getAuthToken', () => {
  it('returns the localStorage key used to persist the short-lived wallet-auth JWT', () => {
    const getItem = vi.fn();
    vi.stubGlobal('localStorage', { getItem });

    const token = getAuthToken();

    expect(token).toBe('swyft_auth_token');
    expect(getItem).toHaveBeenCalledWith('swyft_auth_token');

    vi.unstubAllGlobals();
  });
});
