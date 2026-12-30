import { Module } from '@nestjs/common';
import { ReedModule } from '../reed/reed.module.js';
import { IngestionService } from './ingestion.service.js';

@Module({
  imports: [ReedModule],
  providers: [IngestionService],
  exports: [IngestionService],
})
export class IngestionModule {}
