import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import {
  PropertiesService,
  type ReportFence,
} from '../properties/properties.service.js';
import { AcceptReportDto } from './dto/accept-report.dto.js';
import { CreateReportDto } from './dto/create-report.dto.js';
import { RejectReportDto } from './dto/reject-report.dto.js';
import {
  REPORT_REASONS,
  Report,
  ReportDocument,
  type ReportAction,
  type ReportReason,
} from './schemas/report.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'reporter', select: 'name email' },
  { path: 'reviewedBy', select: 'name' },
  {
    path: 'property',
    select: 'title neighborhood price currency images propertyType status',
  },
];

const PROCESSING_LEASE_MS = 2 * 60 * 1000;
const HEARTBEAT_INTERVAL_MS = PROCESSING_LEASE_MS / 3;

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

    // The frontend sends a free-text reason; legacy clients may still send
    // one of the enum codes. Free text is stored as details under 'OTHER'.
    const isLegacyCode = (REPORT_REASONS as readonly string[]).includes(
      createReportDto.reason,
    );
    const reason: ReportReason = isLegacyCode
      ? (createReportDto.reason as ReportReason)
      : 'OTHER';
    const details = isLegacyCode
      ? createReportDto.details
      : [createReportDto.reason, createReportDto.details]
          .filter(Boolean)
          .join(' — ')
          .slice(0, 1000);

    let created;
    try {
      created = await this.reportModel.create({
        reporter: new Types.ObjectId(userId),
        property: new Types.ObjectId(createReportDto.propertyId),
        reason,
        details,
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

    return {
      data: data.map((report) => this.toFrontendReport(report)),
      meta: paginationMeta(total, query),
    };
  }

  async findOne(id: string, user: RequestUser) {
    this.assertAdmin(user);
    const report = await this.findByIdOrThrow(id);
    await report.populate(POPULATE);
    return this.toFrontendReport(report.toObject());
  }

  /**
   * Frontend "resolve" action: marks a pending report as handled without
   * applying hide/delete moderation (the detailed accept/reject flow with
   * property actions remains available for admins who need it).
   */
  async resolve(id: string, user: RequestUser) {
    this.assertAdmin(user);
    this.assertValidId(id);
    const updated = await this.reportModel.findOneAndUpdate(
      { _id: id, status: 'PENDING' },
      {
        $set: {
          status: 'ACCEPTED',
          action: 'NONE',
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
      throw new ConflictException('Report is missing or already resolved');
    }
    const populated = await this.reportModel
      .findById(id)
      .populate(POPULATE)
      .lean();
    return this.toFrontendReport(populated);
  }

  /** Serializes a populated report into the frontend PropertyReport shape. */
  private toFrontendReport(report: unknown) {
    const r = report as Record<string, unknown>;
    const reporter = r.reporter as
      | { name?: string; email?: string }
      | undefined;
    const property = r.property as
      | { _id?: unknown; title?: string }
      | undefined;
    return {
      id: String(r._id),
      propertyId: property?._id
        ? String(property._id)
        : String(r.property ?? ''),
      propertyTitle: property?.title ?? '',
      reporterName: reporter?.name ?? '',
      reporterEmail: reporter?.email ?? '',
      reason: r.details ?? r.reason,
      status: r.status === 'PENDING' ? 'open' : 'resolved',
      createdAt: r.createdAt,
    };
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
    }
    return this.toPopulated(updated._id);
  }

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

  private async findByIdOrThrow(id: string): Promise<ReportDocument> {
    this.assertValidId(id);
    const report = await this.reportModel.findById(id);
    if (!report) {
      throw new NotFoundException(`Report ${id} not found`);
    }
    return report;
  }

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
      { new: true },
    );
  }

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
    const report = await this.reportModel
      .findById(id)
      .populate(POPULATE)
      .lean();
    return this.toFrontendReport(report);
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
