import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useRemoveLiquidity } from './useRemoveLiquidity';

const buildCollectTx = vi.fn();
const buildBurnTx = vi.fn();

vi.mock('@swyft/sdk', () => ({
  buildCollectTx: (...args: unknown[]) => buildCollectTx(...args),
  buildBurnTx: (...args: unknown[]) => buildBurnTx(...args),
}));

vi.mock('@/context/NetworkContext', () => ({
  useNetworkContext: () => ({ apiBase: 'https://api.test', network: 'testnet' }),
}));

const reportTx = vi.fn();
vi.mock('@/context/TransactionStatusContext', () => ({
  useTransactionStatus: () => ({ reportTx }),
}));

const position = {
  id: 'pos-1',
  poolId: 'pool-1',
  liquidity: '1000',
  ownerWallet: 'GOWNER',
} as never;

describe('useRemoveLiquidity.collectFees', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    buildCollectTx.mockReturnValue({ xdr: 'unsigned-xdr' });
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ hash: 'tx-hash', successful: true }),
    }) as never;
  });

  it('collects uncollected fees without removing liquidity', async () => {
    const signXdr = vi.fn().mockResolvedValue('signed-xdr');
    const { result } = renderHook(() =>
      useRemoveLiquidity(position, 'token', signXdr)
    );

    await act(async () => {
      await result.current.collectFees();
    });

    // Uses the collect-fees transaction builder, not the burn/remove-liquidity one.
    expect(buildCollectTx).toHaveBeenCalledTimes(1);
    expect(buildBurnTx).not.toHaveBeenCalled();
    expect(buildCollectTx).toHaveBeenCalledWith(
      expect.objectContaining({
        positionId: 'pos-1',
        poolId: 'pool-1',
        ownerAddress: 'GOWNER',
      })
    );
    expect(signXdr).toHaveBeenCalledWith('unsigned-xdr');
    expect(result.current.status).toBe('success');
    expect(result.current.txHash).toBe('tx-hash');
  });

  it('reports a rejected signature as an error without submitting', async () => {
    const signXdr = vi.fn().mockRejectedValue(new Error('User declined access'));
    const { result } = renderHook(() =>
      useRemoveLiquidity(position, 'token', signXdr)
    );

    await act(async () => {
      await result.current.collectFees();
    });

    expect(result.current.status).toBe('error');
    expect(result.current.txError).toBe('rejected');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
