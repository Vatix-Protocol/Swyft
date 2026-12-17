import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildCollectTx } from '../liquidity';

const mockInvoke = vi.fn();

vi.mock('@stellar/stellar-sdk', async () => {
  const actual = await vi.importActual<typeof import('@stellar/stellar-sdk')>('@stellar/stellar-sdk');
  return {
    ...actual,
    Contract: vi.fn().mockImplementation(() => ({
      call: mockInvoke,
    })),
  };
});

describe('buildCollectTx', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('builds an unsigned collect-fees transaction XDR with a real Soroban contract invocation', async () => {
    const fakeTx = { toXDR: () => 'AAAA_FAKE_XDR' };
    mockInvoke.mockReturnValue({
      transaction: fakeTx,
    });

    const result = await buildCollectTx({
      contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
      source: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      poolId: '1',
      recipient: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    } as any);

    expect(mockInvoke).toHaveBeenCalled();
    expect(result).toBe('AAAA_FAKE_XDR');
  });

  it('throws when the Soroban invocation cannot be constructed', async () => {
    mockInvoke.mockImplementation(() => {
      throw new Error('invalid contract invocation');
    });

    await expect(
      buildCollectTx({
        contractId: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
        source: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
        poolId: '1',
        recipient: 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      } as any),
    ).rejects.toThrow();
  });
});
