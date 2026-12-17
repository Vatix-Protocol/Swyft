import { Request } from 'express';
import { attachWalletPrincipal, getWalletPrincipal, WalletPrincipal } from './wallet-principal';

function makeRequest(): Request {
  return { headers: {} } as unknown as Request;
}

function makePrincipal(overrides: Partial<WalletPrincipal> = {}): WalletPrincipal {
  return {
    walletAddress: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    scopes: ['positions:read'],
    roles: ['user'],
    correlationId: 'corr-1',
    ...overrides,
  };
}

describe('wallet-principal', () => {
  it('attaches a principal retrievable for the same request object', () => {
    const req = makeRequest();
    const principal = makePrincipal();

    attachWalletPrincipal(req, principal);

    expect(getWalletPrincipal(req)).toEqual(principal);
  });

  it('does not trust principals forged via req.user or req.wallet', () => {
    const req = makeRequest() as Request & { user?: unknown; wallet?: unknown };
    req.user = { walletAddress: 'GFORGED' };
    req.wallet = 'GFORGED';

    expect(getWalletPrincipal(req)).toBeUndefined();
  });

  it('keys principals per request object', () => {
    const reqA = makeRequest();
    const reqB = makeRequest();
    const principalA = makePrincipal({ walletAddress: 'GA' });

    attachWalletPrincipal(reqA, principalA);

    expect(getWalletPrincipal(reqA)).toEqual(principalA);
    expect(getWalletPrincipal(reqB)).toBeUndefined();
  });

  it('does not store the principal as an own/enumerable property on the request', () => {
    const req = makeRequest();
    const principal = makePrincipal();

    attachWalletPrincipal(req, principal);

    expect(Object.keys(req)).not.toContain('walletPrincipal');
    expect(Object.prototype.hasOwnProperty.call(req, 'walletPrincipal')).toBe(false);
    expect((req as unknown as Record<string, unknown>).walletPrincipal).toBeUndefined();
  });
});
