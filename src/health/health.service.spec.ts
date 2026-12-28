import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  const prisma = { $queryRaw: vi.fn() };
  let service: HealthService;

  beforeEach(async () => {
    prisma.$queryRaw.mockReset();
    const module = await Test.createTestingModule({
      providers: [HealthService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(HealthService);
  });

  it('is live without touching the database', () => {
    expect(service.getLiveness()).toEqual({ status: 'ok' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('is ready when the database query works', async () => {
    prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'ok',
      database: 'up',
    });
  });

  it('is not ready when the database query throws', async () => {
    const logError = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    prisma.$queryRaw.mockRejectedValue(new Error('connection refused'));

    await expect(service.getReadiness()).resolves.toEqual({
      status: 'error',
      database: 'down',
    });
    expect(logError).toHaveBeenCalled();

    logError.mockRestore();
  });
});
