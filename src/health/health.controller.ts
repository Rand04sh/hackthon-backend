import { Controller, Get, Logger, Optional, Res } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import mongoose, { type Connection } from 'mongoose';

export type MongoStatus = 'up' | 'down';

export function toMongoStatus(readyState: number): MongoStatus {
  // mongoose readyState: 0 = disconnected, 1 = connected,
  // 2 = connecting, 3 = disconnecting
  return readyState === 1 ? 'up' : 'down';
}

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    @Optional()
    @InjectConnection()
    private readonly connection?: Connection,
  ) {}

  @Get()
  check(@Res() response: Response) {
    const readyState =
      this.connection?.readyState ?? mongoose.connection.readyState;
    const mongodb = toMongoStatus(readyState);
    const healthy = mongodb === 'up';

    if (!healthy) {
      this.logger.warn(`Health check degraded: mongodb is ${mongodb}`);
    }

    return response.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      services: { mongodb },
    });
  }
}
