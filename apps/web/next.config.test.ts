import { describe, expect, it } from 'vitest';
import { originOf } from './next.config';

describe('originOf', () => {
  it('builds the Content-Security-Policy documented for the Swyft web app', () => {
    const csp = originOf('https://app.swyft.example');

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toContain("style-src 'self' 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data: blob: https:");
  });

  it('fails when the documented default-src directive is removed', () => {
    const csp = originOf('https://app.swyft.example');

    expect(csp).not.toBe('');
    expect(csp).toMatch(/default-src 'self'/);
  });
});
