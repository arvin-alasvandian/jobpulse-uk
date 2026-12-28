import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';

export interface Liveness {
  status: 'ok';
}

export type Readiness =
  { status: 'ok'; database: 'up' } | { status: 'error'; database: 'down' };

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  getLiveness(): Liveness {
    return { status: 'ok' };
  }

  async getReadiness(): Promise<Readiness> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'up' };
    } catch (error) {
      this.logger.error('Database check failed', error);
      return { status: 'error', database: 'down' };
    }
  }
}
