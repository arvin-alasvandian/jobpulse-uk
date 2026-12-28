import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Env } from '../config/env.validation.js';
import { PrismaClient } from '../generated/prisma/client.js';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        connectionTimeoutMillis: 5000,
      }),
    });
  }

  async onModuleInit() {
    // $connect() does not contact the database when a driver adapter is used,
    // so run a real query to fail at startup if it is unreachable.
    try {
      await this.$queryRaw`SELECT 1`;
    } catch (error) {
      throw new Error(
        'Could not connect to the database. Check that it is running and that DATABASE_URL is correct.',
        { cause: error },
      );
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
