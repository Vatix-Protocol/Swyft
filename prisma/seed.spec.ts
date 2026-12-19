import { describe, expect, it } from 'vitest';
import { assertSeedAllowed } from './seed';

describe('assertSeedAllowed', () => {
  it('throws when running against a production database', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(() => assertSeedAllowed()).toThrow();
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it('throws when running against a mainnet database', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'mainnet';
    try {
      expect(() => assertSeedAllowed()).toThrow();
    } finally {
      process.env.NODE_ENV = original;
    }
  });

  it('allows seeding in a non-production environment', () => {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = 'development';
    try {
      expect(() => assertSeedAllowed()).not.toThrow();
    } finally {
      process.env.NODE_ENV = original;
    }
  });
});
