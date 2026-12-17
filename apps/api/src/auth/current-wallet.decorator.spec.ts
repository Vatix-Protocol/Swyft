import { attachWalletPrincipal, getWalletPrincipal } from './wallet-principal';

describe('attachWalletPrincipal', () => {
  it('stores the principal in a module-private WeakMap keyed by the request object', () => {
    const req = {} as Record<string, unknown>;
    const principal = { walletAddress: '0xabc' };

    attachWalletPrincipal(req as never, principal as never);

    expect(getWalletPrincipal(req as never)).toBe(principal);
    expect(Object.keys(req)).toHaveLength(0);
    expect(Object.prototype.hasOwnProperty.call(req, 'user')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(req, 'wallet')).toBe(false);
  });

  it('does not trust principals forged via req.user or req.wallet', () => {
    const req = {
      user: { walletAddress: '0xforged' },
      wallet: { walletAddress: '0xforged' },
    } as Record<string, unknown>;

    expect(getWalletPrincipal(req as never)).toBeUndefined();
  });

  it('keys principals per request object', () => {
    const reqA = {} as Record<string, unknown>;
    const reqB = {} as Record<string, unknown>;
    const principalA = { walletAddress: '0xaaa' };

    attachWalletPrincipal(reqA as never, principalA as never);

    expect(getWalletPrincipal(reqA as never)).toBe(principalA);
    expect(getWalletPrincipal(reqB as never)).toBeUndefined();
  });
});
