import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, type UpdateQuery } from 'mongoose';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { PropertiesService } from '../properties/properties.service.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import {
  Report,
  ReportDocument,
  type ReportStatus,
} from './schemas/report.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'reporter', select: 'name' },
  { path: 'resolvedBy', select: 'name' },
  {
    path: 'property',
    select: 'title neighborhood price currency images propertyType status',
  },
];

@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Report.name)
    private reportModel: Model<Report>,
    private readonly propertiesService: PropertiesService,
  ) {}

  async create(createReportDto: CreateReportDto, reporterId: string) {
    this.assertValidId(reporterId);
    this.assertValidId(createReportDto.propertyId);

    const property = await this.propertiesService.findOne(
      createReportDto.propertyId,
    );
    const ownerId = this.refId(property.owner);
    if (!ownerId) {
      throw new BadRequestException('Property owner not found');
    }
    if (ownerId === reporterId) {
      throw new ForbiddenException('You cannot report your own property');
    }

    const dedupeKey = `${reporterId}:${createReportDto.propertyId}`;
    const existing = await this.reportModel
      .findOne({
        reporter: reporterId,
        property: createReportDto.propertyId,
        $or: [
          { dedupeKey },
          { status: 'PENDING', dedupeKey: { $exists: false } },
        ],
      })
      .lean();
    if (existing) {
      throw new ConflictException(
        'You already have a pending report for this property',
      );
    }

    let created;
    try {
      created = await this.reportModel.create({
        reporter: new Types.ObjectId(reporterId),
        property: new Types.ObjectId(createReportDto.propertyId),
        reason: createReportDto.reason,
        dedupeKey,
      });
    } catch (error) {
      this.throwIfDuplicateDedupeKey(error);
      throw error;
    }
    return this.toPopulated(created._id);
  }

  async findMy(reporterId: string, query: PaginationQueryDto) {
    this.assertValidId(reporterId);
    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['createdAt', 'status', 'resolvedAt'],
      filterableFields: ['status'],
    });
    filter.reporter = reporterId;

    const [data, total] = await Promise.all([
      this.reportModel
        .find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate(POPULATE)
        .lean(),
      this.reportModel.countDocuments(filter),
    ]);

    return { data, meta: paginationMeta(total, query) };
  }

  async findAll(query: PaginationQueryDto) {
    const { filter, sort, skip, limit } = buildQuery(query, {
      searchableFields: ['reason'],
      filterableFields: ['status'],
      sortableFields: ['createdAt', 'status', 'resolvedAt'],
    });

    const [data, total] = await Promise.all([
      this.reportModel
        .find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate(POPULATE)
        .lean(),
      this.reportModel.countDocuments(filter),
    ]);

    return { data, meta: paginationMeta(total, query) };
  }

  async findOne(id: string, user: RequestUser) {
    const report = await this.findByIdOrThrow(id);
    await report.populate(POPULATE);
    const plain = report.toObject();
    if (
      user.role !== ROLES.ADMIN &&
      this.refId(plain.reporter) !== user.id
    ) {
      throw new ForbiddenException('You do not have access to this report');
    }
    return plain;
  }

  async resolve(id: string, admin: RequestUser) {
    this.assertAdmin(admin);
    const report = await this.findByIdOrThrow(id);
    if (report.status !== 'PENDING') {
      throw new BadRequestException(
        `Report is already ${report.status.toLowerCase()}`,
      );
    }
    await this.propertiesService.hideAsAdmin(
      String(report.property),
      admin,
    );
    const updated = await this.transition(id, 'PENDING', {
      $set: {
        status: 'RESOLVED',
        resolvedBy: new Types.ObjectId(admin.id),
        resolvedAt: new Date(),
      },
      $unset: { dedupeKey: 1 },
    });
    if (!updated) {
      throw new BadRequestException('Report is no longer pending');
    }
    return this.toPopulated(updated._id);
  }

  async dismiss(id: string, admin: RequestUser) {
    this.assertAdmin(admin);
    const report = await this.findByIdOrThrow(id);
    if (report.status !== 'PENDING') {
      throw new BadRequestException(
        `Report is already ${report.status.toLowerCase()}`,
      );
    }
    const updated = await this.transition(id, 'PENDING', {
      $set: {
        status: 'DISMISSED',
        resolvedBy: new Types.ObjectId(admin.id),
        resolvedAt: new Date(),
      },
      $unset: { dedupeKey: 1 },
    });
    if (!updated) {
      throw new BadRequestException('Report is no longer pending');
    }
    return this.toPopulated(updated._id);
  }

  private async findByIdOrThrow(id: string): Promise<ReportDocument> {
    this.assertValidId(id);
    const report = await this.reportModel.findById(id);
    if (!report) {
      throw new NotFoundException(`Report ${id} not found`);
    }
    return report;
  }

  private async toPopulated(id: Types.ObjectId) {
    return this.reportModel.findById(id).populate(POPULATE).lean();
  }

  private transition(
    id: string,
    from: ReportStatus,
    update: UpdateQuery<Report>,
  ) {
    return this.reportModel.findOneAndUpdate(
      { _id: id, status: from },
      update,
      { new: true },
    );
  }

  private throwIfDuplicateDedupeKey(error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ConflictException(
        'You already have a pending report for this property',
      );
    }
  }

  private refId(value: unknown): string {
    if (value && typeof value === 'object' && '_id' in value) {
      return String((value as { _id: unknown })._id);
    }
    return String(value);
  }

  private assertAdmin(user: RequestUser) {
    if (user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Only an admin can moderate reports');
    }
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
