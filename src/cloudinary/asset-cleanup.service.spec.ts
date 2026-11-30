import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import { CronExpression } from '@nestjs/schedule';
import { CloudinaryService } from './cloudinary.service.js';
import { AssetCleanupService } from './asset-cleanup.service.js';
import { AssetCleanup } from './schemas/asset-cleanup.schema.js';

const assets = [
  { publicId: 'prop/img1', resourceType: 'image' },
  { publicId: 'verif/doc1', resourceType: 'raw' },
];

describe('AssetCleanupService', () => {
  let service: AssetCleanupService;

  const assetCleanupModel = {
    updateOne: vi.fn(),
    find: vi.fn(),
  };

  const cloudinaryService = {
    deleteImage: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    assetCleanupModel.updateOne.mockResolvedValue({});
    cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AssetCleanupService,
        {
          provide: getModelToken(AssetCleanup.name),
          useValue: assetCleanupModel,
        },
        {
          provide: CloudinaryService,
          useValue: cloudinaryService,
        },
      ],
    }).compile();

    service = module.get<AssetCleanupService>(AssetCleanupService);
  });

  describe('recordPendingAssets', () => {
    it('upserts a pending record for every asset before deletion', async () => {
      await service.recordPendingAssets(assets);

      expect(assetCleanupModel.updateOne).toHaveBeenCalledTimes(2);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        {
          $set: { status: 'pending' },
          $setOnInsert: {
            publicId: 'prop/img1',
            resourceType: 'image',
            attempts: 0,
          },
        },
        { upsert: true },
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'verif/doc1', resourceType: 'raw' },
        expect.objectContaining({
          $setOnInsert: expect.objectContaining({
            resourceType: 'raw',
            attempts: 0,
          }),
        }),
        { upsert: true },
      );
    });

    it('re-marks a completed record as pending when the asset is recorded again', async () => {
      await service.recordPendingAssets([assets[0]]);

      // $set (not just $setOnInsert) guarantees a previously 'completed'
      // record returns to 'pending' so the cron retries the deletion.
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        expect.objectContaining({
          $set: { status: 'pending' },
        }),
        { upsert: true },
      );
    });
  });

  describe('deleteAssetsNow', () => {
    it('marks records completed on successful deletion', async () => {
      const failed = await service.deleteAssetsNow(assets);

      expect(failed).toEqual([]);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'prop/img1',
        'image',
      );
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'verif/doc1',
        'raw',
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        { $set: { status: 'completed' } },
      );
    });

    it('keeps failed records pending with attempts and lastError', async () => {
      cloudinaryService.deleteImage
        .mockRejectedValueOnce(new Error('cloudinary down'))
        .mockResolvedValueOnce({ deleted: true });

      const failed = await service.deleteAssetsNow(assets);

      expect(failed).toEqual(['prop/img1']);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        expect.objectContaining({
          $inc: { attempts: 1 },
          $set: expect.objectContaining({
            lastError: 'cloudinary down',
            lastAttemptAt: expect.any(Date),
          }),
        }),
      );
      // successful asset still marked completed
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'verif/doc1', resourceType: 'raw' },
        { $set: { status: 'completed' } },
      );
    });
  });

  describe('retryPendingAssets', () => {
    const pendingChain = (records: unknown[]) => ({
      sort: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          lean: vi.fn().mockResolvedValue(records),
        }),
      }),
    });

    it('only retries records still pending, never completed ones', async () => {
      assetCleanupModel.find.mockReturnValue(pendingChain([]));

      await service.retryPendingAssets();

      expect(assetCleanupModel.find).toHaveBeenCalledWith({
        status: 'pending',
      });
    });

    it('retries pending assets and marks successes completed', async () => {
      assetCleanupModel.find.mockReturnValue(
        pendingChain([
          { publicId: 'prop/img1', resourceType: 'image' },
          { publicId: 'verif/doc1', resourceType: 'raw' },
        ]),
      );
      cloudinaryService.deleteImage
        .mockResolvedValueOnce({ deleted: true })
        .mockRejectedValueOnce(new Error('still down'));

      const result = await service.retryPendingAssets();

      expect(result).toEqual({ attempted: 2, completed: 1 });
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        { $set: { status: 'completed' } },
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'verif/doc1', resourceType: 'raw' },
        expect.objectContaining({
          $inc: { attempts: 1 },
          $set: expect.objectContaining({ lastError: 'still down' }),
        }),
      );
    });

    it('leaves pending records untouched when Cloudinary keeps failing', async () => {
      assetCleanupModel.find.mockReturnValue(
        pendingChain([{ publicId: 'prop/img1', resourceType: 'image' }]),
      );
      cloudinaryService.deleteImage.mockRejectedValue(new Error('down'));

      const result = await service.retryPendingAssets();

      expect(result).toEqual({ attempted: 1, completed: 0 });
      expect(assetCleanupModel.updateOne).not.toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        { $set: { status: 'completed' } },
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'prop/img1', resourceType: 'image' },
        expect.objectContaining({ $inc: { attempts: 1 } }),
      );
    });

    it('is scheduled to run every 30 minutes via @Cron', () => {
      // oxlint-disable-next-line typescript/unbound-method
      const handler = AssetCleanupService.prototype.retryPendingAssets;
      const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler);

      expect(options).toBeDefined();
      expect(options.cronTime).toBe(CronExpression.EVERY_30_MINUTES);
    });
  });
});
