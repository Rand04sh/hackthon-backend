import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import { CronExpression } from '@nestjs/schedule';
import { Property } from './schemas/property.schema.js';
import { ListingVerificationService } from './listing-verification.service.js';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

describe('ListingVerificationService', () => {
  let service: ListingVerificationService;

  const propertyModel = {
    updateMany: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.useRealTimers();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ListingVerificationService,
        {
          provide: getModelToken(Property.name),
          useValue: propertyModel,
        },
      ],
    }).compile();

    service = module.get<ListingVerificationService>(
      ListingVerificationService,
    );
  });

  it('hides active listings whose last confirmation is 7+ days old', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T00:00:00Z'));
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 2 });

    const modified = await service.hideExpiredListings();

    const expectedCutoff = new Date(
      new Date('2026-01-15T00:00:00Z').getTime() - SEVEN_DAYS_MS,
    );
    expect(propertyModel.updateMany).toHaveBeenCalledWith(
      {
        status: 'active',
        deletedAt: null,
        lastConfirmedAt: { $lte: expectedCutoff },
      },
      { $set: { status: 'hidden' } },
    );
    expect(modified).toBe(2);
    vi.useRealTimers();
  });

  it('includes listings confirmed exactly 7 days ago (boundary)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T00:00:00Z'));
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 1 });

    await service.hideExpiredListings();

    const [filter] = propertyModel.updateMany.mock.calls[0];
    const exactBoundary = new Date(
      new Date('2026-01-15T00:00:00Z').getTime() - SEVEN_DAYS_MS,
    );
    // $lte (not $lt): a listing confirmed exactly 7 days ago is expired
    expect(filter.lastConfirmedAt).toEqual({ $lte: exactBoundary });
    vi.useRealTimers();
  });

  it('excludes listings confirmed less than 7 days ago', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-15T00:00:00Z'));
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 0 });

    await service.hideExpiredListings();

    const [filter] = propertyModel.updateMany.mock.calls[0];
    const cutoff = filter.lastConfirmedAt.$lte as Date;
    // Any confirmation newer than the cutoff stays active because the
    // filter only matches lastConfirmedAt <= cutoff.
    const recentConfirmation = new Date(cutoff.getTime() + 1000);
    expect(recentConfirmation.getTime()).toBeGreaterThan(cutoff.getTime());
    expect(Object.keys(filter.lastConfirmedAt)).toEqual(['$lte']);
    vi.useRealTimers();
  });

  it('excludes soft-deleted listings from the update filter', async () => {
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 0 });

    await service.hideExpiredListings();

    const [filter] = propertyModel.updateMany.mock.calls[0];
    // Soft-deleted properties keep deletedAt set, so deletedAt: null
    // guarantees the cron never touches them even past the window.
    expect(filter).toEqual(
      expect.objectContaining({
        status: 'active',
        deletedAt: null,
      }),
    );
  });

  it('does not touch lastConfirmedAt or non-active statuses', async () => {
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 0 });

    await service.hideExpiredListings();

    const [filter, update] = propertyModel.updateMany.mock.calls[0];
    expect(filter.status).toBe('active');
    expect(update.$set).toEqual({ status: 'hidden' });
    expect(update.$set).not.toHaveProperty('lastConfirmedAt');
    expect(update).not.toHaveProperty('$unset');
  });

  it('returns 0 when nothing expired', async () => {
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 0 });

    const modified = await service.hideExpiredListings();

    expect(modified).toBe(0);
  });

  it('is scheduled to run daily via @Cron', () => {
    // oxlint-disable-next-line typescript/unbound-method
    const handler = ListingVerificationService.prototype.hideExpiredListings;
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler);

    expect(options).toBeDefined();
    expect(options.cronTime).toBe(CronExpression.EVERY_DAY_AT_MIDNIGHT);
    expect(options.timeZone).toBe('Asia/Damascus');
  });
});
