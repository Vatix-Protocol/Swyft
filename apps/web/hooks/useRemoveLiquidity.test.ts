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
});
