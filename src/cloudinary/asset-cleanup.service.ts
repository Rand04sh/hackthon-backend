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
// Total deletion attempts per asset (first try + cron retries). Once
// attempts reaches this, the record moves to 'dead-letter' and the cron
// stops retrying it — the row is kept for manual inspection/reactivation.
export const MAX_ASSET_CLEANUP_ATTEMPTS = 5;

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
      // Atomic guard: the filter excludes dead-lettered records, so a
      // single updateOne can never resurrect one — there is no
      // check-then-write window. For a dead-lettered record the filter
      // matches nothing and the upsert collides with the existing
      // {publicId, resourceType} unique index → E11000, which we treat
      // as "already dead-lettered" and skip. Any other error is a real
      // DB failure and propagates.
      try {
        await this.assetCleanupModel.updateOne(
          {
            publicId: asset.publicId,
            resourceType: asset.resourceType,
            status: { $ne: 'dead-letter' },
          },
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
      } catch (error) {
        if ((error as { code?: number }).code === 11000) {
          continue;
        }
        throw error;
      }
    }
  }

  async deleteAssetsNow(assets: CleanupAsset[]): Promise<string[]> {
    const failed: string[] = [];
    // Dead-lettered assets must never reach Cloudinary again, and stuck
    // pending records at the attempt cap are swept instead of retried.
    // recordPendingAssets alone cannot enforce this because callers pass
    // the raw asset list here regardless of record state.
    const skipped = await this.findUnrecoverableAssets(assets);
    for (const asset of assets) {
      if (skipped.has(`${asset.publicId}${asset.resourceType}`)) {
        continue;
      }
      const error = await this.tryDelete(asset);
      if (error) {
        failed.push(asset.publicId);
      }
    }
    return failed;
  }

  private async findUnrecoverableAssets(
    assets: CleanupAsset[],
  ): Promise<Set<string>> {
    if (assets.length === 0) {
      return new Set();
    }
    const records = await this.assetCleanupModel
      .find({
        $or: assets.map((a) => ({
          publicId: a.publicId,
          resourceType: a.resourceType,
        })),
      })
      .select({ publicId: 1, resourceType: 1, status: 1, attempts: 1 })
      .lean();

    const skipped = new Set<string>();
    for (const record of records) {
      const key = `${record.publicId}${record.resourceType}`;
      if (record.status === 'dead-letter') {
        skipped.add(key);
      } else if (
        record.status === 'pending' &&
        (record.attempts ?? 0) >= MAX_ASSET_CLEANUP_ATTEMPTS
      ) {
        skipped.add(key);
        await this.markDeadLetter(record.publicId, record.resourceType);
      }
    }
    return skipped;
  }

  @Cron(CronExpression.EVERY_30_MINUTES)
  async retryPendingAssets() {
    const pending = await this.assetCleanupModel
      .find({ status: 'pending' })
      .sort({ createdAt: 1 })
      .limit(RETRY_BATCH_SIZE)
      .lean();

    let completed = 0;
    let attempted = 0;
    for (const record of pending) {
      // A pending record that already exhausted its attempts must never
      // reach Cloudinary again — sweep it to dead-letter instead. The
      // conditional update also guards against a concurrent manual
      // reactivation (attempts reset to 0 → no match).
      if ((record.attempts ?? 0) >= MAX_ASSET_CLEANUP_ATTEMPTS) {
        await this.markDeadLetter(record.publicId, record.resourceType);
        continue;
      }
      attempted += 1;
      const error = await this.tryDelete(record);
      if (!error) {
        completed += 1;
      }
    }
    if (completed > 0) {
      this.logger.log(
        `Asset cleanup retry completed ${completed}/${attempted} asset(s)`,
      );
    }
    return { attempted, completed };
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

  /**
   * Manually reactivates a dead-lettered asset for another round of
   * attempts. Internal only — no public endpoint. Idempotent: returns
   * false when the record is not currently dead-lettered, and never
   * creates duplicates (plain conditional update, no upsert).
   */
  async reactivateDeadLetter(
    publicId: string,
    resourceType: string,
  ): Promise<boolean> {
    const result = await this.assetCleanupModel.updateOne(
      { publicId, resourceType, status: 'dead-letter' },
      {
        $set: { status: 'pending', attempts: 0 },
        // deadLetterAt is cleared; lastError/lastAttemptAt stay as history
        // until the next attempt overwrites them.
        $unset: { deadLetterAt: 1 },
      },
    );
    return result.matchedCount > 0;
  }

  private async recordFailure(
    publicId: string,
    resourceType: string,
    message: string,
  ) {
    await this.assetCleanupModel.updateOne(
      // Never touch a dead-lettered record — it stays frozen until
      // reactivateDeadLetter() resets it.
      { publicId, resourceType, status: { $ne: 'dead-letter' } },
      {
        $inc: { attempts: 1 },
        $set: {
          status: 'pending',
          lastAttemptAt: new Date(),
          lastError: message,
        },
      },
    );
    // Conditional second write: only a still-pending record that reached
    // the attempt cap transitions — completed/dead-letter records and
    // records below the cap are untouched.
    await this.markDeadLetter(publicId, resourceType);
  }

  private async markDeadLetter(publicId: string, resourceType: string) {
    await this.assetCleanupModel.updateOne(
      {
        publicId,
        resourceType,
        status: 'pending',
        attempts: { $gte: MAX_ASSET_CLEANUP_ATTEMPTS },
      },
      { $set: { status: 'dead-letter', deadLetterAt: new Date() } },
    );
  }
}
