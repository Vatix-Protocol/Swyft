import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { buildExactOutputSwapTx, buildSwapTx, resolveSourceAccount } from "./swap";

describe("resolveSourceAccount", () => {
  it("returns an explicit sourceAccount verbatim", () => {
    const sourceAccount = Keypair.random().publicKey();

    expect(resolveSourceAccount(sourceAccount)).toBe(sourceAccount);
    expect(resolveSourceAccount(sourceAccount)).toBe(
      resolveSourceAccount(sourceAccount),
    );
  });

  it("generates a random placeholder keypair when sourceAccount is omitted", () => {
    const first = resolveSourceAccount();
    const second = resolveSourceAccount();

    expect(() => Keypair.fromPublicKey(first)).not.toThrow();
    expect(() => Keypair.fromPublicKey(second)).not.toThrow();
    expect(first).not.toBe(second);
  });
});

describe("buildSwapTx", () => {
  const baseParams = {
    tokenIn: Keypair.random().publicKey(),
    tokenOut: Keypair.random().publicKey(),
    amountIn: "1000000",
    minAmountOut: "900000",
    recipient: Keypair.random().publicKey(),
    deadline: Math.floor(Date.now() / 1000) + 600,
  };

  it("builds an unsigned Soroban transaction invoking exact_input_single", () => {
    const xdr = buildSwapTx(baseParams);
    const tx = TransactionBuilder.fromXDR(xdr, "Test SDF Network ; September 2015");

    expect(tx.signatures).toHaveLength(0);
    expect(xdr).toContain("exact_input_single");
  });

  it("is deterministic when sourceAccount is supplied", () => {
    const sourceAccount = Keypair.random().publicKey();

    const first = buildSwapTx({ ...baseParams, sourceAccount });
    const second = buildSwapTx({ ...baseParams, sourceAccount });

    expect(first).toBe(second);
  });

  it("uses a placeholder source account when sourceAccount is omitted", () => {
    const first = buildSwapTx(baseParams);
    const second = buildSwapTx(baseParams);

    expect(first).not.toBe(second);
  });

  it("throws when required swap parameters are missing", () => {
    expect(() =>
      buildSwapTx({ ...baseParams, amountIn: "" }),
    ).toThrow();
  });
});

describe("buildExactOutputSwapTx", () => {
  const baseParams = {
    tokenIn: Keypair.random().publicKey(),
    tokenOut: Keypair.random().publicKey(),
    amountOut: "1000000",
    maxAmountIn: "1100000",
    recipient: Keypair.random().publicKey(),
    deadline: Math.floor(Date.now() / 1000) + 600,
  };

  it("builds an unsigned Soroban transaction invoking exact_output_single", () => {
    const xdr = buildExactOutputSwapTx(baseParams);
    const tx = TransactionBuilder.fromXDR(xdr, "Test SDF Network ; September 2015");

    expect(tx.signatures).toHaveLength(0);
    expect(xdr).toContain("exact_output_single");
  });

  it("encodes the exact tokenOut amount and maximum tokenIn spend", () => {
    const xdr = buildExactOutputSwapTx(baseParams);

    expect(xdr).toContain(baseParams.amountOut);
    expect(xdr).toContain(baseParams.maxAmountIn);
  });

  it("is deterministic when sourceAccount is supplied", () => {
    const sourceAccount = Keypair.random().publicKey();

    const first = buildExactOutputSwapTx({ ...baseParams, sourceAccount });
    const second = buildExactOutputSwapTx({ ...baseParams, sourceAccount });

    expect(first).toBe(second);
  });
});
