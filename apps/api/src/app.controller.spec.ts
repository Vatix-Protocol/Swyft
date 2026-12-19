import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CacheService } from './cache/cache.service';
import { PrismaService } from './prisma/prisma.service';
import { ROUTER_ERROR_CODES } from './common/errors/router-error-codes';

function mockResponse() {
  return {
    status: jest.fn().mockReturnThis(),
  } as unknown as import('express').Response;
}

describe('AppController', () => {
  let appController: AppController;

  async function buildController(
    queryRaw: jest.Mock,
    ping: jest.Mock,
  ): Promise<AppController> {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: PrismaService, useValue: { $queryRaw: queryRaw } },
        { provide: CacheService, useValue: { ping } },
      ],
    }).compile();

    return app.get<AppController>(AppController);
  }

  beforeEach(async () => {
    appController = await buildController(
      jest.fn().mockResolvedValue([{ ok: 1 }]),
      jest.fn().mockResolvedValue(true),
    );
  });

  describe('root', () => {
    it('should return "Hello World!"', () => {
      expect(appController.getHello()).toBe('Hello World!');
    });
  });

  describe('health (/health)', () => {
    it('returns HTTP 200 and healthy payload when all checks pass', async () => {
      const res = mockResponse();
      const result = await appController.health(res);

      expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(result.status).toBe('ok');
      expect(result.checks).toEqual({ postgres: true, redis: true });
    });

    it('returns HTTP 503 when a dependency is degraded', async () => {
      const degradedController = await buildController(
        jest.fn().mockRejectedValue(new Error('db down')),
        jest.fn().mockResolvedValue(true),
      );
      const res = mockResponse();
      const result = await degradedController.health(res);

      expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
      expect(result.status).toBe('degraded');
      expect(result.checks).toEqual({ postgres: false, redis: true });
    });
  });

  describe('readiness (/health/ready)', () => {
    it('returns 200 and ready when all dependencies are available', async () => {
      const res = mockResponse();
      const result = await appController.ready(res);

      expect(res.status).toHaveBeenCalledWith(HttpStatus.OK);
      expect(result.status).toBe('ready');
      expect(result.checks).toEqual({ db: 'up', cache: 'up' });
    });

    it('fails closed with 503 and a stable error code when the DB is unavailable', async () => {
      const controller = await buildController(
        jest.fn().mockRejectedValue(new Error('db down')),
        jest.fn().mockResolvedValue(true),
      );
      const res = mockResponse();
      const result = await controller.ready(res);

      expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
      expect(result.status).toBe('degraded');
      expect(result.code).toBe('DEPENDENCY_UNAVAILABLE');
      expect(result.checks).toEqual({ db: 'down', cache: 'up' });
    });

    it('fails closed with 503 and a stable error code when the cache is unavailable', async () => {
      const controller = await buildController(
        jest.fn().mockResolvedValue([{ ok: 1 }]),
        jest.fn().mockRejectedValue(new Error('redis down')),
      );
      const res = mockResponse();
      const result = await controller.ready(res);

      expect(res.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
      expect(result.status).toBe('degraded');
      expect(result.code).toBe('DEPENDENCY_UNAVAILABLE');
      expect(result.checks).toEqual({ db: 'up', cache: 'down' });
    });

    it('never leaks secrets, connection strings, or internal hostnames', async () => {
      const controller = await buildController(
        jest
          .fn()
          .mockRejectedValue(
            new Error('postgres://user:secret@internal-db:5432/swyft'),
          ),
        jest.fn().mockResolvedValue(true),
      );
      const res = mockResponse();
      const result = await controller.ready(res);

      const serialized = JSON.stringify(result);
      expect(serialized).not.toContain('secret');
      expect(serialized).not.toContain('internal-db');
      expect(serialized).not.toContain('postgres://');
    });
  });

  describe('rejectMultiHop', () => {
    it('returns a stable error payload with echoed correlationId when hops > 1', () => {
      const result = appController.rejectMultiHop(2, 'corr-123');

      expect(result).toEqual({
        code: ROUTER_ERROR_CODES.MULTI_HOP_NOT_SUPPORTED,
        message: 'Multi-hop routing is not supported',
        correlationId: 'corr-123',
      });
    });

    it('returns null when hops is undefined, 0, or 1', () => {
      expect(appController.rejectMultiHop(undefined, 'corr-123')).toBeNull();
      expect(appController.rejectMultiHop(0, 'corr-123')).toBeNull();
      expect(appController.rejectMultiHop(1, 'corr-123')).toBeNull();
    });
  });
});
