import { Controller, Get, Logger, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import mongoose from 'mongoose';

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

  @Get()
  check(@Res() response: Response) {
    const mongodb = toMongoStatus(mongoose.connection.readyState);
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
