import { renderHook, act } from '@testing-library/react';
import { useRemoveLiquidity } from './useRemoveLiquidity';

const mockSubmitXdr = jest.fn();

jest.mock('@/lib/api', () => ({
  submitXdr: (...args: unknown[]) => mockSubmitXdr(...args),
}));

jest.mock('@/hooks/useWallet', () => ({
  useWallet: () => ({
    address: 'GABC123',
    signTransaction: jest.fn(async (xdr: string) => xdr),
  }),
}));

describe('useRemoveLiquidity', () => {
  beforeEach(() => {
    mockSubmitXdr.mockReset();
  });

  it('submits the signed XDR transaction to the Swyft API', async () => {
    mockSubmitXdr.mockResolvedValue({ hash: 'abc123' });

    const { result } = renderHook(() => useRemoveLiquidity());

    await act(async () => {
      await result.current.submitXdr('signed-xdr');
    });

    expect(mockSubmitXdr).toHaveBeenCalledTimes(1);
    expect(mockSubmitXdr).toHaveBeenCalledWith('signed-xdr');
  });

  it('delegates signing to the provided signXdr parameter', async () => {
    const signXdr = jest.fn().mockResolvedValue('signed-xdr');
    const { result } = renderHook(() => useRemoveLiquidity({ signXdr }));

    await act(async () => {
      await result.current.removeLiquidity({
        positionId: '1',
        amount: '100',
        xdr: 'unsigned-xdr',
      });
    });

    expect(signXdr).toHaveBeenCalledWith('unsigned-xdr');
  });

  it('propagates signing failures from signXdr', async () => {
    const signXdr = jest.fn().mockRejectedValue(new Error('signing failed'));
    const { result } = renderHook(() => useRemoveLiquidity({ signXdr }));

    await expect(
      act(async () => {
        await result.current.removeLiquidity({
          positionId: '1',
          amount: '100',
          xdr: 'unsigned-xdr',
        });
      }),
    ).rejects.toThrow('signing failed');

    expect(signXdr).toHaveBeenCalledWith('unsigned-xdr');
  });
});
