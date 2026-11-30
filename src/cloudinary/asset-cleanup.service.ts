import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { CloudinaryService } from './cloudinary.service.js';
import { AssetCleanup } from './schemas/asset-cleanup.schema.js';

export interface CleanupAsset {
  publicId: string;
  resourceType: string;
}

const RETRY_BATCH_SIZE = 100;

@Injectable()
export class AssetCleanupService {
  private readonly logger = new Logger(AssetCleanupService.name);

  constructor(
    @InjectModel(AssetCleanup.name)
    private assetCleanupModel: Model<AssetCleanup>,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  async recordPendingAssets(assets: CleanupAsset[]) {
    for (const asset of assets) {
      await this.assetCleanupModel.updateOne(
        { publicId: asset.publicId, resourceType: asset.resourceType },
        {
          $set: { status: 'pending' },
          $setOnInsert: {
            publicId: asset.publicId,
            resourceType: asset.resourceType,
            attempts: 0,
          },
        },
        { upsert: true },
      );
    }
  }

  async deleteAssetsNow(assets: CleanupAsset[]): Promise<string[]> {
    const failed: string[] = [];
    for (const asset of assets) {
      const error = await this.tryDelete(asset);
      if (error) {
        failed.push(asset.publicId);
      }
    }
    return failed;
  }

  @Cron(CronExpression.EVERY_30_MINUTES)
  async retryPendingAssets() {
    const pending = await this.assetCleanupModel
      .find({ status: 'pending' })
      .sort({ createdAt: 1 })
      .limit(RETRY_BATCH_SIZE)
      .lean();

    let completed = 0;
    for (const record of pending) {
      const error = await this.tryDelete(record);
      if (!error) {
        completed += 1;
      }
    }
    if (completed > 0) {
      this.logger.log(
        `Asset cleanup retry completed ${completed}/${pending.length} asset(s)`,
      );
    }
    return { attempted: pending.length, completed };
  }

  private async tryDelete(asset: CleanupAsset): Promise<string | null> {
    try {
      await this.cloudinaryService.deleteImage(
        asset.publicId,
        asset.resourceType,
      );
      await this.markCompleted(asset.publicId, asset.resourceType);
      return null;
    } catch (error) {
      const message = (error as Error).message;
      await this.recordFailure(asset.publicId, asset.resourceType, message);
      this.logger.warn(
        `Cloudinary asset deletion failed for ${asset.publicId} (${asset.resourceType}): ${message}`,
      );
      return message;
    }
  }

  private async markCompleted(publicId: string, resourceType: string) {
    await this.assetCleanupModel.updateOne(
      { publicId, resourceType },
      { $set: { status: 'completed' } },
    );
  }

  private async recordFailure(
    publicId: string,
    resourceType: string,
    message: string,
  ) {
    await this.assetCleanupModel.updateOne(
      { publicId, resourceType },
      {
        $inc: { attempts: 1 },
        $set: {
          status: 'pending',
          lastAttemptAt: new Date(),
          lastError: message,
        },
      },
    );
  }
}
