import { renderHook, act } from '@testing-library/react';
import { useAuthToken } from './useAuthToken';
import { getAuthToken } from '../lib/auth';

jest.mock('../lib/auth', () => ({
  getAuthToken: jest.fn(),
}));

const mockedGetAuthToken = getAuthToken as jest.Mock;

describe('useAuthToken', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    window.localStorage.clear();
  });

  it('reads the token on mount via getAuthToken()', () => {
    mockedGetAuthToken.mockReturnValue('initial-token');

    const { result } = renderHook(() => useAuthToken());

    expect(mockedGetAuthToken).toHaveBeenCalledTimes(1);
    expect(result.current).toBe('initial-token');
  });

  it('returns null when no token is present', () => {
    mockedGetAuthToken.mockReturnValue(null);

    const { result } = renderHook(() => useAuthToken());

    expect(result.current).toBeNull();
  });

  it('updates when the token changes via the storage event', () => {
    mockedGetAuthToken.mockReturnValue('initial-token');

    const { result } = renderHook(() => useAuthToken());
    expect(result.current).toBe('initial-token');

    mockedGetAuthToken.mockReturnValue('updated-token');

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'authToken' }));
    });

    expect(result.current).toBe('updated-token');
  });

  it('returns null when the token is cleared', () => {
    mockedGetAuthToken.mockReturnValue('initial-token');

    const { result } = renderHook(() => useAuthToken());
    expect(result.current).toBe('initial-token');

    mockedGetAuthToken.mockReturnValue(null);

    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'authToken' }));
    });

    expect(result.current).toBeNull();
  });
});
