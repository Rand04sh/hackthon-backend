import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

@Injectable()
export class IndexesInitializer implements OnApplicationBootstrap {
  private readonly logger = new Logger(IndexesInitializer.name);

  constructor(
    @Inject(getConnectionToken())
    private readonly connection: Connection,
  ) {}

  async onApplicationBootstrap() {
    const models = Object.values(this.connection.models);
    for (const model of models) {
      await model.createIndexes();
    }
    this.logger.log(`Ensured indexes for ${models.length} mongoose models`);
  }
}
