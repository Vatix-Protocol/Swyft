import { renderHook, act } from '@testing-library/react';
import { useRemoveLiquidity } from './useRemoveLiquidity';

describe('useRemoveLiquidity', () => {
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
