import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Keypair } from '@stellar/stellar-sdk';
import { Request } from 'express';
import {
  resolveWalletPrincipal,
  WALLET_AUTH_ERROR_CODES,
} from './current-wallet.decorator';
import {
  attachWalletPrincipal,
  getWalletPrincipal,
  WalletPrincipal,
} from './wallet-principal';

function makeRequest(): Request {
  return { headers: {} } as unknown as Request;
}

function makePrincipal(
  overrides: Partial<WalletPrincipal> = {},
): WalletPrincipal {
  return {
    walletAddress: Keypair.random().publicKey(),
    scopes: ['positions:read'],
    roles: ['user'],
    correlationId: 'corr-123',
    ...overrides,
  } as WalletPrincipal;
}

describe('resolveWalletPrincipal', () => {
  it('resolves and authorizes the trusted principal attached by a guard', () => {
    const request = makeRequest();
    const principal = makePrincipal();
    attachWalletPrincipal(request, principal);

    const resolved = resolveWalletPrincipal(request, {
      scopes: ['positions:read'],
      roles: ['user'],
    });

    expect(resolved).toBe(principal);
  });

  it('fails closed with 401 when no trusted principal is attached', () => {
    const request = makeRequest();

    expect(() => resolveWalletPrincipal(request, undefined)).toThrow(
      UnauthorizedException,
    );
    try {
      resolveWalletPrincipal(request, undefined);
    } catch (error) {
      expect((error as UnauthorizedException).getResponse()).toMatchObject({
        code: WALLET_AUTH_ERROR_CODES.MISSING_WALLET,
      });
    }
  });

  it('rejects a principal whose wallet address is not a valid Stellar key', () => {
    const request = makeRequest();
    attachWalletPrincipal(
      request,
      makePrincipal({ walletAddress: 'not-a-stellar-key' }),
    );

    expect(() => resolveWalletPrincipal(request, undefined)).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a principal missing a required scope with 403', () => {
    const request = makeRequest();
    attachWalletPrincipal(request, makePrincipal({ scopes: [] }));

    expect(() =>
      resolveWalletPrincipal(request, { scopes: ['positions:read'] }),
    ).toThrow(ForbiddenException);
  });

  it('rejects a principal without any of the required roles with 403', () => {
    const request = makeRequest();
    attachWalletPrincipal(request, makePrincipal({ roles: ['user'] }));

    expect(() =>
      resolveWalletPrincipal(request, { roles: ['admin'] }),
    ).toThrow(ForbiddenException);
  });
});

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
  });
});
