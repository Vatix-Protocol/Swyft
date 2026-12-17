import {
  keyRingConfigProblems,
  loadKeyRing,
  matchKeyRing,
  MAX_ROTATION_WINDOW_MS,
  PLACEHOLDER_INTERNAL_API_KEY,
  type KeyRing,
} from './internal-key-ring';

describe('internal key ring', () => {
  const now = Date.parse('2025-01-01T00:00:00.000Z');
  const future = new Date(now + 60 * 60 * 1000).toISOString();

  describe('keyRingConfigProblems', () => {
    it('returns an empty list for a valid ring configuration', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: 'previous-secret-value',
        previousExpiresAt: now + 60 * 60 * 1000,
      };
      const env = {
        INTERNAL_API_KEY: ring.current,
        INTERNAL_API_KEY_PREVIOUS: ring.previous,
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: future,
      };

      expect(keyRingConfigProblems(ring, env, now)).toEqual([]);
    });

    it('returns an empty list when no previous key is configured', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
      };

      expect(keyRingConfigProblems(ring, {}, now)).toEqual([]);
    });

    it('reports human-readable problems for invalid rotation settings', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        previous: 'previous-secret-value',
        previousExpiresAt: now + MAX_ROTATION_WINDOW_MS + 1,
      };
      const env = {
        INTERNAL_API_KEY_PREVIOUS: ring.previous,
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: new Date(
          ring.previousExpiresAt,
        ).toISOString(),
      };

      const problems = keyRingConfigProblems(ring, env, now);

      expect(problems).toEqual(
        expect.arrayContaining([
          'INTERNAL_API_KEY_PREVIOUS is set but INTERNAL_API_KEY is not',
          'INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT must be within 7 days of boot',
        ]),
      );
      for (const problem of problems) {
        expect(typeof problem).toBe('string');
        expect(problem.length).toBeGreaterThan(0);
      }
    });

    it('reports when the previous key equals the current key', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'same-secret-value',
        previous: 'same-secret-value',
        previousExpiresAt: now + 60 * 60 * 1000,
      };

      expect(keyRingConfigProblems(ring, {}, now)).toContain(
        'INTERNAL_API_KEY_PREVIOUS must differ from INTERNAL_API_KEY',
      );
    });

    it('reports when the previous key is the placeholder value', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: PLACEHOLDER_INTERNAL_API_KEY,
        previousExpiresAt: now + 60 * 60 * 1000,
      };

      expect(keyRingConfigProblems(ring, {}, now)).toContain(
        'INTERNAL_API_KEY_PREVIOUS must not be the placeholder value',
      );
    });

    it('reports when the previous expiry is missing or unparseable', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: 'previous-secret-value',
      };

      expect(keyRingConfigProblems(ring, {}, now)).toContain(
        'INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT must be a valid ISO-8601 timestamp',
      );
    });

    it('reports when the expiry is set without a previous key', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
      };
      const env = {
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: future,
      };

      expect(keyRingConfigProblems(ring, env, now)).toContain(
        'INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT is set but INTERNAL_API_KEY_PREVIOUS is not',
      );
    });

    it('never includes key material in problem messages', () => {
      const current = 'super-secret-current-key-material';
      const previous = 'super-secret-previous-key-material';
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current,
        previous,
        previousExpiresAt: now + MAX_ROTATION_WINDOW_MS + 1,
      };
      const env = {
        INTERNAL_API_KEY: current,
        INTERNAL_API_KEY_PREVIOUS: previous,
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: new Date(
          ring.previousExpiresAt,
        ).toISOString(),
      };

      const problems = keyRingConfigProblems(ring, env, now);

      expect(problems.length).toBeGreaterThan(0);
      for (const problem of problems) {
        expect(problem).not.toContain(current);
        expect(problem).not.toContain(previous);
      }
    });
  });

  describe('loadKeyRing', () => {
    it('loads current, previous, and expiry from env', () => {
      const ring = loadKeyRing('INTERNAL_API_KEY', {
        INTERNAL_API_KEY: 'current-secret-value',
        INTERNAL_API_KEY_PREVIOUS: 'previous-secret-value',
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: future,
      });

      expect(ring).toEqual({
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: 'previous-secret-value',
        previousExpiresAt: Date.parse(future),
      });
    });

    it('treats an unparseable expiry as undefined', () => {
      const ring = loadKeyRing('INTERNAL_API_KEY', {
        INTERNAL_API_KEY: 'current-secret-value',
        INTERNAL_API_KEY_PREVIOUS: 'previous-secret-value',
        INTERNAL_API_KEY_PREVIOUS_EXPIRES_AT: 'not-a-date',
      });

      expect(ring.previousExpiresAt).toBeUndefined();
    });
  });

  describe('matchKeyRing', () => {
    it('fails closed when no current key is configured', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        previous: 'previous-secret-value',
        previousExpiresAt: now + 60 * 60 * 1000,
      };

      expect(matchKeyRing('previous-secret-value', ring, now)).toEqual({
        ok: false,
        reason: 'not_configured',
      });
    });

    it('rejects a missing presented key', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
      };

      expect(matchKeyRing(undefined, ring, now)).toEqual({
        ok: false,
        reason: 'missing',
      });
    });

    it('matches the current key', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
      };

      expect(matchKeyRing('current-secret-value', ring, now)).toEqual({
        ok: true,
        slot: 'current',
      });
    });

    it('matches the previous key during the rotation window', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: 'previous-secret-value',
        previousExpiresAt: now + 60 * 60 * 1000,
      };

      expect(matchKeyRing('previous-secret-value', ring, now)).toEqual({
        ok: true,
        slot: 'previous',
      });
    });

    it('rejects the previous key after the rotation window expires', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
        previous: 'previous-secret-value',
        previousExpiresAt: now - 1,
      };

      expect(matchKeyRing('previous-secret-value', ring, now)).toEqual({
        ok: false,
        reason: 'previous_expired',
      });
    });

    it('rejects an unknown key', () => {
      const ring: KeyRing = {
        name: 'INTERNAL_API_KEY',
        current: 'current-secret-value',
      };

      expect(matchKeyRing('wrong-secret-value', ring, now)).toEqual({
        ok: false,
        reason: 'invalid',
      });
    });
  });
});
