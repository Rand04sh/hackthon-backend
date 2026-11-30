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

// Universal query chain supporting sort/limit/select/lean — the service
// uses different chains for the cron query and the deleteAssetsNow lookup.
const makeQueryChain = (records: unknown[]) => {
  const chain: Record<string, ReturnType<typeof vi.fn>> = {};
  chain.sort = vi.fn().mockReturnValue(chain);
  chain.limit = vi.fn().mockReturnValue(chain);
  chain.select = vi.fn().mockReturnValue(chain);
  chain.lean = vi.fn().mockResolvedValue(records);
  return chain;
};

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
    // Default: no cleanup records → deleteAssetsNow skips nothing.
    assetCleanupModel.find.mockReturnValue(makeQueryChain([]));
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
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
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
        {
          publicId: 'verif/doc1',
          resourceType: 'raw',
          status: { $ne: 'dead-letter' },
        },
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
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
        expect.objectContaining({
          $set: { status: 'pending' },
        }),
        { upsert: true },
      );
    });

    it('treats E11000 from a dead-lettered record as a skip, not an error', async () => {
      // The guarded filter cannot match a dead-lettered doc, so the
      // upsert attempts an insert that collides with the unique
      // {publicId, resourceType} index → duplicate key.
      assetCleanupModel.updateOne.mockRejectedValue(
        Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
      );

      await expect(
        service.recordPendingAssets([assets[0]]),
      ).resolves.toBeUndefined();

      expect(assetCleanupModel.updateOne).toHaveBeenCalledTimes(1);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        expect.objectContaining({
          status: { $ne: 'dead-letter' },
        }),
        expect.anything(),
        { upsert: true },
      );
    });

    it('propagates non-duplicate-key database errors', async () => {
      const dbError = Object.assign(new Error('connection reset'), {
        code: 91,
      });
      assetCleanupModel.updateOne.mockRejectedValue(dbError);

      await expect(service.recordPendingAssets([assets[0]])).rejects.toThrow(
        'connection reset',
      );
    });

    it('continues recording the rest of the batch after an E11000 skip', async () => {
      assetCleanupModel.updateOne
        .mockRejectedValueOnce(
          Object.assign(new Error('E11000 duplicate key'), { code: 11000 }),
        )
        .mockResolvedValueOnce({});

      await service.recordPendingAssets(assets);

      expect(assetCleanupModel.updateOne).toHaveBeenCalledTimes(2);
      expect(assetCleanupModel.updateOne).toHaveBeenLastCalledWith(
        expect.objectContaining({ publicId: 'verif/doc1' }),
        expect.anything(),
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
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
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
    const pendingChain = (records: unknown[]) => makeQueryChain(records);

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
        {
          publicId: 'verif/doc1',
          resourceType: 'raw',
          status: { $ne: 'dead-letter' },
        },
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
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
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

    it('never picks dead-letter records — the query only matches pending', async () => {
      assetCleanupModel.find.mockReturnValue(pendingChain([]));

      await service.retryPendingAssets();

      const filter = assetCleanupModel.find.mock.calls[0][0];
      expect(filter).toEqual({ status: 'pending' });
      expect(JSON.stringify(filter)).not.toContain('dead-letter');
    });

    it('sweeps a pending record at the attempt cap to dead-letter without calling Cloudinary', async () => {
      assetCleanupModel.find.mockReturnValue(
        pendingChain([
          { publicId: 'prop/img1', resourceType: 'image', attempts: 5 },
        ]),
      );

      const result = await service.retryPendingAssets();

      expect(result).toEqual({ attempted: 0, completed: 0 });
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalled();
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: 'pending',
          attempts: { $gte: 5 },
        },
        {
          $set: {
            status: 'dead-letter',
            deadLetterAt: expect.any(Date),
          },
        },
      );
    });

    it('still retries pending records below the attempt cap', async () => {
      assetCleanupModel.find.mockReturnValue(
        pendingChain([
          { publicId: 'prop/img1', resourceType: 'image', attempts: 2 },
          { publicId: 'verif/doc1', resourceType: 'raw', attempts: 4 },
        ]),
      );
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      const result = await service.retryPendingAssets();

      expect(result).toEqual({ attempted: 2, completed: 2 });
      expect(cloudinaryService.deleteImage).toHaveBeenCalledTimes(2);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'verif/doc1',
        'raw',
      );
    });

    it('sweeps only the exhausted record and retries the rest', async () => {
      assetCleanupModel.find.mockReturnValue(
        pendingChain([
          { publicId: 'prop/img1', resourceType: 'image', attempts: 5 },
          { publicId: 'verif/doc1', resourceType: 'raw', attempts: 1 },
        ]),
      );
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      const result = await service.retryPendingAssets();

      expect(result).toEqual({ attempted: 1, completed: 1 });
      expect(cloudinaryService.deleteImage).toHaveBeenCalledTimes(1);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'verif/doc1',
        'raw',
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: 'pending',
          attempts: { $gte: 5 },
        },
        expect.objectContaining({
          $set: expect.objectContaining({ status: 'dead-letter' }),
        }),
      );
    });
  });

  describe('dead-letter after max attempts', () => {
    it('records the first failure as pending with attempts = 1', async () => {
      cloudinaryService.deleteImage.mockRejectedValue(new Error('down'));

      await service.deleteAssetsNow([assets[0]]);

      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
        expect.objectContaining({
          $inc: { attempts: 1 },
          $set: expect.objectContaining({ status: 'pending' }),
        }),
      );
    });

    it('transitions to dead-letter only via the conditional cap update', async () => {
      cloudinaryService.deleteImage.mockRejectedValue(new Error('down'));

      await service.deleteAssetsNow([assets[0]]);

      // Second write is guarded: pending + attempts >= 5 → dead-letter.
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: 'pending',
          attempts: { $gte: 5 },
        },
        {
          $set: {
            status: 'dead-letter',
            deadLetterAt: expect.any(Date),
          },
        },
      );
    });

    it('keeps processing other assets when one fails', async () => {
      cloudinaryService.deleteImage
        .mockRejectedValueOnce(new Error('down'))
        .mockResolvedValueOnce({ deleted: true });

      const failed = await service.deleteAssetsNow(assets);

      expect(failed).toEqual(['prop/img1']);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledTimes(2);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        { publicId: 'verif/doc1', resourceType: 'raw' },
        { $set: { status: 'completed' } },
      );
    });

    it('preserves the resourceType of authenticated documents', async () => {
      cloudinaryService.deleteImage.mockRejectedValue(new Error('down'));

      await service.deleteAssetsNow([assets[1]]);

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'verif/doc1',
        'raw',
      );
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'verif/doc1',
          resourceType: 'raw',
          status: { $ne: 'dead-letter' },
        },
        expect.objectContaining({ $inc: { attempts: 1 } }),
      );
    });
  });

  describe('unrecoverable assets in deleteAssetsNow', () => {
    it('never calls Cloudinary for a dead-lettered asset', async () => {
      assetCleanupModel.find.mockReturnValue(
        makeQueryChain([
          {
            publicId: 'prop/img1',
            resourceType: 'image',
            status: 'dead-letter',
            attempts: 5,
          },
        ]),
      );

      const failed = await service.deleteAssetsNow(assets);

      // Only the non-dead-letter asset reaches Cloudinary.
      expect(cloudinaryService.deleteImage).toHaveBeenCalledTimes(1);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'verif/doc1',
        'raw',
      );
      expect(failed).toEqual([]);
    });

    it('sweeps a stuck pending record at the cap instead of retrying it', async () => {
      assetCleanupModel.find.mockReturnValue(
        makeQueryChain([
          {
            publicId: 'prop/img1',
            resourceType: 'image',
            status: 'pending',
            attempts: 5,
          },
        ]),
      );

      const failed = await service.deleteAssetsNow([assets[0]]);

      expect(cloudinaryService.deleteImage).not.toHaveBeenCalled();
      expect(failed).toEqual([]);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: 'pending',
          attempts: { $gte: 5 },
        },
        {
          $set: {
            status: 'dead-letter',
            deadLetterAt: expect.any(Date),
          },
        },
      );
    });
  });

  describe('reactivateDeadLetter', () => {
    it('resets a dead-letter record to pending with attempts = 0', async () => {
      assetCleanupModel.updateOne.mockResolvedValueOnce({ matchedCount: 1 });

      const result = await service.reactivateDeadLetter(
        'prop/img1',
        'image',
      );

      expect(result).toBe(true);
      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: 'dead-letter',
        },
        {
          $set: { status: 'pending', attempts: 0 },
          $unset: { deadLetterAt: 1 },
        },
      );
    });

    it('is idempotent — returns false and writes nothing new when not dead-lettered', async () => {
      assetCleanupModel.updateOne.mockResolvedValueOnce({ matchedCount: 0 });

      const result = await service.reactivateDeadLetter(
        'prop/img1',
        'image',
      );

      expect(result).toBe(false);
      // Plain conditional update — no upsert, so no duplicate records.
      const [, , options] = assetCleanupModel.updateOne.mock.calls[0];
      expect(options?.upsert).toBeUndefined();
    });

    it('after reactivation the asset can be recorded and retried as a fresh cycle', async () => {
      // reactivateDeadLetter reset the record to pending/attempts=0, so
      // the guarded upsert matches it normally — a brand-new retry cycle.
      await service.recordPendingAssets([assets[0]]);

      expect(assetCleanupModel.updateOne).toHaveBeenCalledWith(
        {
          publicId: 'prop/img1',
          resourceType: 'image',
          status: { $ne: 'dead-letter' },
        },
        expect.objectContaining({ $set: { status: 'pending' } }),
        { upsert: true },
      );
    });
  });
});
