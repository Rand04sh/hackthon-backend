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
import { ContactRequestsService } from '../contact-requests/contact-requests.service.js';
import { PropertiesService } from '../properties/properties.service.js';
import { UsersService } from '../users/users.service.js';
import { Review } from './schemas/review.schema.js';
import { ReviewsService } from './reviews.service.js';

const USER_ID = '64b64c5f2f1a2b3c4d5e6f70';
const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f99';
const PROPERTY_ID = '64b64c5f2f1a2b3c4d5e6f72';
const CONTACT_REQUEST_ID = '64b64c5f2f1a2b3c4d5e6f73';
const REVIEW_ID = '64b64c5f2f1a2b3c4d5e6f74';

const populatedReview = {
  _id: REVIEW_ID,
  user: { _id: USER_ID, name: 'Awa', email: 'awa@example.com' },
  property: { _id: PROPERTY_ID, title: 'Studio' },
  contactRequest: CONTACT_REQUEST_ID,
  targetType: 'property',
  targetId: PROPERTY_ID,
  rating: 5,
  comment: 'Great place',
};

// ReviewsService serializes every review into this frontend shape.
const expectedFrontendReview = {
  id: REVIEW_ID,
  targetType: 'property',
  targetId: PROPERTY_ID,
  authorName: 'Awa',
  authorEmail: 'awa@example.com',
  rating: 5,
  comment: 'Great place',
  createdAt: undefined,
};

const confirmedContactRequest = {
  _id: new Types.ObjectId(CONTACT_REQUEST_ID),
  user: new Types.ObjectId(USER_ID),
  owner: new Types.ObjectId(OWNER_ID),
  property: new Types.ObjectId(PROPERTY_ID),
  status: 'CONFIRMED',
};

function mockReview(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(REVIEW_ID),
    user: new Types.ObjectId(USER_ID),
    property: new Types.ObjectId(PROPERTY_ID),
    contactRequest: new Types.ObjectId(CONTACT_REQUEST_ID),
    rating: 4,
    comment: 'Decent',
    populate: vi.fn().mockResolvedValue(undefined),
    toObject: () => ({ ...populatedReview, ...overrides }),
    save: vi.fn().mockResolvedValue(undefined),
    deleteOne: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

const populatedQuery = (result: unknown) => ({
  populate: vi.fn().mockReturnThis(),
  lean: vi.fn().mockResolvedValue(result),
});

describe('ReviewsService', () => {
  let service: ReviewsService;

  const reviewModel = {
    create: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    countDocuments: vi.fn(),
    aggregate: vi.fn(),
  };

  const contactRequestsService = {
    findConfirmedForUser: vi.fn(),
  };

  const propertiesService = {
    findExisting: vi.fn(),
  };

  const usersService = {
    findOne: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    // Default: property exists — tests for deleted/missing properties
    // override this per-test. Without a default, a mockRejectedValue
    // from an earlier test leaks into later ones (clearAllMocks does
    // not reset implementations).
    propertiesService.findExisting.mockResolvedValue({ _id: PROPERTY_ID });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReviewsService,
        { provide: getModelToken(Review.name), useValue: reviewModel },
        {
          provide: ContactRequestsService,
          useValue: contactRequestsService,
        },
        { provide: PropertiesService, useValue: propertiesService },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    service = module.get<ReviewsService>(ReviewsService);
  });

  describe('create', () => {
    const dto = {
      contactRequestId: CONTACT_REQUEST_ID,
      rating: 5,
      comment: 'Great place',
    };

    beforeEach(() => {
      contactRequestsService.findConfirmedForUser.mockResolvedValue(
        confirmedContactRequest,
      );
      propertiesService.findExisting.mockResolvedValue({
        owner: new Types.ObjectId(OWNER_ID),
      });
      reviewModel.create.mockResolvedValue({ _id: REVIEW_ID });
      reviewModel.findById.mockReturnValue(populatedQuery(populatedReview));
      reviewModel.findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      });
    });

    it('creates a review derived from the confirmed contact request', async () => {
      const result = await service.create(dto, USER_ID);

      expect(contactRequestsService.findConfirmedForUser).toHaveBeenCalledWith(
        CONTACT_REQUEST_ID,
        USER_ID,
      );
      expect(reviewModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          user: expect.any(Types.ObjectId),
          property: expect.any(Types.ObjectId),
          contactRequest: confirmedContactRequest._id,
          rating: 5,
          comment: 'Great place',
        }),
      );
      expect(result).toEqual(expectedFrontendReview);
    });

    it('propagates rejection when the contact request is not CONFIRMED', async () => {
      contactRequestsService.findConfirmedForUser.mockRejectedValue(
        new BadRequestException('Only confirmed contact requests can be reviewed'),
      );
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        BadRequestException,
      );
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('propagates rejection when the contact request belongs to another user', async () => {
      contactRequestsService.findConfirmedForUser.mockRejectedValue(
        new ForbiddenException('This contact request does not belong to you'),
      );
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects when the property no longer exists', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        NotFoundException,
      );
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('rejects when the property is soft-deleted', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        NotFoundException,
      );
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('rejects when the reviewer is the property owner', async () => {
      propertiesService.findExisting.mockResolvedValue({
        owner: new Types.ObjectId(USER_ID),
      });
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key race to ConflictException', async () => {
      reviewModel.create.mockRejectedValue({ code: 11000 });
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rethrows non-duplicate create errors', async () => {
      reviewModel.create.mockRejectedValue(new Error('db down'));
      await expect(service.create(dto, USER_ID)).rejects.toThrow('db down');
    });

    it('rejects a second review for the same property via a different contact request', async () => {
      reviewModel.findOne.mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: REVIEW_ID }),
      });

      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ConflictException,
      );
      expect(reviewModel.findOne).toHaveBeenCalledWith({
        user: expect.any(Types.ObjectId),
        property: expect.any(Types.ObjectId),
      });
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('scopes the duplicate check to the requesting user and property', async () => {
      await service.create(dto, USER_ID);

      expect(reviewModel.findOne).toHaveBeenCalledWith({
        user: new Types.ObjectId(USER_ID),
        property: new Types.ObjectId(PROPERTY_ID),
      });
    });

    it('allows reviewing a different property for the same user', async () => {
      const OTHER_PROPERTY_ID = '64b64c5f2f1a2b3c4d5e6f76';
      const otherCr = {
        ...confirmedContactRequest,
        property: new Types.ObjectId(OTHER_PROPERTY_ID),
      };
      contactRequestsService.findConfirmedForUser.mockResolvedValue(otherCr);
      propertiesService.findExisting.mockResolvedValue({
        owner: new Types.ObjectId(OWNER_ID),
      });

      await service.create(dto, USER_ID);

      expect(reviewModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          property: new Types.ObjectId(OTHER_PROPERTY_ID),
        }),
      );
    });

    it('rejects invalid IDs', async () => {
      await expect(
        service.create({ ...dto, contactRequestId: 'bad' }, USER_ID),
      ).rejects.toThrow(BadRequestException);
      await expect(service.create(dto, 'bad')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('direct reviews (targetType/targetId)', () => {
    const dto = {
      targetType: 'property' as const,
      targetId: PROPERTY_ID,
      rating: 4,
      comment: 'Decent',
    };

    beforeEach(() => {
      propertiesService.findExisting.mockResolvedValue({
        owner: new Types.ObjectId(OWNER_ID),
      });
      // upsertDirectReview awaits findOne() directly (document, not .lean()),
      // so the default is "no existing review".
      reviewModel.findOne.mockResolvedValue(null);
      reviewModel.create.mockResolvedValue({ _id: REVIEW_ID });
      reviewModel.findById.mockReturnValue(populatedQuery(populatedReview));
    });

    it('creates a property review without a contact request', async () => {
      const result = await service.create(dto, USER_ID);

      expect(reviewModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          user: new Types.ObjectId(USER_ID),
          targetType: 'property',
          targetId: PROPERTY_ID,
          rating: 4,
        }),
      );
      expect(result).toEqual(expectedFrontendReview);
    });

    it('upserts an existing review for the same author and target', async () => {
      const existing = mockReview();
      reviewModel.findOne.mockReturnValue(existing);

      await service.create({ ...dto, rating: 1, comment: 'Changed' }, USER_ID);

      expect(existing.rating).toBe(1);
      expect(existing.comment).toBe('Changed');
      expect(existing.save).toHaveBeenCalled();
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('forbids reviewing your own property', async () => {
      propertiesService.findExisting.mockResolvedValue({
        owner: new Types.ObjectId(USER_ID),
      });

      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(reviewModel.create).not.toHaveBeenCalled();
    });

    it('reviews an owner target via UsersService and forbids self-review', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });

      await service.create(
        { targetType: 'owner', targetId: OWNER_ID, rating: 5 },
        USER_ID,
      );

      expect(usersService.findOne).toHaveBeenCalledWith(OWNER_ID);
      expect(reviewModel.create).toHaveBeenCalledWith(
        expect.objectContaining({ targetType: 'owner', targetId: OWNER_ID }),
      );

      await expect(
        service.create(
          { targetType: 'owner', targetId: USER_ID, rating: 5 },
          USER_ID,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects an unknown target type', async () => {
      await expect(
        service.create(
          { targetType: 'agent', targetId: PROPERTY_ID, rating: 5 } as never,
          USER_ID,
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('requires targetType and targetId when no contactRequestId is given', async () => {
      await expect(
        service.create({ rating: 5, comment: 'x' } as never, USER_ID),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('findByProperty', () => {
    const query = { page: 1, limit: 10, sortOrder: 'desc' as const };

    beforeEach(() => {
      propertiesService.findExisting.mockResolvedValue({ _id: PROPERTY_ID });
      reviewModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedReview]),
      });
      reviewModel.countDocuments.mockResolvedValue(1);
      reviewModel.aggregate.mockResolvedValue([{ avg: 4.5, count: 1 }]);
    });

    it('returns reviews scoped to the property with rating stats', async () => {
      const result = await service.findByProperty(PROPERTY_ID, query);

      expect(reviewModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          targetType: 'property',
          targetId: PROPERTY_ID,
        }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta.avgRating).toBe(4.5);
      expect(result.meta.totalReviews).toBe(1);
    });

    it('returns null avgRating when there are no reviews', async () => {
      reviewModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([]),
      });
      reviewModel.countDocuments.mockResolvedValue(0);
      reviewModel.aggregate.mockResolvedValue([]);

      const result = await service.findByProperty(PROPERTY_ID, query);
      expect(result.meta.avgRating).toBeNull();
      expect(result.meta.totalReviews).toBe(0);
    });

    it('rejects reviews for a soft-deleted property', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(service.findByProperty(PROPERTY_ID, query)).rejects.toThrow(
        NotFoundException,
      );
      expect(reviewModel.find).not.toHaveBeenCalled();
      expect(reviewModel.aggregate).not.toHaveBeenCalled();
    });

    it('rejects unknown properties', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await expect(service.findByProperty(PROPERTY_ID, query)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('lets admins list reviews of a soft-deleted property', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      const result = await service.findByProperty(PROPERTY_ID, query, {
        role: 'admin',
      });

      expect(reviewModel.find).toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
    });

    it('still rejects deleted-property reviews for regular users', async () => {
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.findByProperty(PROPERTY_ID, query, { role: 'user' }),
      ).rejects.toThrow(NotFoundException);
      expect(reviewModel.find).not.toHaveBeenCalled();
    });
  });

  describe('findMy', () => {
    const query = { page: 1, limit: 10, sortOrder: 'desc' as const };

    it('excludes soft-deleted properties for regular users via aggregation', async () => {
      reviewModel.aggregate.mockResolvedValue([
        { data: [populatedReview], total: [{ count: 1 }] },
      ]);

      const result = await service.findMy(USER_ID, query, { role: 'user' });

      const pipeline = reviewModel.aggregate.mock.calls[0][0];
      const serialized = JSON.stringify(pipeline);
      // Scoped to the caller and joined against properties to drop
      // soft-deleted ones before pagination.
      expect(serialized).toContain('"user"');
      expect(serialized).toContain('"properties"');
      expect(serialized).toContain('_property.deletedAt');
      expect(serialized).toContain('"$facet"');
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
      // The regular-user path never touches find/countDocuments.
      expect(reviewModel.find).not.toHaveBeenCalled();
    });

    it('treats a missing role as a regular user (restricted path)', async () => {
      reviewModel.aggregate.mockResolvedValue([
        { data: [], total: [] },
      ]);

      const result = await service.findMy(USER_ID, query);

      expect(reviewModel.aggregate).toHaveBeenCalled();
      expect(result.data).toEqual([]);
      expect(result.meta.total).toBe(0);
    });

    it('lets admins see all their reviews including deleted-property ones', async () => {
      reviewModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedReview]),
      });
      reviewModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMy(USER_ID, query, { role: 'admin' });

      expect(reviewModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ user: new Types.ObjectId(USER_ID) }),
      );
      expect(reviewModel.aggregate).not.toHaveBeenCalled();
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });
  });

  describe('findOne', () => {
    beforeEach(() => {
      propertiesService.findExisting.mockResolvedValue({
        _id: PROPERTY_ID,
      });
    });

    it('returns a populated review', async () => {
      reviewModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReview,
      });
      await expect(service.findOne(REVIEW_ID)).resolves.toEqual(
        expectedFrontendReview,
      );
    });

    it('throws NotFoundException for missing reviews', async () => {
      reviewModel.findById.mockResolvedValue(null);
      await expect(service.findOne(REVIEW_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException when the review property is soft-deleted', async () => {
      reviewModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReview,
      });
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(service.findOne(REVIEW_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('lets admins read a review whose property was soft-deleted', async () => {
      reviewModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReview,
      });
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.findOne(REVIEW_ID, { role: 'admin' }),
      ).resolves.toEqual(expectedFrontendReview);
    });

    it('still hides deleted-property reviews from regular users', async () => {
      reviewModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => populatedReview,
      });
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.findOne(REVIEW_ID, { role: 'user' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('lets the reviewer update rating and comment', async () => {
      const review = mockReview();
      reviewModel.findById.mockResolvedValue(review);
      reviewModel.findById
        .mockReset()
        .mockResolvedValueOnce(review)
        .mockReturnValue(populatedQuery(populatedReview));

      await service.update(
        REVIEW_ID,
        { rating: 3, comment: 'Changed my mind' },
        { id: USER_ID, role: 'user' },
      );

      expect(review.rating).toBe(3);
      expect(review.comment).toBe('Changed my mind');
      expect(review.user).toEqual(new Types.ObjectId(USER_ID));
    });

    it('lets an admin update any review', async () => {
      const review = mockReview();
      reviewModel.findById
        .mockReset()
        .mockResolvedValueOnce(review)
        .mockReturnValue(populatedQuery(populatedReview));

      await service.update(
        REVIEW_ID,
        { rating: 1 },
        { id: OTHER_ID, role: 'admin' },
      );
      expect(review.rating).toBe(1);
    });

    it('forbids unrelated users', async () => {
      reviewModel.findById.mockResolvedValue(mockReview());
      await expect(
        service.update(REVIEW_ID, { rating: 1 }, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('returns 404 for the owner when the property was soft-deleted', async () => {
      reviewModel.findById.mockResolvedValue(mockReview());
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.update(REVIEW_ID, { rating: 5 }, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('returns 404 for any regular user on a deleted-property review', async () => {
      reviewModel.findById.mockResolvedValue(mockReview());
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      // Even a non-owner gets 404 (not 403) — existence is not leaked.
      await expect(
        service.update(REVIEW_ID, { rating: 5 }, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('lets an admin update a review of a soft-deleted property', async () => {
      const review = mockReview();
      reviewModel.findById
        .mockReset()
        .mockResolvedValueOnce(review)
        .mockReturnValue(populatedQuery(populatedReview));
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await service.update(
        REVIEW_ID,
        { rating: 1 },
        { id: OTHER_ID, role: 'admin' },
      );
      expect(review.rating).toBe(1);
      expect(review.save).toHaveBeenCalled();
    });

    it('does not allow changing references', async () => {
      const review = mockReview();
      reviewModel.findById
        .mockReset()
        .mockResolvedValueOnce(review)
        .mockReturnValue(populatedQuery(populatedReview));
      const dto = {
        rating: 5,
        user: OTHER_ID,
        property: OTHER_ID,
        contactRequest: OTHER_ID,
      } as never;

      await service.update(REVIEW_ID, dto, { id: USER_ID, role: 'user' });

      expect(review.user).toEqual(new Types.ObjectId(USER_ID));
      expect(review.property).toEqual(new Types.ObjectId(PROPERTY_ID));
      expect(review.contactRequest).toEqual(
        new Types.ObjectId(CONTACT_REQUEST_ID),
      );
    });
  });

  describe('remove', () => {
    it('lets the reviewer delete their review', async () => {
      const review = mockReview();
      reviewModel.findById.mockResolvedValue(review);

      const result = await service.remove(REVIEW_ID, {
        id: USER_ID,
        role: 'user',
      });

      expect(review.deleteOne).toHaveBeenCalled();
      expect(result).toEqual({ deleted: true });
    });

    it('lets an admin delete any review', async () => {
      const review = mockReview();
      reviewModel.findById.mockResolvedValue(review);

      await service.remove(REVIEW_ID, { id: OTHER_ID, role: 'admin' });
      expect(review.deleteOne).toHaveBeenCalled();
    });

    it('forbids unrelated users', async () => {
      reviewModel.findById.mockResolvedValue(mockReview());
      await expect(
        service.remove(REVIEW_ID, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
      expect(reviewModel.findById).toHaveBeenCalled();
    });

    it('returns 404 for the owner when the property was soft-deleted', async () => {
      const review = mockReview();
      reviewModel.findById.mockResolvedValue(review);
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.remove(REVIEW_ID, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(NotFoundException);
      expect(review.deleteOne).not.toHaveBeenCalled();
    });

    it('returns 404 for any regular user on a deleted-property review', async () => {
      reviewModel.findById.mockResolvedValue(mockReview());
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      await expect(
        service.remove(REVIEW_ID, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('lets an admin delete a review of a soft-deleted property', async () => {
      const review = mockReview();
      reviewModel.findById.mockResolvedValue(review);
      propertiesService.findExisting.mockRejectedValue(
        new NotFoundException('Property not found'),
      );

      const result = await service.remove(REVIEW_ID, {
        id: OTHER_ID,
        role: 'admin',
      });
      expect(review.deleteOne).toHaveBeenCalled();
      expect(result).toEqual({ deleted: true });
    });
  });
});
