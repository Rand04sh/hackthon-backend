import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ContactRequestsService } from '../contact-requests/contact-requests.service.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { PropertiesService } from '../properties/properties.service.js';
import { UsersService } from '../users/users.service.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import {
  REVIEW_TARGET_TYPES,
  Review,
  ReviewDocument,
  type ReviewTargetType,
} from './schemas/review.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'user', select: 'name email' },
  { path: 'property', select: 'title neighborhood price currency' },
];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectModel(Review.name)
    private reviewModel: Model<Review>,
    private readonly contactRequestsService: ContactRequestsService,
    private readonly propertiesService: PropertiesService,
    private readonly usersService: UsersService,
  ) {}

  async create(createReviewDto: CreateReviewDto, userId: string) {
    this.assertValidId(userId);

    // Legacy flow: a review anchored to a confirmed contact request.
    if (createReviewDto.contactRequestId) {
      return this.createFromContactRequest(createReviewDto, userId);
    }
    return this.upsertDirectReview(createReviewDto, userId);
  }

  private async createFromContactRequest(
    createReviewDto: CreateReviewDto,
    userId: string,
  ) {
    this.assertValidId(createReviewDto.contactRequestId!);

    const contactRequest =
      await this.contactRequestsService.findConfirmedForUser(
        createReviewDto.contactRequestId!,
        userId,
      );

    const property = await this.propertiesService.findExisting(
      String(contactRequest.property),
    );
    const ownerId = this.refId(property.owner);
    if (ownerId === userId) {
      throw new ForbiddenException('You cannot review your own property');
    }

    const propertyId = String(contactRequest.property);
    const existingReview = await this.reviewModel
      .findOne({
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(propertyId),
      })
      .lean();
    if (existingReview) {
      throw new ConflictException('You have already reviewed this property');
    }

    let review;
    try {
      review = await this.reviewModel.create({
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(propertyId),
        targetType: 'property',
        targetId: propertyId,
        contactRequest: contactRequest._id,
        rating: createReviewDto.rating,
        comment: createReviewDto.comment,
      });
    } catch (error) {
      this.throwIfDuplicateReview(error);
      throw error;
    }
    return this.toPopulated(review._id);
  }

  /**
   * Direct review flow used by the frontend: anyone signed in can review a
   * property or an owner, upserted to one review per author per target.
   */
  private async upsertDirectReview(
    createReviewDto: CreateReviewDto,
    userId: string,
  ) {
    const { targetType, targetId } = createReviewDto;
    if (!targetType || !targetId) {
      throw new BadRequestException(
        'targetType and targetId are required (or provide contactRequestId)',
      );
    }
    if (!REVIEW_TARGET_TYPES.includes(targetType)) {
      throw new BadRequestException('targetType must be property or owner');
    }
    this.assertValidId(targetId);

    if (targetType === 'property') {
      const property = await this.propertiesService.findExisting(targetId);
      if (this.refId(property.owner) === userId) {
        throw new ForbiddenException('You cannot review your own property');
      }
    } else {
      await this.usersService.findOne(targetId);
      if (targetId === userId) {
        throw new ForbiddenException('You cannot review yourself');
      }
    }

    const filter = {
      user: new Types.ObjectId(userId),
      targetType,
      targetId,
    };
    const existing = await this.reviewModel.findOne(filter);
    if (existing) {
      existing.rating = createReviewDto.rating;
      existing.comment = createReviewDto.comment;
      await existing.save();
      return this.toPopulated(existing._id);
    }

    let review;
    try {
      review = await this.reviewModel.create({
        user: new Types.ObjectId(userId),
        // For owner reviews the `property` field stores the reviewed
        // user's id — see the schema comment for why.
        property: new Types.ObjectId(targetId),
        targetType,
        targetId,
        contactRequest: new Types.ObjectId(),
        rating: createReviewDto.rating,
        comment: createReviewDto.comment,
      });
    } catch (error) {
      this.throwIfDuplicateReview(error);
      throw error;
    }
    return this.toPopulated(review._id);
  }

  /**
   * Generic target listing used by GET /reviews?targetType=&targetId= and
   * the dedicated owner route. Returns the frontend review shape.
   */
  async findByTarget(
    targetType: ReviewTargetType,
    targetId: string,
    query: PaginationQueryDto,
    user?: { role?: string },
  ) {
    if (!REVIEW_TARGET_TYPES.includes(targetType)) {
      throw new BadRequestException('targetType must be property or owner');
    }
    this.assertValidId(targetId);
    if (targetType === 'property') {
      await this.assertPropertyVisible(targetId, user);
    } else {
      await this.usersService.findOne(targetId);
    }

    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['createdAt', 'rating'],
      filterableFields: ['rating'],
    });
    filter.targetType = targetType;
    filter.targetId = targetId;

    const [data, total, ratingStats] = await Promise.all([
      this.reviewModel
        .find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate(POPULATE)
        .lean(),
      this.reviewModel.countDocuments(filter),
      this.reviewModel.aggregate<{ avg: number; count: number }>([
        { $match: { targetType, targetId } },
        {
          $group: {
            _id: null,
            avg: { $avg: '$rating' },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const stats = ratingStats[0];
    return {
      data: data.map((review) => this.toFrontendReview(review)),
      meta: {
        ...paginationMeta(total, query),
        avgRating: stats ? Math.round(stats.avg * 10) / 10 : null,
        totalReviews: stats?.count ?? 0,
      },
    };
  }

  async findByProperty(
    propertyId: string,
    query: PaginationQueryDto,
    user?: { role?: string },
  ) {
    return this.findByTarget('property', propertyId, query, user);
  }

  async findByOwner(
    ownerId: string,
    query: PaginationQueryDto,
    user?: { role?: string },
  ) {
    return this.findByTarget('owner', ownerId, query, user);
  }

  async findMy(
    userId: string,
    query: PaginationQueryDto,
    user?: { role?: string },
  ) {
    this.assertValidId(userId);
    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['createdAt', 'rating'],
      filterableFields: ['rating'],
    });
    filter.user = new Types.ObjectId(userId);

    // Admins keep full historical visibility — including reviews of
    // soft-deleted properties. Everyone else only sees reviews whose
    // property still exists.
    if (user?.role === ROLES.ADMIN) {
      const [data, total] = await Promise.all([
        this.reviewModel
          .find(filter)
          .sort(sort)
          .skip(skip)
          .limit(limit)
          .populate(POPULATE)
          .lean(),
        this.reviewModel.countDocuments(filter),
      ]);
      return {
        data: data.map((review) => this.toFrontendReview(review)),
        meta: paginationMeta(total, query),
      };
    }

    // The deleted-property exclusion runs inside the aggregation so
    // pagination and totals stay correct. Owner-target reviews have no
    // real property document and are preserved via
    // preserveNullAndEmptyArrays.
    const [result] = await this.reviewModel.aggregate<{
      data: Record<string, unknown>[];
      total: { count: number }[];
    }>([
      { $match: filter },
      {
        $lookup: {
          from: 'properties',
          localField: 'property',
          foreignField: '_id',
          as: '_property',
        },
      },
      {
        $unwind: {
          path: '$_property',
          preserveNullAndEmptyArrays: true,
        },
      },
      // deletedAt is null or absent on live properties; owner reviews have
      // no matching property document at all.
      {
        $match: {
          $or: [
            { '_property.deletedAt': null },
            { targetType: 'owner' },
          ],
        },
      },
      {
        $facet: {
          data: [
            // An empty sort object is a no-op for find().sort() but a
            // hard error for an aggregation $sort stage — omit it.
            ...(Object.keys(sort).length > 0 ? [{ $sort: sort }] : []),
            { $skip: skip },
            { $limit: limit },
            {
              $lookup: {
                from: 'users',
                localField: 'user',
                foreignField: '_id',
                as: 'user',
                pipeline: [{ $project: { name: 1, email: 1 } }],
              },
            },
            { $unwind: '$user' },
            {
              $addFields: {
                property: {
                  _id: '$_property._id',
                  title: '$_property.title',
                  neighborhood: '$_property.neighborhood',
                  price: '$_property.price',
                  currency: '$_property.currency',
                },
              },
            },
            { $project: { _property: 0 } },
          ],
          total: [{ $count: 'count' }],
        },
      },
    ]);

    return {
      data: (result?.data ?? []).map((review) =>
        this.toFrontendReview(review),
      ),
      meta: paginationMeta(result?.total[0]?.count ?? 0, query),
    };
  }

  async findOne(id: string, user?: { role?: string }) {
    const review = await this.findByIdOrThrow(id);
    await this.assertTargetVisible(review, user);
    await review.populate(POPULATE);
    return this.toFrontendReview(review.toObject());
  }

  async update(id: string, updateReviewDto: UpdateReviewDto, user: RequestUser) {
    const review = await this.findOwnedOrAdmin(id, user);
    if (updateReviewDto.rating !== undefined) {
      review.rating = updateReviewDto.rating;
    }
    if (updateReviewDto.comment !== undefined) {
      review.comment = updateReviewDto.comment;
    }
    await review.save();
    return this.toPopulated(review._id);
  }

  async remove(id: string, user: RequestUser) {
    const review = await this.findOwnedOrAdmin(id, user);
    await review.deleteOne();
    return { deleted: true };
  }

  /**
   * Serializes a review (populated or lean) into the frontend's
   * PropertyReview shape.
   */
  private toFrontendReview(review: unknown) {
    const r = review as Record<string, unknown>;
    const author = r.user as { name?: string; email?: string } | undefined;
    return {
      id: String(r._id),
      targetType: r.targetType ?? 'property',
      targetId: r.targetId ?? String(r.property ?? ''),
      authorName: author?.name ?? '',
      authorEmail: author?.email ?? '',
      rating: r.rating,
      comment: r.comment ?? '',
      createdAt: r.createdAt,
    };
  }

  /**
   * Public reads of property reviews require an existing (non-deleted)
   * property. Admins may still reach historical reviews whose property was
   * soft-deleted — the records themselves are never removed. Owner-target
   * reviews skip the property check entirely.
   */
  private async assertTargetVisible(
    review: { targetType?: string; property?: unknown },
    user?: { role?: string },
  ) {
    if (review.targetType === 'owner') {
      return;
    }
    await this.assertPropertyVisible(String(review.property), user);
  }

  private async assertPropertyVisible(
    propertyId: string,
    user?: { role?: string },
  ) {
    try {
      await this.propertiesService.findExisting(propertyId);
    } catch (error) {
      if (
        error instanceof NotFoundException &&
        user?.role === ROLES.ADMIN
      ) {
        return;
      }
      throw error;
    }
  }

  private async findOwnedOrAdmin(
    id: string,
    user: RequestUser,
  ): Promise<ReviewDocument> {
    const review = await this.findByIdOrThrow(id);
    // Reviews of soft-deleted properties are invisible to regular users —
    // 404 before the ownership check so existence is not leaked. Owner
    // reviews have no property document to check.
    await this.assertTargetVisible(review, user);
    if (user.role !== ROLES.ADMIN && this.refId(review.user) !== user.id) {
      throw new ForbiddenException('You can only manage your own reviews');
    }
    return review;
  }

  private async findByIdOrThrow(id: string): Promise<ReviewDocument> {
    this.assertValidId(id);
    const review = await this.reviewModel.findById(id);
    if (!review) {
      throw new NotFoundException(`Review ${id} not found`);
    }
    return review;
  }

  private async toPopulated(id: Types.ObjectId) {
    const review = await this.reviewModel
      .findById(id)
      .populate(POPULATE)
      .lean();
    if (!review) {
      throw new NotFoundException(`Review ${id} not found`);
    }
    return this.toFrontendReview(review);
  }

  private throwIfDuplicateReview(error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ConflictException(
        'A review already exists for this target',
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
