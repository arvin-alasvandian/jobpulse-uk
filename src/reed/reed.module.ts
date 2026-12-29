import { Module } from '@nestjs/common';
import { ReedClient } from './reed.client.js';

@Module({
  providers: [ReedClient],
  exports: [ReedClient],
})
export class ReedModule {}
