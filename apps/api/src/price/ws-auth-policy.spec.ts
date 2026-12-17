import { authenticateWsHandshake, positiveInt } from './ws-auth-policy';

describe('positiveInt', () => {
  it('returns the configured positive integer value', () => {
    expect(positiveInt('5', 1)).toBe(5);
    expect(positiveInt(10, 1)).toBe(10);
  });

  it('falls back to the default when the value is missing or not a positive integer', () => {
    expect(positiveInt(undefined, 7)).toBe(7);
    expect(positiveInt('', 7)).toBe(7);
    expect(positiveInt('0', 7)).toBe(7);
    expect(positiveInt('-3', 7)).toBe(7);
    expect(positiveInt('abc', 7)).toBe(7);
    expect(positiveInt('1.5', 7)).toBe(7);
  });
});

describe('authenticateWsHandshake', () => {
  it('reads the token from the ?token= query parameter on the handshake request', () => {
    const request = { url: '/price/ws?token=abc123' } as any;
    const result = authenticateWsHandshake(request);
    expect(result).toBeTruthy();
  });

  it('rejects the handshake when the token is missing or invalid', () => {
    const missing = { url: '/price/ws' } as any;
    expect(authenticateWsHandshake(missing)).toBeFalsy();

    const invalid = { url: '/price/ws?token=not-a-valid-token' } as any;
    expect(authenticateWsHandshake(invalid)).toBeFalsy();
  });
});
