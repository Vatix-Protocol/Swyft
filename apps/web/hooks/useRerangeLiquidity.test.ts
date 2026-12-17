import { renderHook, act } from '@testing-library/react';
import { useRerangeLiquidity } from './useRerangeLiquidity';

// Mock Freighter so we can assert the hook never calls it directly.
const freighterSignTransaction = jest.fn();
jest.mock('@stellar/freighter-api', () => ({
  signTransaction: (...args: unknown[]) => freighterSignTransaction(...args),
}));

describe('useRerangeLiquidity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('delegates signing to the provided signXdr parameter instead of calling Freighter directly', async () => {
    const signXdr = jest.fn().mockResolvedValue('signed-xdr');

    const { result } = renderHook(() => useRerangeLiquidity());

    let signed: string | undefined;
    await act(async () => {
      signed = await result.current.rerangeLiquidity({
        positionId: '1',
        newLowerTick: 0,
        newUpperTick: 100,
        signXdr,
      });
    });

    expect(signXdr).toHaveBeenCalledTimes(1);
    expect(signed).toBe('signed-xdr');
    expect(freighterSignTransaction).not.toHaveBeenCalled();
  });

  it('propagates the failure when signXdr rejects', async () => {
    const error = new Error('user rejected signing');
    const signXdr = jest.fn().mockRejectedValue(error);

    const { result } = renderHook(() => useRerangeLiquidity());

    await expect(
      act(async () => {
        await result.current.rerangeLiquidity({
          positionId: '1',
          newLowerTick: 0,
          newUpperTick: 100,
          signXdr,
        });
      }),
    ).rejects.toThrow('user rejected signing');

    expect(signXdr).toHaveBeenCalledTimes(1);
    expect(freighterSignTransaction).not.toHaveBeenCalled();
  });
});
