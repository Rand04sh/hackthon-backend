import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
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
import { AcceptReportDto } from './dto/accept-report.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { RejectReportDto } from './dto/reject-report.dto.js';
import {
  Report,
  ReportDocument,
  type ReportAction,
} from './schemas/report.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'reporter', select: 'name' },
  { path: 'reviewedBy', select: 'name' },
  {
    path: 'property',
    select: 'title neighborhood price currency images propertyType status',
  },
];

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

  constructor(
    @InjectModel(Report.name)
    private reportModel: Model<Report>,
    private readonly propertiesService: PropertiesService,
  ) {}

  async create(createReportDto: CreateReportDto, userId: string) {
    this.assertValidId(userId);
    this.assertValidId(createReportDto.propertyId);

    const property = await this.propertiesService.findExisting(
      createReportDto.propertyId,
    );
    if ((property as { deletedAt?: Date }).deletedAt) {
      throw new NotFoundException(
        `Property ${createReportDto.propertyId} not found`,
      );
    }
    const ownerId = this.refId((property as { owner?: unknown }).owner);
    if (ownerId === userId) {
      throw new ForbiddenException(
        'You cannot report your own property',
      );
    }

    const existing = await this.reportModel
      .findOne({
        reporter: userId,
        property: createReportDto.propertyId,
        status: 'PENDING',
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
        reporter: new Types.ObjectId(userId),
        property: new Types.ObjectId(createReportDto.propertyId),
        reason: createReportDto.reason,
        details: createReportDto.details,
      });
    } catch (error) {
      this.throwIfDuplicatePending(error);
      throw error;
    }
    return this.toPopulated(created._id);
  }

  async findAll(query: PaginationQueryDto, user: RequestUser) {
    this.assertAdmin(user);
    const { filter, sort, skip, limit } = buildQuery(query, {
      filterableFields: ['status', 'reason'],
      sortableFields: ['createdAt', 'reviewedAt'],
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
    this.assertAdmin(user);
    const report = await this.findByIdOrThrow(id);
    await report.populate(POPULATE);
    return report.toObject();
  }

  async accept(id: string, user: RequestUser, dto: AcceptReportDto) {
    this.assertAdmin(user);
    const report = await this.findByIdOrThrow(id);
    if (report.status !== 'PENDING') {
      throw new ConflictException(
        `Report is already ${report.status.toLowerCase()}`,
      );
    }

    await this.applyAction(report, dto.action, user);

    const updated = await this.transition(id, {
      $set: {
        status: 'ACCEPTED',
        action: dto.action,
        reviewNote: dto.note,
        reviewedBy: new Types.ObjectId(user.id),
        reviewedAt: new Date(),
      },
    });
    if (!updated) {
      throw new ConflictException('Report was already reviewed');
    }
    return this.toPopulated(updated._id);
  }

  async reject(id: string, user: RequestUser, dto: RejectReportDto) {
    this.assertAdmin(user);
    const report = await this.findByIdOrThrow(id);
    if (report.status !== 'PENDING') {
      throw new ConflictException(
        `Report is already ${report.status.toLowerCase()}`,
      );
    }

    const updated = await this.transition(id, {
      $set: {
        status: 'REJECTED',
        reviewNote: dto.note,
        reviewedBy: new Types.ObjectId(user.id),
        reviewedAt: new Date(),
      },
    });
    if (!updated) {
      throw new ConflictException('Report was already reviewed');
    }
    return this.toPopulated(updated._id);
  }

  private async applyAction(
    report: ReportDocument,
    action: ReportAction,
    user: RequestUser,
  ) {
    if (action === 'NONE') {
      return;
    }
    const propertyId = String(report.property);
    try {
      if (action === 'HIDE') {
        await this.propertiesService.hideAsAdmin(propertyId, true);
      } else {
        await this.propertiesService.remove(propertyId, user);
      }
    } catch (error) {
      if (error instanceof NotFoundException) {
        this.logger.warn(
          `Report ${String(report._id)}: property ${propertyId} no longer exists`,
        );
        return;
      }
      throw error;
    }
  }

  private async findByIdOrThrow(id: string): Promise<ReportDocument> {
    this.assertValidId(id);
    const report = await this.reportModel.findById(id);
    if (!report) {
      throw new NotFoundException(`Report ${id} not found`);
    }
    return report;
  }

  private transition(id: string, update: UpdateQuery<Report>) {
    return this.reportModel.findOneAndUpdate(
      { _id: id, status: 'PENDING' },
      update,
      { new: true },
    );
  }

  private async toPopulated(id: Types.ObjectId) {
    return this.reportModel.findById(id).populate(POPULATE).lean();
  }

  private assertAdmin(user: RequestUser) {
    if (user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Only admins can review reports');
    }
  }

  private throwIfDuplicatePending(error: unknown) {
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

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
