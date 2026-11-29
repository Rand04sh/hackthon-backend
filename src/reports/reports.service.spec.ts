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
    countDocuments: vi.fn(),
  };

  const propertiesService = {
    findExisting: vi.fn(),
    hideAsAdmin: vi.fn(),
    remove: vi.fn(),
  };

  const propertyDoc = {
    _id: PROPERTY_ID,
    owner: new Types.ObjectId(OWNER_ID),
    status: 'active',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    propertiesService.findExisting.mockResolvedValue(propertyDoc);
    reportModel.findOne.mockReturnValue({ lean: vi.fn().mockResolvedValue(null) });
    reportModel.create.mockImplementation(async (data) => ({
      _id: new Types.ObjectId(REPORT_ID),
      ...data,
    }));
    reportModel.findById.mockReturnValue(
      populatedQuery({ _id: REPORT_ID, status: 'PENDING' }),
    );
    reportModel.findOneAndUpdate.mockResolvedValue({ _id: REPORT_ID });
    reportModel.find.mockReturnValue({
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    });
    reportModel.countDocuments.mockResolvedValue(0);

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
    const dto = { propertyId: PROPERTY_ID, reason: 'FAKE_LISTING' as const };

    it('creates a report for an existing property owned by someone else', async () => {
      const result = await service.create(dto, REPORTER_ID);
      expect(reportModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reporter: expect.any(Types.ObjectId),
          property: expect.any(Types.ObjectId),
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
      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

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
    });

    it('rejects invalid IDs', async () => {
      await expect(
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
      );
    });
  });

  describe('accept', () => {
    beforeEach(() => {
      reportModel.findById.mockReturnValue(mockReport());
    });

    it('hides the property on HIDE action and records the review', async () => {
      propertiesService.hideAsAdmin.mockResolvedValue({ status: 'hidden' });
      await service.accept(REPORT_ID, adminUser, {
        action: 'HIDE',
        note: 'verified fake',
      });
      expect(propertiesService.hideAsAdmin).toHaveBeenCalledWith(
        PROPERTY_ID,
        true,
      );
      expect(reportModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: expect.anything(), status: 'PENDING' },
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'ACCEPTED',
            action: 'HIDE',
            reviewNote: 'verified fake',
            reviewedBy: expect.any(Types.ObjectId),
            reviewedAt: expect.any(Date),
          }),
        }),
        { new: true },
      );
    });

    it('deletes the property on DELETE action', async () => {
      propertiesService.remove.mockResolvedValue({ deleted: true });
      await service.accept(REPORT_ID, adminUser, { action: 'DELETE' });
      expect(propertiesService.remove).toHaveBeenCalledWith(
        PROPERTY_ID,
        adminUser,
      );
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
    });

    it('does not touch the property on NONE action', async () => {
      await service.accept(REPORT_ID, adminUser, { action: 'NONE' });
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
    });

    it('keeps the report PENDING when the action fails for a non-NotFound reason', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(
        new Error('database unavailable'),
      );
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'HIDE' }),
      ).rejects.toThrow('database unavailable');
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('keeps the report PENDING when DELETE fails for a non-NotFound reason', async () => {
      propertiesService.remove.mockRejectedValue(new Error('write failed'));
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'DELETE' }),
      ).rejects.toThrow('write failed');
      expect(reportModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('still accepts the report when the property is already gone', async () => {
      propertiesService.hideAsAdmin.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await service.accept(REPORT_ID, adminUser, { action: 'HIDE' });
      expect(reportModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('rejects re-reviewing a non-pending report', async () => {
      reportModel.findById.mockReturnValue(
        mockReport({ status: 'ACCEPTED' }),
      );
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'NONE' }),
      ).rejects.toThrow(ConflictException);
    });

    it('conflicts when the atomic transition loses a race', async () => {
      reportModel.findOneAndUpdate.mockResolvedValue(null);
      await expect(
        service.accept(REPORT_ID, adminUser, { action: 'NONE' }),
      ).rejects.toThrow(ConflictException);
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
        { _id: expect.anything(), status: 'PENDING' },
        expect.objectContaining({
          $set: expect.objectContaining({
            status: 'REJECTED',
            reviewNote: 'not an issue',
            reviewedBy: expect.any(Types.ObjectId),
            reviewedAt: expect.any(Date),
          }),
        }),
        { new: true },
      );
      expect(propertiesService.hideAsAdmin).not.toHaveBeenCalled();
      expect(propertiesService.remove).not.toHaveBeenCalled();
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
    });
  });
});
