import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { PropertiesService } from '../properties/properties.service.js';
import { Report } from './schemas/report.schema.js';
import { ReportsService } from './reports.service.js';

const REPORTER_ID = '64b64c5f2f1a2b3c4d5e6f70';
const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
<<<<<<< HEAD
const ADMIN_ID = '64b64c5f2f1a2b3c4d5e6f72';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f99';
const PROPERTY_ID = '64b64c5f2f1a2b3c4d5e6f73';
const REPORT_ID = '64b64c5f2f1a2b3c4d5e6f74';

const populatedReport = {
  _id: REPORT_ID,
  reporter: { _id: REPORTER_ID, name: 'Awa' },
  property: { _id: PROPERTY_ID, title: 'Studio' },
  reason: 'Suspicious listing',
  status: 'PENDING',
};

const adminUser = { id: ADMIN_ID, role: 'admin' };
const reporterUser = { id: REPORTER_ID, role: 'user' };

function mockReport(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(REPORT_ID),
    reporter: new Types.ObjectId(REPORTER_ID),
    property: new Types.ObjectId(PROPERTY_ID),
    reason: 'Suspicious listing',
    status: 'PENDING',
    dedupeKey: `${REPORTER_ID}:${PROPERTY_ID}`,
    populate: vi.fn().mockResolvedValue(undefined),
    toObject: () => ({ ...populatedReport, ...overrides }),
    ...overrides,
  };
=======
const ADMIN_ID = '64b64c5f2f1a2b3c4d5e6f80';
const PROPERTY_ID = '64b64c5f2f1a2b3c4d5e6f72';
const REPORT_ID = '64b64c5f2f1a2b3c4d5e6f73';

const adminUser = { id: ADMIN_ID, role: 'admin' };
const regularUser = { id: REPORTER_ID, role: 'user' };

// The mock stands in for a Mongoose document: awaiting findById() yields it
// directly, while .populate().lean() chains back to a plain object.
function mockReport(overrides: Record<string, unknown> = {}) {
  const doc: Record<string, unknown> = {
    _id: new Types.ObjectId(REPORT_ID),
    reporter: new Types.ObjectId(REPORTER_ID),
    property: new Types.ObjectId(PROPERTY_ID),
    reason: 'FAKE_LISTING',
    status: 'PENDING',
    toObject: () => ({
      _id: REPORT_ID,
      reporter: REPORTER_ID,
      property: PROPERTY_ID,
      reason: 'FAKE_LISTING',
      status: 'PENDING',
      ...overrides,
    }),
    ...overrides,
  };
  doc.populate = vi.fn().mockReturnValue(doc);
  doc.lean = vi.fn().mockResolvedValue(doc.toObject());
  return doc;
>>>>>>> main
}

const populatedQuery = (result: unknown) => ({
  populate: vi.fn().mockReturnThis(),
  lean: vi.fn().mockResolvedValue(result),
});

describe('ReportsService', () => {
  let service: ReportsService;

  const reportModel = {
    create: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
<<<<<<< HEAD
=======
    updateOne: vi.fn(),
>>>>>>> main
    countDocuments: vi.fn(),
  };

  const propertiesService = {
<<<<<<< HEAD
    findOne: vi.fn(),
    hideAsAdmin: vi.fn(),
=======
    findExisting: vi.fn(),
    hideAsAdmin: vi.fn(),
    remove: vi.fn(),
    syncReportClaim: vi.fn(),
    clearReportClaim: vi.fn(),
  };

  const propertyDoc = {
    _id: PROPERTY_ID,
    owner: new Types.ObjectId(OWNER_ID),
    status: 'active',
>>>>>>> main
  };

  beforeEach(async () => {
    vi.clearAllMocks();
<<<<<<< HEAD
=======
    propertiesService.findExisting.mockResolvedValue(propertyDoc);
    propertiesService.syncReportClaim.mockResolvedValue(true);
    propertiesService.clearReportClaim.mockResolvedValue(undefined);
    reportModel.findOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
    reportModel.create.mockImplementation(async (data) => ({
      _id: new Types.ObjectId(REPORT_ID),
      ...data,
    }));
    reportModel.findById.mockReturnValue(
      populatedQuery({ _id: REPORT_ID, status: 'PENDING' }),
    );
    reportModel.findOneAndUpdate.mockResolvedValue({
      _id: REPORT_ID,
      property: new Types.ObjectId(PROPERTY_ID),
      processingToken: new Types.ObjectId(),
    });
    reportModel.updateOne.mockResolvedValue({ modifiedCount: 1 });
    reportModel.find.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });
    reportModel.countDocuments.mockResolvedValue(0);
>>>>>>> main

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: getModelToken(Report.name), useValue: reportModel },
        { provide: PropertiesService, useValue: propertiesService },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  describe('create', () => {
<<<<<<< HEAD
    const dto = { propertyId: PROPERTY_ID, reason: 'Suspicious listing' };

    beforeEach(() => {
      propertiesService.findOne.mockResolvedValue({
        owner: new Types.ObjectId(OWNER_ID),
      });
      reportModel.findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      });
      reportModel.create.mockResolvedValue({ _id: REPORT_ID });
      reportModel.findById.mockReturnValue(populatedQuery(populatedReport));
    });

    it('creates a report derived from the JWT reporter', async () => {
      const result = await service.create(dto, REPORTER_ID);

      expect(propertiesService.findOne).toHaveBeenCalledWith(PROPERTY_ID);
=======
    const dto = { propertyId: PROPERTY_ID, reason: 'FAKE_LISTING' as const };

    it('creates a report for an existing property owned by someone else', async () => {
      const result = await service.create(dto, REPORTER_ID);
>>>>>>> main
      expect(reportModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reporter: expect.any(Types.ObjectId),
          property: expect.any(Types.ObjectId),
<<<<<<< HEAD
          reason: 'Suspicious listing',
          dedupeKey: `${REPORTER_ID}:${PROPERTY_ID}`,
        }),
      );
      const payload = reportModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(String(payload.reporter)).toBe(REPORTER_ID);
      expect(result).toEqual(populatedReport);
    });

    it('rejects reporting your own property', async () => {
      propertiesService.findOne.mockResolvedValue({
        owner: new Types.ObjectId(REPORTER_ID),
      });

=======
          reason: 'FAKE_LISTING',
        }),
      );
      expect(result).toBeDefined();
    });

    it('rejects reporting your own property', async () => {
      propertiesService.findExisting.mockResolvedValue({
        ...propertyDoc,
        owner: new Types.ObjectId(REPORTER_ID),
      });
>>>>>>> main
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

<<<<<<< HEAD
    it('propagates rejection when the property does not exist', async () => {
      propertiesService.findOne.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        NotFoundException,
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

    it('rejects a second pending report for the same property', async () => {
      reportModel.findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue(populatedReport),
      });

      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        'You already have a pending report for this property',
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key race to ConflictException', async () => {
      reportModel.create.mockRejectedValue({ code: 11000 });

      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ConflictException,
      );
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        'You already have a pending report for this property',
      );
    });

    it('rethrows non-duplicate create errors', async () => {
      reportModel.create.mockRejectedValue(new Error('db down'));
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        'db down',
      );
=======
    it('rejects reporting a missing property', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects reporting a soft-deleted property', async () => {
      propertiesService.findExisting.mockResolvedValue({
        ...propertyDoc,
        deletedAt: new Date(),
      });
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects a duplicate pending report from the same reporter', async () => {
      reportModel.findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: REPORT_ID }),
      });
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ConflictException,
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key error to ConflictException', async () => {
      reportModel.create.mockRejectedValue({ code: 11000 });
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ConflictException,
      );
>>>>>>> main
    });

    it('rejects invalid IDs', async () => {
      await expect(
<<<<<<< HEAD
        service.create({ ...dto, propertyId: 'bad' }, REPORTER_ID),
      ).rejects.toThrow(BadRequestException);
      await expect(service.create(dto, 'bad')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('findMy', () => {
    it('returns only the current reporter reports', async () => {
      const chain = {
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedReport]),
      };
      reportModel.find.mockReturnValue(chain);
      reportModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMy(REPORTER_ID, {
        page: 1,
        limit: 10,
        sortOrder: 'desc',
      });

      expect(reportModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ reporter: REPORTER_ID }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });
  });

  describe('findAll', () => {
    it('returns paginated reports for admins', async () => {
      const chain = {
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedReport]),
      };
      reportModel.find.mockReturnValue(chain);
      reportModel.countDocuments.mockResolvedValue(3);

      const result = await service.findAll({
        page: 1,
        limit: 10,
        sortOrder: 'desc',
      });

      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(3);
    });

    it('applies a status filter', async () => {
      const chain = {
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      };
      reportModel.find.mockReturnValue(chain);
      reportModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        filters: { status: 'PENDING' },
      } as never);

      expect(reportModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'PENDING' }),
      );
    });
  });

  describe('findOne', () => {
    it('lets the reporter read their report', async () => {
      reportModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReport,
      });

      await expect(
        service.findOne(REPORT_ID, reporterUser),
      ).resolves.toEqual(populatedReport);
    });

    it('lets an admin read any report', async () => {
      reportModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReport,
      });

      await expect(service.findOne(REPORT_ID, adminUser)).resolves.toEqual(
        populatedReport,
      );
    });

    it('forbids unrelated users', async () => {
      reportModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReport,
      });

      await expect(
        service.findOne(REPORT_ID, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws NotFoundException for missing reports', async () => {
      reportModel.findById.mockResolvedValue(null);
      await expect(service.findOne(REPORT_ID, adminUser)).rejects.toThrow(
        NotFoundException,
=======
        service.create({ propertyId: 'bad', reason: 'OTHER' }, REPORTER_ID),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findAll / findOne', () => {
    it('forbids non-admins from listing reports', async () => {
      await expect(
        service.findAll({} as never, regularUser),
      ).rejects.toThrow(ForbiddenException);
      expect(reportModel.find).not.toHaveBeenCalled();
    });

    it('allows admins to list reports', async () => {
      const result = await service.findAll({} as never, adminUser);
      expect(result).toHaveProperty('data');
      expect(result).toHaveProperty('meta');
    });

    it('forbids non-admins from viewing a report', async () => {
      await expect(service.findOne(REPORT_ID, regularUser)).rejects.toThrow(
        ForbiddenException,
>>>>>>> main
      );
    });
  });

<<<<<<< HEAD
  describe('resolve', () => {
    it('hides the property and marks the report RESOLVED', async () => {
      const report = mockReport();
      reportModel.findById
        .mockReset()
        .mockResolvedValueOnce(report)
        .mockReturnValue(populatedQuery(populatedReport));
      reportModel.findOneAndUpdate.mockResolvedValue({ _id: REPORT_ID });
      propertiesService.hideAsAdmin.mockResolvedValue({ _id: PROPERTY_ID });

      await service.resolve(REPORT_ID, adminUser);

      expect(propertiesService.hideAsAdmin).toHaveBeenCalledWith(
        PROPERTY_ID,
        adminUser,
      );
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: REPORT_ID, status: 'PENDING' },
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'RESOLVED',
            resolvedBy: expect.any(Types.ObjectId),
            resolvedAt: expect.any(Date),
          }),
          $unset: { dedupeKey: 1 },
        }),
        { new: true },
      );
    });

    it('leaves the report PENDING when hiding the property fails', async () => {
      reportModel.findById.mockResolvedValue(mockReport());
      propertiesService.hideAsAdmin.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(service.resolve(REPORT_ID, adminUser)).rejects.toThrow(
        NotFoundException,
      );
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects non-admin callers', async () => {
      await expect(service.resolve(REPORT_ID, reporterUser)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reportModel.findById).not.toHaveBeenCalled();
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
    });

    it('rejects resolving a non-pending report without touching the property', async () => {
      reportModel.findById.mockResolvedValue(
        mockReport({ status: 'RESOLVED' }),
      );

      await expect(service.resolve(REPORT_ID, adminUser)).rejects.toThrow(
        BadRequestException,
      );
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });
  });

  describe('dismiss', () => {
    it('marks the report DISMISSED without touching the property', async () => {
      const report = mockReport();
      reportModel.findById
        .mockReset()
        .mockResolvedValueOnce(report)
        .mockReturnValue(populatedQuery(populatedReport));
      reportModel.findOneAndUpdate.mockResolvedValue({ _id: REPORT_ID });

      await service.dismiss(REPORT_ID, adminUser);

      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: REPORT_ID, status: 'PENDING' },
        expect.objectContaining({
          $set: expect.objectContaining({ status: 'DISMISSED' }),
          $unset: { dedupeKey: 1 },
        }),
        { new: true },
      );
    });

    it('rejects non-admin callers', async () => {
      await expect(service.dismiss(REPORT_ID, reporterUser)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reportModel.findById).not.toHaveBeenCalled();
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('rejects dismissing a non-pending report', async () => {
      reportModel.findById.mockResolvedValue(
        mockReport({ status: 'DISMISSED' }),
      );

      await expect(service.dismiss(REPORT_ID, adminUser)).rejects.toThrow(
        BadRequestException,
      );
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
=======
  describe('accept', () => {
    beforeEach(() => {
      reportModel.findById.mockReturnValue(mockReport());
    });

    const claimCall = () => reportModel.findOneAndUpdate.mock.calls[0];
    const finalizeCall = () =>
      reportModel.findOneAndUpdate.mock.calls[
        reportModel.findOneAndUpdate.mock.calls.length - 1
      ];

    it('atomically claims the report before applying the action', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      await service.accept(REPORT_ID, adminUser, {
        action: 'HIDE',
        note: 'verified fake',
      });

      const [claimFilter, claimUpdate] = claimCall();
      expect(claimFilter).toEqual(
        expect.objectContaining({
          _id: expect.anything(),
          status: 'PENDING',
          $and: [
            {
              $or: [
                { processingUntil: null },
                { processingUntil: { $lt: expect.any(Date) } },
              ],
            },
            {
              $or: [
                { processingAction: { $exists: false } },
                { processingAction: 'HIDE' },
              ],
            },
          ],
        }),
      );
      expect(claimUpdate.$set).toEqual(
        expect.objectContaining({
          processingBy: expect.any(Types.ObjectId),
          processingToken: expect.any(Types.ObjectId),
          processingUntil: expect.any(Date),
          processingAction: 'HIDE',
          processingNote: 'verified fake',
        }),
      );
      // The action runs only after the claim succeeded, fenced by token.
      expect(propertiesService.hideAsAdmin).toHaveBeenCalledWith(
        PROPERTY_ID,
        true,
        expect.objectContaining({
          reportId: REPORT_ID,
          propertyId: PROPERTY_ID,
          token: expect.any(Types.ObjectId),
        }),
      );
    });

    it('hides the property on HIDE action and records the review', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      await service.accept(REPORT_ID, adminUser, {
        action: 'HIDE',
        note: 'verified fake',
      });
      const [finalFilter, finalUpdate] = finalizeCall();
      expect(finalFilter).toEqual(
        expect.objectContaining({
          _id: expect.anything(),
          status: 'PENDING',
          processingToken: expect.any(Types.ObjectId),
        }),
      );
      expect(finalUpdate).toEqual(
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'ACCEPTED',
            action: 'HIDE',
            reviewNote: 'verified fake',
            reviewedBy: expect.any(Types.ObjectId),
            reviewedAt: expect.any(Date),
          }),
          $unset: {
            processingBy: 1,
            processingToken: 1,
            processingUntil: 1,
            processingAction: 1,
            processingNote: 1,
          },
        }),
      );
    });

    it('deletes the property on DELETE action', async () => {
      propertiesService.remove.mockResolvedValue({ deleted: true });
      await service.accept(REPORT_ID, adminUser, { action: 'DELETE' });
      expect(propertiesService.remove).toHaveBeenCalledWith(
        PROPERTY_ID,
        adminUser,
        expect.objectContaining({
          reportId: REPORT_ID,
          propertyId: PROPERTY_ID,
          token: expect.any(Types.ObjectId),
        }),
      );
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
    });

    it('does not touch the property on NONE action', async () => {
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    // Stateful claim mock: the first atomic claim wins, every later claim
    // on the same report loses — regardless of call interleaving.
    const onlyFirstClaimWins = () => {
      let claimed = false;
      reportModel.findOneAndUpdate.mockImplementation(
        (_filter: unknown, update: { $set?: Record<string, unknown> }) => {
          if (update?.$set?.processingBy) {
            if (claimed) {
              return Promise.resolve(null);
            }
            claimed = true;
            return Promise.resolve({
              _id: REPORT_ID,
              property: new Types.ObjectId(PROPERTY_ID),
              processingToken: new Types.ObjectId(),
            });
          }
          return Promise.resolve({ _id: REPORT_ID });
        },
      );
    };

    it('lets only one concurrent accept claim the report', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      propertiesService.remove.mockResolvedValue({ deleted: true });
      onlyFirstClaimWins();
      const secondAdmin = { id: '64b64c5f2f1a2b3c4d5e6f81', role: 'admin' };

      const results = await Promise.allSettled([
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
        service.accept(REPORT_ID, secondAdmin, { action: 'DELETE' }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(
        ConflictException,
      );
      // Exactly one action ran across both requests.
      const actionCalls =
        propertiesService.hideAsAdmin.mock.calls.length +
        propertiesService.remove.mock.calls.length;
      expect(actionCalls).toBe(1);
    });

    it('runs only one action when HIDE and DELETE race', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      propertiesService.remove.mockResolvedValue({ deleted: true });
      onlyFirstClaimWins();
      const secondAdmin = { id: '64b64c5f2f1a2b3c4d5e6f81', role: 'admin' };

      await Promise.allSettled([
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
        service.accept(REPORT_ID, secondAdmin, { action: 'DELETE' }),
      ]);

      const actionCalls =
        propertiesService.hideAsAdmin.mock.calls.length +
        propertiesService.remove.mock.calls.length;
      expect(actionCalls).toBe(1);
    });

    it('releases the claim when the action fails so the report stays processable', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(
        new Error('database unavailable'),
      );
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow('database unavailable');

      // Claim was released atomically, guarded by our fencing token.
      expect(reportModel.updateOne).toHaveBeenCalledWith(
        {
          _id: expect.anything(),
          processingToken: expect.any(Types.ObjectId),
        },
        {
          $unset: {
            processingBy: 1,
            processingToken: 1,
            processingUntil: 1,
          },
        },
      );
      // Only claim + renew-gate ran — the finalize transition never did.
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    it('does not release a newer claim held by the same admin', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(new Error('boom'));
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow('boom');
      const [filter] = reportModel.updateOne.mock.calls[0];
      // The release is fenced by the unique claim token, not processingBy —
      // a stale attempt cannot clear a newer claim even by the same admin.
      expect(filter.processingToken).toBeDefined();
      expect(filter.processingBy).toBeUndefined();
    });

    it('keeps the report processable when DELETE fails for a non-NotFound reason', async () => {
      propertiesService.remove.mockRejectedValue(new Error('write failed'));
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'DELETE' }),
      ).rejects.toThrow('write failed');
      expect(reportModel.updateOne).toHaveBeenCalled();
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    });

    it('still accepts the report when the property is already gone', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await service.accept(REPORT_ID, adminUser, { action: 'HIDE' });
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledTimes(3);
    });

    it('rejects re-reviewing a non-pending report', async () => {
      reportModel.findById.mockReturnValue(
        mockReport({ status: 'ACCEPTED' }),
      );
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'NONE' }),
      ).rejects.toThrow(ConflictException);
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('conflicts when the finalize transition loses a race', async () => {
      const claimedDoc = {
        _id: REPORT_ID,
        property: new Types.ObjectId(PROPERTY_ID),
        processingToken: new Types.ObjectId(),
      };
      reportModel.findOneAndUpdate
        .mockResolvedValueOnce(claimedDoc) // claim
        .mockResolvedValueOnce(claimedDoc) // renew-gate
        .mockResolvedValueOnce(null); // finalize loses
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'NONE' }),
      ).rejects.toThrow(ConflictException);
    });

    it('aborts before touching the property when the claim was lost', async () => {
      const claimedDoc = {
        _id: REPORT_ID,
        property: new Types.ObjectId(PROPERTY_ID),
        processingToken: new Types.ObjectId(),
      };
      reportModel.findOneAndUpdate
        .mockResolvedValueOnce(claimedDoc) // claim succeeds
        .mockResolvedValueOnce(null); // renew-gate: another attempt owns it now

      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow(ConflictException);

      // The stale worker never reached the property.
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('aborts before touching the property when the property claim sync fails', async () => {
      // The report claim is ours, but the property mirror belongs to a
      // newer attempt — syncReportClaim returns false.
      propertiesService.syncReportClaim.mockResolvedValue(false);
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow(ConflictException);
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('mirrors the claim onto the property before applying the action', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      await service.accept(REPORT_ID, adminUser, { action: 'HIDE' });

      expect(propertiesService.syncReportClaim).toHaveBeenCalledWith(
        PROPERTY_ID,
        REPORT_ID,
        expect.any(Types.ObjectId),
        expect.any(Date),
      );
      // Mirror is cleared after a successful review.
      expect(propertiesService.clearReportClaim).toHaveBeenCalledWith(
        PROPERTY_ID,
        REPORT_ID,
        expect.any(Types.ObjectId),
      );
    });

    it('clears the property mirror when the action fails', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(new Error('boom'));
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow('boom');
      expect(propertiesService.clearReportClaim).toHaveBeenCalledWith(
        PROPERTY_ID,
        REPORT_ID,
        expect.any(Types.ObjectId),
      );
    });

    it('does not fence NONE actions on the property', async () => {
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });
      expect(propertiesService.syncReportClaim).not.toHaveBeenCalled();
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('gives each claim attempt a unique fencing token', async () => {
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });

      const tokens = reportModel.findOneAndUpdate.mock.calls
        .map(([, update]) => (update as { $set?: { processingToken?: unknown } }).$set?.processingToken)
        .filter(Boolean);
      expect(tokens.length).toBeGreaterThanOrEqual(2);
      const unique = new Set(tokens.map(String));
      expect(unique.size).toBe(tokens.length);
    });

    it('renews the lease while a long-running action is in flight', async () => {
      vi.useFakeTimers();
      try {
        let resolveAction!: (v: unknown) => void;
        propertiesService.hideAsAdmin.mockReturnValue(
          new Promise((r) => {
            resolveAction = r;
          }),
        );

        const pending = service.accept(REPORT_ID, adminUser, {
          action: 'HIDE',
        });
        // Let claim + renew-gate resolve, then run past one heartbeat.
        await vi.advanceTimersByTimeAsync(0);
        await vi.advanceTimersByTimeAsync(45 * 1000);

        const renewCalls = reportModel.findOneAndUpdate.mock.calls.filter(
          ([, update]) =>
            (update as { $set?: Record<string, unknown> }).$set
              ?.processingUntil !== undefined &&
            (update as { $set?: Record<string, unknown> }).$set
              ?.processingBy === undefined,
        );
        expect(renewCalls.length).toBeGreaterThanOrEqual(2);

        resolveAction({ status: 'hidden' });
        await pending;
      } finally {
        vi.useRealTimers();
      }
    });

    it('allows reclaiming a report whose processing lease expired', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      await service.accept(REPORT_ID, adminUser, { action: 'HIDE' });

      const [claimFilter] = claimCall();
      // The claim filter accepts reports with no lock or an expired lease,
      // so a crashed admin's claim is recoverable without a cron job.
      expect(claimFilter.$and[0].$or).toEqual([
        { processingUntil: null },
        { processingUntil: { $lt: expect.any(Date) } },
      ]);
    });

    // Stateful claim mock honouring the pinned action: once processingAction
    // is set on the report, only a claim requesting that same action wins.
    const pinnedClaim = (pinnedAction?: string) => {
      let pinned = pinnedAction;
      reportModel.findOneAndUpdate.mockImplementation(
        (
          filter: {
            $and?: { $or?: Record<string, unknown>[] }[];
          },
          update: { $set?: Record<string, unknown> },
        ) => {
          if (update?.$set?.processingBy) {
            const actionOr = filter?.$and?.[1]?.$or ?? [];
            const requested = actionOr
              .map((c) => c.processingAction)
              .find((v): v is string => typeof v === 'string');
            if (pinned && requested !== pinned) {
              return Promise.resolve(null);
            }
            pinned = pinned ?? requested;
            return Promise.resolve({
              _id: REPORT_ID,
              property: new Types.ObjectId(PROPERTY_ID),
              processingToken: new Types.ObjectId(),
            });
          }
          return Promise.resolve({ _id: REPORT_ID });
        },
      );
    };

    it('rejects a lease-recovery claim that requests a different action', async () => {
      // A previous attempt pinned DELETE (its side effect may already have
      // run); a new claim asking for HIDE must lose before touching anything.
      pinnedClaim('DELETE');
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow(ConflictException);
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('lets lease recovery complete with the same pinned action', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      pinnedClaim('HIDE');
      await service.accept(REPORT_ID, adminUser, { action: 'HIDE' });
      // Idempotent re-run: hiding an already-hidden property is a no-op.
      expect(propertiesService.hideAsAdmin).toHaveBeenCalledTimes(1);
    });

    it('pins NONE so a recovered claim cannot escalate to HIDE or DELETE', async () => {
      pinnedClaim('NONE');
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'DELETE' }),
      ).rejects.toThrow(ConflictException);
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });
      expect(propertiesService.remove).not.toHaveBeenCalled();
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
    });

    it('keeps the pinned action when a failed attempt releases the lock', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(new Error('boom'));
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow('boom');
      const [, releaseUpdate] = reportModel.updateOne.mock.calls[0];
      // releaseClaim frees the lease but must NOT clear processingAction —
      // the intent survives so the retry cannot switch actions.
      expect(
        (releaseUpdate as { $unset: Record<string, unknown> }).$unset
          .processingAction,
      ).toBeUndefined();
      expect(
        (releaseUpdate as { $unset: Record<string, unknown> }).$unset
          .processingNote,
      ).toBeUndefined();
    });

    it('forbids non-admins from accepting', async () => {
      await expect(
        service.accept(REPORT_ID, regularUser, { action: 'NONE' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('reject', () => {
    it('marks the report rejected with reviewer details and no property change', async () => {
      reportModel.findById.mockReturnValue(mockReport());
      await service.reject(REPORT_ID, adminUser, { note: 'not an issue' });
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: expect.anything(),
          status: 'PENDING',
          // Reject is only allowed before any action intent is pinned.
          processingAction: { $exists: false },
          $or: [
            { processingUntil: null },
            { processingUntil: { $lt: expect.any(Date) } },
          ],
        }),
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'REJECTED',
            reviewNote: 'not an issue',
            reviewedBy: expect.any(Types.ObjectId),
            reviewedAt: expect.any(Date),
          }),
          $unset: {
            processingBy: 1,
            processingToken: 1,
            processingUntil: 1,
            processingAction: 1,
            processingNote: 1,
          },
        }),
        { new: true },
      );
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('cannot reject a report that is being processed', async () => {
      reportModel.findById.mockReturnValue(mockReport());
      // Atomic transition loses because an active claim holds the report.
      reportModel.findOneAndUpdate.mockResolvedValue(null);
      await expect(
        service.reject(REPORT_ID, adminUser, {}),
      ).rejects.toThrow(ConflictException);
    });

    it('cannot reject a report whose action intent is pinned, even with an expired lease', async () => {
      reportModel.findById.mockReturnValue(mockReport());
      // Atomic transition loses: processingAction exists on the document,
      // so the filter matches nothing regardless of lease expiry.
      reportModel.findOneAndUpdate.mockResolvedValue(null);
      await expect(
        service.reject(REPORT_ID, adminUser, {}),
      ).rejects.toThrow(ConflictException);
      const [filter] = reportModel.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual(
        expect.objectContaining({
          processingAction: { $exists: false },
        }),
      );
    });

    it('rejects re-reviewing a non-pending report', async () => {
      reportModel.findById.mockReturnValue(
        mockReport({ status: 'REJECTED' }),
      );
      await expect(
        service.reject(REPORT_ID, adminUser, {}),
      ).rejects.toThrow(ConflictException);
    });

    it('forbids non-admins from rejecting', async () => {
      await expect(service.reject(REPORT_ID, regularUser, {})).rejects.toThrow(
        ForbiddenException,
      );
>>>>>>> main
    });
  });
});
