import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Keypair } from '@stellar/stellar-sdk';
import { Request } from 'express';
import {
  resolveWalletPrincipal,
  WALLET_AUTH_ERROR_CODES,
} from './current-wallet.decorator';
import { attachWalletPrincipal, WalletPrincipal } from './wallet-principal';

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
