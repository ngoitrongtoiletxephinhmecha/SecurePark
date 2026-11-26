import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';
import { PrismaService } from '../prisma/prisma.service';

describe('HealthController', () => {
  it('returns ok when database query succeeds', async () => {
    const prismaMock = {
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as unknown as PrismaService;

    const service = new HealthService(prismaMock);
    const controller = new HealthController(service);

    const result = await controller.getHealth();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('up');
    expect(result.service).toBe('securepark-api');
  });

  it('throws ServiceUnavailableException when database query fails', async () => {
    const prismaMock = {
      $queryRaw: jest.fn().mockRejectedValue(new Error('Connection refused')),
    } as unknown as PrismaService;

    const service = new HealthService(prismaMock);
    const controller = new HealthController(service);

    await expect(controller.getHealth()).rejects.toThrow(ServiceUnavailableException);
  });
});
