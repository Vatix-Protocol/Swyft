import { describe, expect, it, vi, beforeEach } from 'vitest';

const freighterSignMessage = vi.fn();
const walletsKitSignMessage = vi.fn();

vi.mock('@stellar/freighter-api', () => ({
  signMessage: (...args: unknown[]) => freighterSignMessage(...args),
}));

vi.mock('@creit.tech/stellar-wallets-kit', () => ({
  StellarWalletsKit: {
    signMessage: (...args: unknown[]) => walletsKitSignMessage(...args),
  },
}));

import { getAuthToken, resolveMessageSigner } from './auth';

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

describe('resolveMessageSigner', () => {
  beforeEach(() => {
    freighterSignMessage.mockReset();
    walletsKitSignMessage.mockReset();
  });

  it('delegates to Freighter native signMessage for freighter wallet kind', async () => {
    freighterSignMessage.mockResolvedValue({ signedMessage: 'freighter-signed' });

    const signer = resolveMessageSigner('freighter');
    const result = await signer('hello', 'GADDRESS');

    expect(freighterSignMessage).toHaveBeenCalledWith('hello', { address: 'GADDRESS' });
    expect(result).toBe('freighter-signed');
  });

  it('uses wallets-kit signMessage for xbull when available', async () => {
    walletsKitSignMessage.mockResolvedValue({ signedMessage: 'xbull-signed' });

    const signer = resolveMessageSigner('xbull');
    const result = await signer('hello', 'GADDRESS');

    expect(walletsKitSignMessage).toHaveBeenCalledWith('hello', 'GADDRESS');
    expect(freighterSignMessage).not.toHaveBeenCalled();
    expect(result).toBe('xbull-signed');
  });

  it('falls back to Freighter for xbull when wallets-kit signMessage is unavailable', async () => {
    const original = (await import('@creit.tech/stellar-wallets-kit')).StellarWalletsKit as {
      signMessage?: unknown;
    };
    const saved = original.signMessage;
    original.signMessage = undefined;
    freighterSignMessage.mockResolvedValue({ signedMessage: 'fallback-signed' });

    try {
      const signer = resolveMessageSigner('xbull');
      const result = await signer('hello', 'GADDRESS');

      expect(freighterSignMessage).toHaveBeenCalledWith('hello', { address: 'GADDRESS' });
      expect(result).toBe('fallback-signed');
    } finally {
      original.signMessage = saved;
    }
  });
});
