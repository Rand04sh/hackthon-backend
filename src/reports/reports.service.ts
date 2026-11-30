import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
<<<<<<< HEAD
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, type UpdateQuery } from 'mongoose';
=======
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
>>>>>>> main
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
<<<<<<< HEAD
import { PropertiesService } from '../properties/properties.service.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import {
  Report,
  ReportDocument,
  type ReportStatus,
=======
import {
  PropertiesService,
  type ReportFence,
} from '../properties/properties.service.js';
import { AcceptReportDto } from './dto/accept-report.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { RejectReportDto } from './dto/reject-report.dto.js';
import {
  Report,
  ReportDocument,
  type ReportAction,
>>>>>>> main
} from './schemas/report.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'reporter', select: 'name' },
<<<<<<< HEAD
  { path: 'resolvedBy', select: 'name' },
=======
  { path: 'reviewedBy', select: 'name' },
>>>>>>> main
  {
    path: 'property',
    select: 'title neighborhood price currency images propertyType status',
  },
];

<<<<<<< HEAD
@Injectable()
export class ReportsService {
=======
const PROCESSING_LEASE_MS = 2 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = PROCESSING_LEASE_MS / 3;

@Injectable()
export class ReportsService {
  private readonly logger = new Logger(ReportsService.name);

>>>>>>> main
  constructor(
    @InjectModel(Report.name)
    private reportModel: Model<Report>,
    private readonly propertiesService: PropertiesService,
  ) {}

<<<<<<< HEAD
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
=======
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
>>>>>>> main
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
<<<<<<< HEAD
        reporter: new Types.ObjectId(reporterId),
        property: new Types.ObjectId(createReportDto.propertyId),
        reason: createReportDto.reason,
        dedupeKey,
      });
    } catch (error) {
      this.throwIfDuplicateDedupeKey(error);
=======
        reporter: new Types.ObjectId(userId),
        property: new Types.ObjectId(createReportDto.propertyId),
        reason: createReportDto.reason,
        details: createReportDto.details,
      });
    } catch (error) {
      this.throwIfDuplicatePending(error);
>>>>>>> main
      throw error;
    }
    return this.toPopulated(created._id);
  }

<<<<<<< HEAD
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
=======
  async findAll(query: PaginationQueryDto, user: RequestUser) {
    this.assertAdmin(user);
    const { filter, sort, skip, limit } = buildQuery(query, {
      filterableFields: ['status', 'reason'],
      sortableFields: ['createdAt', 'reviewedAt'],
>>>>>>> main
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
<<<<<<< HEAD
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
=======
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

    const claimed = await this.claim(id, user.id, dto.action, dto.note);
    if (!claimed?.processingToken) {
      throw new ConflictException(
        'Report is currently being processed by another admin',
      );
    }
    const token = claimed.processingToken;
    const fence: ReportFence | undefined =
      dto.action === 'NONE'
        ? undefined
        : {
            reportId: String(claimed._id),
            propertyId: String(claimed.property),
            token,
          };

    try {
      await this.withClaim(id, token, fence, () =>
        this.applyAction(claimed, dto.action, user, fence),
      );
    } catch (error) {
      await this.releaseClaim(id, token, fence);
      throw error;
    }

    const updated = await this.reportModel.findOneAndUpdate(
      {
        _id: id,
        status: 'PENDING',
        processingToken: token,
      },
      {
        $set: {
          status: 'ACCEPTED',
          action: dto.action,
          reviewNote: dto.note,
          reviewedBy: new Types.ObjectId(user.id),
          reviewedAt: new Date(),
        },
        $unset: {
          processingBy: 1,
          processingToken: 1,
          processingUntil: 1,
          processingAction: 1,
          processingNote: 1,
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new ConflictException('Report was already reviewed');
    }
    if (fence) {
      await this.propertiesService
        .clearReportClaim(fence.propertyId, fence.reportId, token)
        .catch((error: unknown) => {
          this.logger.warn(
            `Failed to clear report claim mirror on property ${fence.propertyId}: ${String(error)}`,
          );
        });
>>>>>>> main
    }
    return this.toPopulated(updated._id);
  }

<<<<<<< HEAD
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
=======
  async reject(id: string, user: RequestUser, dto: RejectReportDto) {
    this.assertAdmin(user);
    const report = await this.findByIdOrThrow(id);
    if (report.status !== 'PENDING') {
      throw new ConflictException(
        `Report is already ${report.status.toLowerCase()}`,
      );
    }

    const updated = await this.reportModel.findOneAndUpdate(
      {
        _id: id,
        status: 'PENDING',
        // A pinned processingAction means an accept already claimed this
        // report and its action may have been applied — rejecting now
        // would leave the report and the property in contradictory states.
        processingAction: { $exists: false },
        $or: [
          { processingUntil: null },
          { processingUntil: { $lt: new Date() } },
        ],
      },
      {
        $set: {
          status: 'REJECTED',
          reviewNote: dto.note,
          reviewedBy: new Types.ObjectId(user.id),
          reviewedAt: new Date(),
        },
        $unset: {
          processingBy: 1,
          processingToken: 1,
          processingUntil: 1,
          processingAction: 1,
          processingNote: 1,
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new ConflictException(
        'Report is being processed or was already reviewed',
      );
>>>>>>> main
    }
    return this.toPopulated(updated._id);
  }

<<<<<<< HEAD
=======
  private async applyAction(
    report: ReportDocument,
    action: ReportAction,
    user: RequestUser,
    fence?: ReportFence,
  ) {
    if (action === 'NONE') {
      return;
    }
    const propertyId = String(report.property);
    try {
      if (action === 'HIDE') {
        await this.propertiesService.hideAsAdmin(propertyId, true, fence);
      } else {
        await this.propertiesService.remove(propertyId, user, fence);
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

>>>>>>> main
  private async findByIdOrThrow(id: string): Promise<ReportDocument> {
    this.assertValidId(id);
    const report = await this.reportModel.findById(id);
    if (!report) {
      throw new NotFoundException(`Report ${id} not found`);
    }
    return report;
  }

<<<<<<< HEAD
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
=======
  private claim(
    id: string,
    userId: string,
    action: ReportAction,
    note?: string,
  ) {
    const now = new Date();
    return this.reportModel.findOneAndUpdate(
      {
        _id: id,
        status: 'PENDING',
        $and: [
          {
            $or: [
              { processingUntil: null },
              { processingUntil: { $lt: now } },
            ],
          },
          // Immutable intent: once an action is pinned by a claim, every
          // later claim (lease recovery included) must request the same
          // action — a stale worker can never swap HIDE for DELETE after a
          // side effect may already have been applied.
          {
            $or: [
              { processingAction: { $exists: false } },
              { processingAction: action },
            ],
          },
        ],
      },
      {
        $set: {
          processingBy: new Types.ObjectId(userId),
          processingToken: new Types.ObjectId(),
          processingUntil: new Date(now.getTime() + PROCESSING_LEASE_MS),
          processingAction: action,
          ...(note ? { processingNote: note } : {}),
        },
      },
>>>>>>> main
      { new: true },
    );
  }

<<<<<<< HEAD
  private throwIfDuplicateDedupeKey(error: unknown) {
=======
  private renewClaim(id: string, token: Types.ObjectId) {
    return this.reportModel.findOneAndUpdate(
      { _id: id, status: 'PENDING', processingToken: token },
      {
        $set: {
          processingUntil: new Date(Date.now() + PROCESSING_LEASE_MS),
        },
      },
    );
  }

  private async holdClaim(
    id: string,
    token: Types.ObjectId,
    fence?: ReportFence,
  ): Promise<boolean> {
    const renewed = await this.renewClaim(id, token);
    if (!renewed) {
      return false;
    }
    if (!fence) {
      return true;
    }
    // Mirror the claim onto the property document itself. This is the
    // fencing point: the property write later requires this exact token,
    // so a worker that lost the claim cannot mutate the property even if
    // it is already inside applyAction.
    return this.propertiesService.syncReportClaim(
      fence.propertyId,
      fence.reportId,
      token,
      new Date(Date.now() + PROCESSING_LEASE_MS),
    );
  }

  private async withClaim<T>(
    id: string,
    token: Types.ObjectId,
    fence: ReportFence | undefined,
    fn: () => Promise<T>,
  ): Promise<T> {
    // Fencing gate: prove we still own the claim on BOTH the report and
    // the property before any side effect. A worker that paused past its
    // lease and lost the claim fails here and never touches the property.
    const held = await this.holdClaim(id, token, fence);
    if (!held) {
      throw new ConflictException('Report claim was lost');
    }

    let lost = false;
    const heartbeat = setInterval(() => {
      this.holdClaim(id, token, fence)
        .then((ok) => {
          if (!ok) {
            lost = true;
          }
        })
        .catch(() => {
          lost = true;
        });
    }, HEARTBEAT_INTERVAL_MS);
    heartbeat.unref?.();

    try {
      const result = await fn();
      if (lost) {
        throw new ConflictException('Report claim was lost');
      }
      return result;
    } finally {
      clearInterval(heartbeat);
    }
  }

  private async releaseClaim(
    id: string,
    token: Types.ObjectId,
    fence?: ReportFence,
  ) {
    // NOTE: processingAction/processingNote are deliberately NOT cleared
    // here — the pinned intent must survive lease recovery so a later claim
    // cannot swap in a conflicting action after a side effect may have run.
    await this.reportModel.updateOne(
      { _id: id, processingToken: token },
      {
        $unset: { processingBy: 1, processingToken: 1, processingUntil: 1 },
      },
    );
    if (fence) {
      await this.propertiesService
        .clearReportClaim(fence.propertyId, fence.reportId, token)
        .catch((error: unknown) => {
          this.logger.warn(
            `Failed to clear report claim mirror on property ${fence.propertyId}: ${String(error)}`,
          );
        });
    }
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
>>>>>>> main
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

<<<<<<< HEAD
  private assertAdmin(user: RequestUser) {
    if (user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Only an admin can moderate reports');
    }
  }

=======
>>>>>>> main
  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
