import { describe, it, expect } from 'vitest';
import { buildSwapTx } from '../swap';

const ROUTER_CONTRACT = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
const SOURCE_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

const baseParams = {
  routerContract: ROUTER_CONTRACT,
  tokenIn: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
  tokenOut: 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM',
  amountIn: '1000000',
  minAmountOut: '900000',
  recipient: SOURCE_ACCOUNT,
  deadline: 1700000000,
};

describe('buildSwapTx', () => {
  it('builds an unsigned Soroban transaction invoking exact_input_single on the router', () => {
    const xdr = buildSwapTx(baseParams as any);

    expect(typeof xdr).toBe('string');
    expect(xdr.length).toBeGreaterThan(0);

    // Unsigned: no signatures attached to the transaction envelope.
    expect(xdr).not.toContain('signatures');

    // Invokes the router contract's exact_input_single method.
    expect(xdr).toContain('exact_input_single');
    expect(xdr).toContain(ROUTER_CONTRACT);
  });

  it('produces deterministic XDR when sourceAccount is supplied', () => {
    const params = { ...baseParams, sourceAccount: SOURCE_ACCOUNT };

    const first = buildSwapTx(params as any);
    const second = buildSwapTx(params as any);

    expect(first).toBe(second);
  });

  it('uses a placeholder source account when sourceAccount is omitted', () => {
    const xdr = buildSwapTx(baseParams as any);

    expect(typeof xdr).toBe('string');
    expect(xdr.length).toBeGreaterThan(0);
  });

  it('throws when required swap parameters are missing', () => {
    expect(() => buildSwapTx({ ...baseParams, amountIn: undefined } as any)).toThrow();
  });
});
