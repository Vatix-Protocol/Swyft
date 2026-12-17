import { authenticateWallet } from './auth';

describe('authenticateWallet', () => {
  const walletAddress = 'GABC123';
  const nonce = 'test-nonce';
  const signature = 'test-signature';
  const jwt = 'test-jwt';

  let fetchMock: jest.Mock;
  let signMessage: jest.Mock;

  beforeEach(() => {
    localStorage.clear();
    fetchMock = jest.fn();
    signMessage = jest.fn().mockResolvedValue(signature);
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('runs the full handshake, persists the JWT, and returns it', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ nonce }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ token: jwt }),
      });

    const result = await authenticateWallet(walletAddress, signMessage);

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('/auth/nonce'),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(walletAddress),
      }),
    );
    expect(signMessage).toHaveBeenCalledWith(nonce);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('/auth/verify'),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining(signature),
      }),
    );
    expect(localStorage.getItem('swyft_auth_token')).toBe(jwt);
    expect(result).toBe(jwt);
  });

  it('throws when nonce issuance fails', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({ error: 'nonce failed' }),
    });

    await expect(authenticateWallet(walletAddress, signMessage)).rejects.toThrow();
    expect(signMessage).not.toHaveBeenCalled();
    expect(localStorage.getItem('swyft_auth_token')).toBeNull();
  });

  it('throws when the wallet rejects signing', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ nonce }),
    });
    signMessage.mockRejectedValueOnce(new Error('User rejected'));

    await expect(authenticateWallet(walletAddress, signMessage)).rejects.toThrow(
      'User rejected',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('swyft_auth_token')).toBeNull();
  });

  it('throws when verification fails', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ nonce }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: async () => ({ error: 'invalid signature' }),
      });

    await expect(authenticateWallet(walletAddress, signMessage)).rejects.toThrow();
    expect(localStorage.getItem('swyft_auth_token')).toBeNull();
  });
});
