import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Property } from './schemas/property.schema.js';

const CONFIRMATION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class ListingVerificationService {
  private readonly logger = new Logger(ListingVerificationService.name);

  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, { timeZone: 'Asia/Damascus' })
  async hideExpiredListings() {
    const cutoff = new Date(Date.now() - CONFIRMATION_WINDOW_MS);
    const result = await this.propertyModel.updateMany(
      {
        status: 'active',
        deletedAt: null,
        lastConfirmedAt: { $lte: cutoff },
      },
      { $set: { status: 'hidden' } },
    );
    if (result.modifiedCount > 0) {
      this.logger.log(
        `Hid ${result.modifiedCount} expired property listing(s)`,
      );
    }
    return result.modifiedCount;
  }
}
