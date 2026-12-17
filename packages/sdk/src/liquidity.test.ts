import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Address, Contract, TransactionBuilder, Networks, BASE_FEE, Keypair, xdr } from '@stellar/stellar-sdk';
import { buildCollectTx } from './liquidity';

const CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const SOURCE = Keypair.random().publicKey();

const mockInvoke = vi.fn();

vi.mock('@stellar/stellar-sdk', async () => {
  const actual = await vi.importActual<typeof import('@stellar/stellar-sdk')>('@stellar/stellar-sdk');
  return {
    ...actual,
    Contract: vi.fn().mockImplementation(() => ({
      call: (...args: unknown[]) => mockInvoke(...args),
    })),
  };
});

describe('buildCollectTx', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
  });

  it('builds an unsigned collect-fees transaction XDR with a real Soroban contract invocation', async () => {
    const fakeOp = {
      type: 'invokeHostFunction',
      func: xdr.HostFunction.hostFunctionTypeInvokeContract(
        new xdr.InvokeContractArgs({
          contractAddress: Address.fromString(CONTRACT_ID).toScAddress(),
          functionName: 'collect_fees',
          args: [],
        }),
      ),
    };
    mockInvoke.mockReturnValue(fakeOp);

    const xdrString = await buildCollectTx({
      contractId: CONTRACT_ID,
      source: SOURCE,
      networkPassphrase: Networks.TESTNET,
    });

    expect(typeof xdrString).toBe('string');
    expect(xdrString.length).toBeGreaterThan(0);

    const tx = TransactionBuilder.fromXDR(xdrString, Networks.TESTNET);
    expect(tx.signatures).toHaveLength(0);
    expect(tx.operations).toHaveLength(1);
    expect(tx.operations[0].type).toBe('invokeHostFunction');
    expect(mockInvoke).toHaveBeenCalledWith('collect_fees');
  });

  it('rejects when the Soroban invocation cannot be constructed', async () => {
    mockInvoke.mockImplementation(() => {
      throw new Error('contract invocation failed');
    });

    await expect(
      buildCollectTx({
        contractId: CONTRACT_ID,
        source: SOURCE,
        networkPassphrase: Networks.TESTNET,
      }),
    ).rejects.toThrow('contract invocation failed');
  });
});
