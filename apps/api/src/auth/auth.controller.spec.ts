import { AuthController, CORRELATION_ID_HEADER } from './auth.controller';
import type { AuthService } from './auth.service';

describe('AuthController correlation id handling', () => {
  const verifyWallet = jest.fn();
  const controller = new AuthController({ verifyWallet } as unknown as AuthService);

  beforeEach(() => {
    verifyWallet.mockReset();
    verifyWallet.mockResolvedValue({ accessToken: 'token', correlationId: 'ignored' });
  });

  it('prefers a sane, bounded client-supplied correlation id', async () => {
    await controller.verifyWallet(
      { walletAddress: 'GABC', nonce: 'n', signature: 's' } as never,
      'client-correlation_123:abc.def',
    );

    expect(verifyWallet).toHaveBeenCalledWith(
      expect.anything(),
      'client-correlation_123:abc.def',
    );
  });

  it('generates a fresh bounded id when the supplied value is missing or empty', async () => {
    await controller.verifyWallet(
      { walletAddress: 'GABC', nonce: 'n', signature: 's' } as never,
      '   ',
    );

    const generated = verifyWallet.mock.calls[0][1] as string;
    expect(generated).toBeTruthy();
    expect(generated.length).toBeLessThanOrEqual(128);
    expect(generated).not.toBe('   ');
  });

  it('generates a fresh bounded id when the supplied value exceeds the bound', async () => {
    const oversized = 'a'.repeat(129);

    await controller.verifyWallet(
      { walletAddress: 'GABC', nonce: 'n', signature: 's' } as never,
      oversized,
    );

    const generated = verifyWallet.mock.calls[0][1] as string;
    expect(generated).not.toBe(oversized);
    expect(generated.length).toBeLessThanOrEqual(128);
  });

  it('rejects unsafe characters and falls back to a generated id', async () => {
    await controller.verifyWallet(
      { walletAddress: 'GABC', nonce: 'n', signature: 's' } as never,
      'bad id with spaces',
    );

    const generated = verifyWallet.mock.calls[0][1] as string;
    expect(generated).not.toBe('bad id with spaces');
    expect(generated.length).toBeLessThanOrEqual(128);
  });

  it('uses a sane request header when the explicit header is absent', async () => {
    await controller.verifyWallet(
      { walletAddress: 'GABC', nonce: 'n', signature: 's' } as never,
      undefined,
      {
        headers: { [CORRELATION_ID_HEADER]: 'req-header-id' },
      } as never,
    );

    expect(verifyWallet).toHaveBeenCalledWith(expect.anything(), 'req-header-id');
  });
});
