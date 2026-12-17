import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { resolveSourceAccount } from "./swap";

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
