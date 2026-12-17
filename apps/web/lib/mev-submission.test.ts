import { submitTransaction, submitViaApi, submitViaMevRpc } from "./mev-submission";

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

describe("submitViaApi", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("submits the signed XDR through the standard Swyft API backend", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";
    const apiResponse = { hash: "abc123", status: "PENDING" };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => apiResponse,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await submitViaApi(signedXdr);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toContain("/api/mev/submit");
    expect(calledInit.method).toBe("POST");

    const body = JSON.parse(calledInit.body);
    expect(body).toEqual({ signedXdr });

    expect(result).toEqual(apiResponse);
  });

  it("throws when the API backend returns an error", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: "Submission failed" }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(submitViaApi(signedXdr)).rejects.toThrow();
  });
});

describe("submitTransaction", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("posts the signed XDR directly to the Soroban RPC when MEV is enabled with a valid endpoint", async () => {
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

    const result = await submitTransaction(signedXdr, {
      mevEnabled: true,
      mevRpcUrl: rpcUrl,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(rpcUrl);
    expect(calledInit.method).toBe("POST");

    const body = JSON.parse(calledInit.body);
    expect(body.method).toBe("sendTransaction");
    expect(body.params).toEqual({ transaction: signedXdr });

    expect(result).toEqual(rpcResponse.result);
  });

  it("falls back to the standard API when MEV is disabled", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";
    const apiResponse = { hash: "abc123", status: "PENDING" };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => apiResponse,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await submitTransaction(signedXdr, {
      mevEnabled: false,
      mevRpcUrl: "https://soroban-testnet.stellar.org",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toContain("/api/mev/submit");
    expect(calledInit.method).toBe("POST");

    const body = JSON.parse(calledInit.body);
    expect(body).toEqual({ signedXdr });

    expect(result).toEqual(apiResponse);
  });

  it("falls back to the standard API when the MEV endpoint is invalid", async () => {
    const signedXdr = "AAAAAgAAAABsignedXdr==";
    const apiResponse = { hash: "abc123", status: "PENDING" };

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => apiResponse,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await submitTransaction(signedXdr, {
      mevEnabled: true,
      mevRpcUrl: "not-a-valid-url",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(calledUrl).toContain("/api/mev/submit");
    expect(calledInit.method).toBe("POST");

    const body = JSON.parse(calledInit.body);
    expect(body).toEqual({ signedXdr });

    expect(result).toEqual(apiResponse);
  });

  it("propagates MEV submission errors without falling back to the standard API", async () => {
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

    await expect(
      submitTransaction(signedXdr, {
        mevEnabled: true,
        mevRpcUrl: rpcUrl,
      })
    ).rejects.toThrow("Invalid transaction");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(rpcUrl);
  });
});
