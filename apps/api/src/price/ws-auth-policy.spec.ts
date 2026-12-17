import { positiveInt } from './ws-auth-policy';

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
