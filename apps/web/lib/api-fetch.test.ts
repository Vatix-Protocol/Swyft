import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api-fetch';

describe('apiFetch', () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.NEXT_PUBLIC_SWYFT_API_KEY;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.NEXT_PUBLIC_SWYFT_API_KEY;
    } else {
      process.env.NEXT_PUBLIC_SWYFT_API_KEY = originalApiKey;
    }
  });

  it('attaches the X-Api-Key header when NEXT_PUBLIC_SWYFT_API_KEY is set', async () => {
    process.env.NEXT_PUBLIC_SWYFT_API_KEY = 'test-api-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await apiFetch('https://api.example.com/markets');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get('X-Api-Key')).toBe('test-api-key');
  });

  it('emits a single warning when NEXT_PUBLIC_SWYFT_API_KEY is unset', async () => {
    delete process.env.NEXT_PUBLIC_SWYFT_API_KEY;
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await apiFetch('https://api.example.com/markets');

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get('X-Api-Key')).toBeNull();
  });

  it('preserves caller-supplied init.headers', async () => {
    process.env.NEXT_PUBLIC_SWYFT_API_KEY = 'test-api-key';
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await apiFetch('https://api.example.com/markets', {
      headers: { 'X-Custom-Header': 'custom-value' },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(headers.get('X-Custom-Header')).toBe('custom-value');
    expect(headers.get('X-Api-Key')).toBe('test-api-key');
  });
});
