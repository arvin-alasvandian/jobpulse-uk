import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  HealthService,
  type Liveness,
  type Readiness,
} from './health.service.js';

@Controller()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get('health')
  getHealth(): Liveness {
    return this.healthService.getLiveness();
  }

  @Get('ready')
  async getReady(): Promise<Readiness> {
    const readiness = await this.healthService.getReadiness();
    if (readiness.status === 'error') {
      throw new ServiceUnavailableException(readiness);
    }
    return readiness;
  }
}
