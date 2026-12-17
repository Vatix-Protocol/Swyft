import { submitViaMevRpc } from "./mev-submission";

describe("submitViaMevRpc", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("submits the signed XDR via the Soroban RPC sendTransaction method", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";
    const rpcUrl = "https://soroban-testnet.stellar.org";
    const rpcResponse = {
      jsonrpc: "2.0",
      id: 1,
      result: { hash: "abc123", status: "PENDING" },
    };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => rpcResponse,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await submitViaMevRpc(signedXdr, rpcUrl);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(rpcUrl);
    expect(calledInit.method).toBe("POST");

    const body = JSON.parse(calledInit.body);
    expect(body.jsonrpc).toBe("2.0");
    expect(body.method).toBe("sendTransaction");
    expect(body.params).toEqual({ transaction: signedXdr });

    expect(result).toEqual(rpcResponse.result);
  });

  it("throws when the RPC returns an error", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";
    const rpcUrl = "https://soroban-testnet.stellar.org";
    const rpcError = {
      jsonrpc: "2.0",
      id: 1,
      error: { code: -32602, message: "Invalid transaction" },
    };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => rpcError,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(submitViaMevRpc(signedXdr, rpcUrl)).rejects.toThrow(
      "Invalid transaction"
    );
  });
});
