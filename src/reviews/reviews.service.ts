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
import { CreateReviewDto } from './dto/create-review.dto.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import { Review, ReviewDocument } from './schemas/review.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'user', select: 'name' },
  { path: 'property', select: 'title neighborhood price currency' },
];

@Injectable()
export class ReviewsService {
  constructor(
    @InjectModel(Review.name)
    private reviewModel: Model<Review>,
    private readonly contactRequestsService: ContactRequestsService,
    private readonly propertiesService: PropertiesService,
  ) {}

  async create(createReviewDto: CreateReviewDto, userId: string) {
    this.assertValidId(userId);
    this.assertValidId(createReviewDto.contactRequestId);

    const contactRequest =
      await this.contactRequestsService.findConfirmedForUser(
        createReviewDto.contactRequestId,
        userId,
      );

    const property = await this.propertiesService.findExisting(
      String(contactRequest.property),
    );
    const ownerId = this.refId(property.owner);
    if (ownerId === userId) {
      throw new ForbiddenException('You cannot review your own property');
    }

    const existingReview = await this.reviewModel
      .findOne({
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(String(contactRequest.property)),
      })
      .lean();
    if (existingReview) {
      throw new ConflictException('You have already reviewed this property');
    }

    let review;
    try {
      review = await this.reviewModel.create({
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(String(contactRequest.property)),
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

  async findByProperty(
    propertyId: string,
    query: PaginationQueryDto,
    user?: { role?: string },
  ) {
    this.assertValidId(propertyId);
    await this.assertPropertyVisible(propertyId, user);

    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['createdAt', 'rating'],
      filterableFields: ['rating'],
    });
    filter.property = new Types.ObjectId(propertyId);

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
        { $match: { property: new Types.ObjectId(propertyId) } },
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
      data,
      meta: {
        ...paginationMeta(total, query),
        avgRating: stats ? Math.round(stats.avg * 10) / 10 : null,
        totalReviews: stats?.count ?? 0,
      },
    };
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
      return { data, meta: paginationMeta(total, query) };
    }

    // The deleted-property exclusion runs inside the aggregation so
    // pagination and totals stay correct.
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
      { $unwind: '$_property' },
      // deletedAt is null or absent on live properties
      { $match: { '_property.deletedAt': null } },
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
                pipeline: [{ $project: { name: 1 } }],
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
      data: result?.data ?? [],
      meta: paginationMeta(result?.total[0]?.count ?? 0, query),
    };
  }

  async findOne(id: string, user?: { role?: string }) {
    const review = await this.findByIdOrThrow(id);
    await this.assertPropertyVisible(String(review.property), user);
    await review.populate(POPULATE);
    return review.toObject();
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
   * Public reads require an existing (non-deleted) property. Admins may
   * still reach historical reviews whose property was soft-deleted — the
   * records themselves are never removed.
   */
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
    // 404 before the ownership check so existence is not leaked.
    await this.assertPropertyVisible(String(review.property), user);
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
    return this.reviewModel.findById(id).populate(POPULATE).lean();
  }

  private throwIfDuplicateReview(error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ConflictException(
        'A review already exists for this contact request or property',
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
