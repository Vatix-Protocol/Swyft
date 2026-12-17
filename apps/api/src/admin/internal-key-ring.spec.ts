import { loadKeyRing } from './internal-key-ring';

describe('internal key ring previousExpiresAt', () => {
  it('parses a valid ISO-8601 expiry to epoch ms', () => {
    const ring = loadKeyRing('INTERNAL_API_KEY', {
      INTERNAL_API_KEY: 'current-key',
      INTERNAL_API_KEY_PREVIOUS: 'previous-key',
      INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: '2030-01-01T00:00:00.000Z',
    });

    expect(ring.previousExpiresAt).toBe(Date.parse('2030-01-01T00:00:00.000Z'));
  });

  it('returns undefined when the expiry is unset', () => {
    const ring = loadKeyRing('INTERNAL_API_KEY', {
      INTERNAL_API_KEY: 'current-key',
      INTERNAL_API_KEY_PREVIOUS: 'previous-key',
    });

    expect(ring.previousExpiresAt).toBeUndefined();
  });

  it('returns undefined when the expiry is empty', () => {
    const ring = loadKeyRing('INTERNAL_API_KEY', {
      INTERNAL_API_KEY: 'current-key',
      INTERNAL_API_KEY_PREVIOUS: 'previous-key',
      INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: '',
    });

    expect(ring.previousExpiresAt).toBeUndefined();
  });

  it('returns undefined when the expiry is unparseable', () => {
    const ring = loadKeyRing('INTERNAL_API_KEY', {
      INTERNAL_API_KEY: 'current-key',
      INTERNAL_API_KEY_PREVIOUS: 'previous-key',
      INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: 'not-a-date',
    });

    expect(ring.previousExpiresAt).toBeUndefined();
  });
});
