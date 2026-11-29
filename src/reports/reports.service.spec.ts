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
    findOne: vi.fn(),
    hideAsAdmin: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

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
      expect(reportModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          reporter: expect.any(Types.ObjectId),
          property: expect.any(Types.ObjectId),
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

      await expect(service.create(dto, REPORTER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reportModel.create).not.toHaveBeenCalled();
    });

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
    });

    it('rejects invalid IDs', async () => {
      await expect(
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
      );
    });
  });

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
    });
  });
});
