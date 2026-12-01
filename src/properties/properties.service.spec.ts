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
import { AssetCleanupService } from '../cloudinary/asset-cleanup.service.js';
import { CloudinaryService } from '../cloudinary/cloudinary.service.js';
import { ROLES } from '../common/constants/roles.constants.js';
import { UsersService } from '../users/users.service.js';
import { Property } from './schemas/property.schema.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';
import { PropertiesService } from './properties.service.js';

const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';
const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f72';
const REPORT_ID_FOR_FENCE = '64b64c5f2f1a2b3c4d5e6f99';

const createDto = {
  title: 'سكن طلابي مفروش',
  propertyType: 'student' as const,
  listingType: 'rent' as const,
  neighborhood: 'الزقزقانية' as const,
  price: 75000,
};

describe('PropertiesService', () => {
  let service: PropertiesService;

  const propertyModel = {
    create: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    updateOne: vi.fn(),
    countDocuments: vi.fn(),
  };

  const usersService = {
    findOne: vi.fn(),
  };

  const cloudinaryService = {
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
  };

  const assetCleanupService = {
    recordPendingAssets: vi.fn(),
    deleteAssetsNow: vi.fn(),
  };

  const ownershipVerification = {
    uploadDocuments: vi.fn(),
    deleteDocumentsQuietlyPublic: vi.fn(),
  };

  const queryChain = () => {
    const chain = {
      sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      populate: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([]),
    };
    return chain;
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PropertiesService,
        {
          provide: getModelToken(Property.name),
          useValue: propertyModel,
        },
        {
          provide: UsersService,
          useValue: usersService,
        },
        {
          provide: CloudinaryService,
          useValue: cloudinaryService,
        },
        {
          provide: AssetCleanupService,
          useValue: assetCleanupService,
        },
        {
          provide: OwnershipVerificationService,
          useValue: ownershipVerification,
        },
      ],
    }).compile();

    service = module.get<PropertiesService>(PropertiesService);
  });

  const ownerActor = { id: OWNER_ID, role: ROLES.OWNER };

  describe('create', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };

    it('creates a property owned by the requesting user', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, ...createDto, owner: OWNER_ID }),
      });

      const result = await service.create(createDto, OWNER_ID, ownerUser);

      expect(usersService.findOne).toHaveBeenCalledWith(OWNER_ID);
      expect(propertyModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          owner: expect.any(Types.ObjectId),
          status: 'active',
        }),
      );
      expect(result.id).toBe(VALID_ID);
    });

    it('publishes immediately without waiting for admin review', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(createDto, OWNER_ID, ownerUser);

      const payload = propertyModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(payload.status).toBe('active');
      expect(payload).not.toHaveProperty('verificationStatus');
    });

    it('keeps ownership verification independent from publication', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });
      ownershipVerification.uploadDocuments.mockResolvedValue([
        { publicId: 'doc1', resourceType: 'image' },
      ]);

      await service.create(createDto, OWNER_ID, ownerUser, [], [
        { originalname: 'proof.png' } as Express.Multer.File,
      ]);

      const payload = propertyModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(payload.status).toBe('active');
      expect(payload.verificationStatus).toBe('pending');
    });

    it('rejects when the owner does not exist', async () => {
      usersService.findOne.mockRejectedValue(
        new NotFoundException('User not found'),
      );

      await expect(
        service.create(createDto, OWNER_ID, ownerUser),
      ).rejects.toThrow(NotFoundException);
      expect(propertyModel.create).not.toHaveBeenCalled();
    });

    it('ignores client-supplied owner, status and lastConfirmedAt', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      const maliciousDto = {
        ...createDto,
        owner: OTHER_ID,
        status: 'hidden',
        lastConfirmedAt: new Date(0),
      } as never;

      await service.create(maliciousDto, OWNER_ID, ownerUser);

      const payload = propertyModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(payload.owner).toBeInstanceOf(Types.ObjectId);
      expect(String(payload.owner)).toBe(OWNER_ID);
      expect(payload.status).toBe('active');
      expect(payload).not.toHaveProperty('lastConfirmedAt');
    });

    it('rejects creation by a non-owner non-admin user', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });

      await expect(
        service.create(createDto, OWNER_ID, {
          id: OWNER_ID,
          role: ROLES.SEEKER,
        }),
      ).rejects.toThrow(ForbiddenException);
      expect(propertyModel.create).not.toHaveBeenCalled();
    });

    it('persists area and floor from the DTO', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(
        { ...createDto, area: 120, floor: 2 },
        OWNER_ID,
        ownerUser,
      );

      const payload = propertyModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(payload.area).toBe(120);
      expect(payload.floor).toBe(2);
    });
  });

  describe('findAll', () => {
    it('returns paginated data and meta', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(1);

      const result = await service.findAll({ page: 1, limit: 10 } as never);

      expect(result.data).toEqual([]);
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
    });

    it('applies minPrice and maxPrice to the filter', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        minPrice: 1000,
        maxPrice: 5000,
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          price: { $gte: 1000, $lte: 5000 },
        }),
      );
    });

    it('always restricts the public list to active, non-deleted properties', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({ page: 1, limit: 10 } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active', deletedAt: null }),
      );
    });

    it('ignores client attempts to filter hidden or rented properties', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        status: 'hidden',
        filters: { status: 'rented', neighborhood: 'الزقزقانية' },
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'active',
          neighborhood: 'الزقزقانية',
        }),
      );
    });

    it('applies propertyType from a direct query param', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        propertyType: 'student',
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'active',
          propertyType: 'student',
        }),
      );
    });

    it('applies neighborhood from a direct query param', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        neighborhood: 'الدعتور',
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'active',
          neighborhood: 'الدعتور',
        }),
      );
    });

    it('combines propertyType, neighborhood and price range filters', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        propertyType: 'family',
        neighborhood: 'الزقزقانية',
        minPrice: 100000,
        maxPrice: 500000,
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith({
        status: 'active',
        deletedAt: null,
        propertyType: 'family',
        neighborhood: 'الزقزقانية',
        price: { $gte: 100000, $lte: 500000 },
      });
    });

    it('ignores filter fields outside the whitelist', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        filters: {
          owner: '64b64c5f2f1a2b3c4d5e6f71',
          status: 'rented',
          '$where': 'malicious',
        },
      } as never);

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(filter).toEqual({ status: 'active', deletedAt: null });
    });

    it('strips verification internals from public list results', async () => {
      const chain = queryChain();
      chain.lean.mockResolvedValue([
        {
          _id: VALID_ID,
          status: 'active',
          verificationStatus: 'approved',
          verificationDocuments: [{ publicId: 'secret-doc' }],
          verificationRejectionReason: 'admin note',
          verificationReviewedBy: OTHER_ID,
          verificationReviewedAt: new Date(),
          hiddenByVerificationRejection: true,
        },
      ]);
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(1);

      const result = await service.findAll({ page: 1, limit: 10 } as never);

      const item = result.data[0] as unknown as Record<string, unknown>;
      expect(item.verificationStatus).toBe('approved');
      expect(item).not.toHaveProperty('verificationDocuments');
      expect(item).not.toHaveProperty('verificationRejectionReason');
      expect(item).not.toHaveProperty('verificationReviewedBy');
      expect(item).not.toHaveProperty('verificationReviewedAt');
      expect(item).not.toHaveProperty('hiddenByVerificationRejection');
    });

    it('populates only the owner name, not sensitive fields', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({ page: 1, limit: 10 } as never);

      expect(chain.populate).toHaveBeenCalledWith('owner', 'name');
    });

    it('applies text search and sorting', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        search: 'studio',
        sortBy: 'price',
        sortOrder: 'desc',
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'active',
          $or: expect.arrayContaining([
            expect.objectContaining({ title: expect.any(Object) }),
            expect.objectContaining({ description: expect.any(Object) }),
          ]),
        }),
      );
      expect(chain.sort).toHaveBeenCalledWith({ price: -1 });
    });
  });

  describe('findMyProperties', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const otherUser = { id: OTHER_ID, role: ROLES.SEEKER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    it('returns only properties owned by the given user, with no status filter', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(3);

      const result = await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        ownerUser,
      );

      expect(propertyModel.find).toHaveBeenCalledWith({
        owner: expect.any(Types.ObjectId),
        deletedAt: null,
      });
      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(String(filter.owner)).toBe(OWNER_ID);
      expect(filter).not.toHaveProperty('status');
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 3,
        totalPages: 1,
      });
    });

    it('scopes results to a different owner when a different user asks', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        otherUser,
      );

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(String(filter.owner)).toBe(OTHER_ID);
    });

    it('sorts by newest first by default', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        ownerUser,
      );

      expect(chain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    });

    it('honours explicit sort and property filters', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findMyProperties(
        {
          page: 1,
          limit: 10,
          propertyType: 'family',
          neighborhood: 'الدعتور',
          minPrice: 1000,
          maxPrice: 9000,
          sortBy: 'price',
          sortOrder: 'asc',
        } as never,
        ownerUser,
      );

      expect(propertyModel.find).toHaveBeenCalledWith({
        propertyType: 'family',
        neighborhood: 'الدعتور',
        price: { $gte: 1000, $lte: 9000 },
        owner: expect.any(Types.ObjectId),
        deletedAt: null,
      });
      expect(chain.sort).toHaveBeenCalledWith({ price: 1 });
    });

    it('paginates using page and limit', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(25);

      const result = await service.findMyProperties(
        { page: 3, limit: 10 } as never,
        ownerUser,
      );

      expect(chain.skip).toHaveBeenCalledWith(20);
      expect(chain.limit).toHaveBeenCalledWith(10);
      expect(result.meta).toEqual({
        page: 3,
        limit: 10,
        total: 25,
        totalPages: 3,
      });
    });

    it('populates only the owner name', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        ownerUser,
      );

      expect(chain.populate).toHaveBeenCalledWith('owner', 'name');
    });

    it('keeps verification details visible to the owner in findMyProperties', async () => {
      const chain = queryChain();
      chain.lean.mockResolvedValue([
        {
          _id: VALID_ID,
          status: 'hidden',
          verificationStatus: 'rejected',
          verificationRejectionReason: 'blurry scan',
          verificationDocuments: [{ publicId: 'own-doc' }],
        },
      ]);
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        ownerUser,
      );

      const item = result.data[0] as unknown as Record<string, unknown>;
      expect(item.verificationStatus).toBe('rejected');
      expect(item.rejectionReason).toBe('blurry scan');
    });

    it('lets admins list every property without an owner filter', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findMyProperties(
        { page: 1, limit: 10 } as never,
        adminUser,
      );

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(filter).not.toHaveProperty('owner');
      expect(filter.deletedAt).toBeNull();
    });

    it('rejects an invalid owner id', async () => {
      await expect(
        service.findMyProperties(
          { page: 1, limit: 10 } as never,
          { id: 'bad-id', role: ROLES.OWNER },
        ),
      ).rejects.toThrow(BadRequestException);
      expect(propertyModel.find).not.toHaveBeenCalled();
    });
  });

  describe('findOne', () => {
    const mockFindByIdLean = (result: unknown) => {
      propertyModel.findById.mockReturnValue({
        populate: vi
          .fn()
          .mockReturnValue({ lean: vi.fn().mockResolvedValue(result) }),
      });
    };

    it('returns an active property', async () => {
      mockFindByIdLean({ _id: VALID_ID, status: 'active', title: 'Ad' });

      const result = await service.findOne(VALID_ID);

      expect(result).toMatchObject({ id: VALID_ID, status: 'active' });
    });

    it('throws NotFoundException when the property does not exist', async () => {
      mockFindByIdLean(null);

      await expect(service.findOne(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException for a hidden property', async () => {
      mockFindByIdLean({ _id: VALID_ID, status: 'hidden' });

      await expect(service.findOne(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException for a rented property', async () => {
      mockFindByIdLean({ _id: VALID_ID, status: 'rented' });

      await expect(service.findOne(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('strips verification internals from the public single-property response', async () => {
      mockFindByIdLean({
        _id: VALID_ID,
        status: 'active',
        verificationDocuments: [{ publicId: 'secret-doc' }],
        verificationRejectionReason: 'admin note',
        verificationReviewedBy: OTHER_ID,
        verificationReviewedAt: new Date(),
        hiddenByVerificationRejection: true,
      });

      const result = (await service.findOne(VALID_ID)) as unknown as Record<
        string,
        unknown
      >;

      expect(result).not.toHaveProperty('verificationDocuments');
      expect(result).not.toHaveProperty('verificationRejectionReason');
      expect(result).not.toHaveProperty('verificationReviewedBy');
      expect(result).not.toHaveProperty('verificationReviewedAt');
      expect(result).not.toHaveProperty('hiddenByVerificationRejection');
    });

    it('throws NotFoundException for a deleted property', async () => {
      mockFindByIdLean({
        _id: VALID_ID,
        status: 'active',
        deletedAt: new Date(),
      });

      await expect(service.findOne(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('populates only the owner name', async () => {
      const populate = vi.fn().mockReturnValue({
        lean: vi.fn().mockResolvedValue({ _id: VALID_ID, status: 'active' }),
      });
      propertyModel.findById.mockReturnValue({ populate });

      await service.findOne(VALID_ID);

      expect(populate).toHaveBeenCalledWith('owner', 'name');
    });

    it('throws BadRequestException for an invalid id', async () => {
      await expect(service.findOne('not-an-id')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('findExisting', () => {
    it('returns a property regardless of status', async () => {
      const hidden = {
        _id: VALID_ID,
        status: 'hidden',
        deletedAt: undefined,
      };
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue(hidden),
      });

      await expect(service.findExisting(VALID_ID)).resolves.toEqual(hidden);
    });

    it('throws NotFoundException for a soft-deleted property', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: VALID_ID,
          status: 'active',
          deletedAt: new Date(),
        }),
      });

      await expect(service.findExisting(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException when the property does not exist', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      });

      await expect(service.findExisting(VALID_ID)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    const buildDoc = (owner: string) => ({
      owner: new Types.ObjectId(owner),
      set: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
      deleteOne: vi.fn().mockResolvedValue(undefined),
    });

    it('lets the owner update their property', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { title: 'New title' }, ownerUser);

      expect(propertyModel.findById).toHaveBeenCalledWith(VALID_ID);
      expect(doc.set).toHaveBeenCalledWith('title', 'New title');
      // 'title' plus the always-applied server-controlled 'city'.
      expect(doc.set).toHaveBeenCalledTimes(2);
    });

    it('lets the owner update a hidden or rented property', async () => {
      const doc = { ...buildDoc(OWNER_ID), status: 'hidden' };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { price: 80000 }, ownerUser);

      expect(doc.set).toHaveBeenCalledWith('price', 80000);
    });

    it('ignores client attempts to change owner, status or lastConfirmedAt', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      const maliciousDto = {
        title: 'New title',
        owner: OTHER_ID,
        status: 'active',
        lastConfirmedAt: new Date(0),
        deletedAt: null,
      } as never;

      await service.update(VALID_ID, maliciousDto, ownerUser);

      expect(doc.set).toHaveBeenCalledWith('title', 'New title');
      expect(doc.set).toHaveBeenCalledTimes(2);
      expect(doc.set).not.toHaveBeenCalledWith('owner', expect.anything());
      expect(doc.set).not.toHaveBeenCalledWith('status', expect.anything());
      expect(doc.set).not.toHaveBeenCalledWith(
        'lastConfirmedAt',
        expect.anything(),
      );
    });

    it('ignores client attempts to forge verification fields', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      const maliciousDto = {
        title: 'New title',
        verificationStatus: 'approved',
        verificationDocuments: [{ publicId: 'fake' }],
        verificationReviewedBy: OTHER_ID,
      } as never;

      await service.update(VALID_ID, maliciousDto, ownerUser);

      expect(doc.set).toHaveBeenCalledWith('title', 'New title');
      expect(doc.set).toHaveBeenCalledTimes(2);
      expect(doc.set).not.toHaveBeenCalledWith(
        'verificationStatus',
        expect.anything(),
      );
      expect(doc.set).not.toHaveBeenCalledWith(
        'verificationDocuments',
        expect.anything(),
      );
      expect(doc.set).not.toHaveBeenCalledWith(
        'verificationReviewedBy',
        expect.anything(),
      );
    });

    it('lets an admin update any property', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc(OWNER_ID));

      await service.update(VALID_ID, { title: 'New title' }, adminUser);

      expect(propertyModel.findById).toHaveBeenCalledWith(VALID_ID);
    });

    it('keeps the current publication status on content edits', async () => {
      const doc = { ...buildDoc(OWNER_ID), status: 'active' };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { title: 'New title' }, ownerUser);

      expect(doc.status).toBe('active');
    });

    it('keeps an unavailable listing paused on content edits', async () => {
      const doc = { ...buildDoc(OWNER_ID), status: 'unavailable' };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { title: 'New title' }, ownerUser);

      expect(doc.status).toBe('unavailable');
    });

    it('does not un-hide a rejection-hidden listing on document resubmission', async () => {
      const doc = {
        ...buildDoc(OWNER_ID),
        status: 'hidden',
        hiddenByVerificationRejection: true,
        verificationStatus: 'rejected',
      };
      propertyModel.findById.mockResolvedValue(doc);
      ownershipVerification.uploadDocuments.mockResolvedValue([
        { publicId: 'doc1', resourceType: 'image' },
      ]);

      await service.update(VALID_ID, {}, ownerUser, [], [
        { originalname: 'proof.png' } as Express.Multer.File,
      ]);

      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(true);
    });

    it('blocks updates on a soft-deleted property', async () => {
      const doc = { ...buildDoc(OWNER_ID), deletedAt: new Date() };
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.update(VALID_ID, { title: 'New title' }, ownerUser),
      ).rejects.toThrow(NotFoundException);
      expect(doc.set).not.toHaveBeenCalled();
    });

    it('persists area and floor updates', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(
        VALID_ID,
        { area: 95, floor: -1 },
        ownerUser,
      );

      expect(doc.set).toHaveBeenCalledWith('area', 95);
      expect(doc.set).toHaveBeenCalledWith('floor', -1);
    });

    it('leaves area and floor untouched when omitted', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { title: 'New title' }, ownerUser);

      expect(doc.set).not.toHaveBeenCalledWith('area', expect.anything());
      expect(doc.set).not.toHaveBeenCalledWith('floor', expect.anything());
    });

    it('forbids a non-owner non-admin', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc(OWNER_ID));

      await expect(
        service.update(VALID_ID, { title: 'New title' }, {
          id: OTHER_ID,
          role: ROLES.SEEKER,
        }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('markAsRented', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    const buildDoc = (status: string) => ({
      owner: new Types.ObjectId(OWNER_ID),
      status,
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi.fn().mockReturnValue({ _id: VALID_ID, status: 'rented' }),
      set: vi.fn(),
      deleteOne: vi.fn(),
    });

    it('marks an active property as rented', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);

      await service.markAsRented(VALID_ID, ownerUser);

      expect(doc.status).toBe('rented');
      expect(doc.save).toHaveBeenCalledTimes(1);
      expect(doc.set).not.toHaveBeenCalled();
    });

    it('lets an admin mark any active property as rented', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);

      await service.markAsRented(VALID_ID, adminUser);

      expect(doc.status).toBe('rented');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects an already rented property with Conflict', async () => {
      const doc = buildDoc('rented');
      propertyModel.findById.mockResolvedValue(doc);

      await expect(service.markAsRented(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('rented');
    });

    it('rejects a hidden property with Conflict', async () => {
      const doc = buildDoc('hidden');
      propertyModel.findById.mockResolvedValue(doc);

      await expect(service.markAsRented(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('hidden');
    });

    it('throws NotFoundException when the property does not exist', async () => {
      propertyModel.findById.mockResolvedValue(null);

      await expect(service.markAsRented(VALID_ID, ownerUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('forbids a non-owner non-admin', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc('active'));

      await expect(
        service.markAsRented(VALID_ID, { id: OTHER_ID, role: ROLES.SEEKER }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws BadRequestException for an invalid id', async () => {
      await expect(
        service.markAsRented('not-an-id', ownerUser),
      ).rejects.toThrow(BadRequestException);
      expect(propertyModel.findById).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    const buildDoc = (owner: string, status = 'active') => ({
      _id: new Types.ObjectId(VALID_ID),
      owner: new Types.ObjectId(owner),
      status,
      deletedAt: undefined as Date | undefined,
      deleteOne: vi.fn().mockResolvedValue(undefined),
    });

    it('lets the owner soft-delete their property', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });

      const result = await service.remove(VALID_ID, ownerUser);

      expect(propertyModel.findOneAndUpdate).toHaveBeenCalledWith(
        { _id: doc._id, deletedAt: null },
        { $set: { deletedAt: expect.any(Date) } },
      );
      expect(doc.deleteOne).not.toHaveBeenCalled();
      expect(result).toEqual({ deleted: true });
    });

    it('lets the owner delete a hidden or rented property', async () => {
      const doc = buildDoc(OWNER_ID, 'hidden');
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });

      await service.remove(VALID_ID, ownerUser);

      expect(propertyModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('lets an admin delete any property', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });

      await service.remove(VALID_ID, adminUser);

      expect(propertyModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('is idempotent for an already deleted property', async () => {
      const doc = { ...buildDoc(OWNER_ID), deletedAt: new Date() };
      propertyModel.findById.mockResolvedValue(doc);

      const result = await service.remove(VALID_ID, ownerUser);

      expect(propertyModel.findOneAndUpdate).not.toHaveBeenCalled();
      expect(result).toEqual({ deleted: true });
    });

    it('forbids a non-owner non-admin and does not delete', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.remove(VALID_ID, { id: OTHER_ID, role: ROLES.SEEKER }),
      ).rejects.toThrow(ForbiddenException);
      expect(propertyModel.findOneAndUpdate).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the property does not exist', async () => {
      propertyModel.findById.mockResolvedValue(null);

      await expect(service.remove(VALID_ID, ownerUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws BadRequestException for an invalid id', async () => {
      await expect(service.remove('not-an-id', ownerUser)).rejects.toThrow(
        BadRequestException,
      );
      expect(propertyModel.findById).not.toHaveBeenCalled();
    });

    it('adds fencing conditions to the delete update when a fence is given', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });
      const fence = {
        reportId: REPORT_ID_FOR_FENCE,
        propertyId: VALID_ID,
        token: new Types.ObjectId(),
      };

      await service.remove(VALID_ID, adminUser, fence);

      const [filter] = propertyModel.findOneAndUpdate.mock.calls[0];
      expect(filter[`reportClaims.${REPORT_ID_FOR_FENCE}.token`]).toEqual(
        fence.token,
      );
      expect(filter[`reportClaims.${REPORT_ID_FOR_FENCE}.until`]).toEqual({
        $gt: expect.any(Date),
      });
    });

    it('throws ConflictException when the fenced delete matches nothing and property is not deleted', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById
        .mockResolvedValueOnce(doc)
        .mockResolvedValue({ ...doc, deletedAt: undefined });
      propertyModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(
        service.remove(VALID_ID, adminUser, {
          reportId: REPORT_ID_FOR_FENCE,
          propertyId: VALID_ID,
          token: new Types.ObjectId(),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('treats a raced delete as idempotent even with a fence', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById
        .mockResolvedValueOnce(doc)
        .mockResolvedValue({ ...doc, deletedAt: new Date() });
      propertyModel.findOneAndUpdate.mockResolvedValue(null);

      const result = await service.remove(VALID_ID, adminUser, {
        reportId: REPORT_ID_FOR_FENCE,
        propertyId: VALID_ID,
        token: new Types.ObjectId(),
      });

      expect(result).toEqual({ deleted: true });
    });

    it('records and deletes images and verification documents on delete', async () => {
      const doc = {
        ...buildDoc(OWNER_ID),
        images: [
          { url: 'https://x/1.jpg', publicId: 'shafaf/properties/1' },
          { url: 'https://x/2.jpg', publicId: 'shafaf/properties/2' },
        ],
        verificationDocuments: [
          {
            publicId: 'shafaf/verifications/d1',
            resourceType: 'raw',
            uploadedAt: new Date(),
          },
        ],
      };
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });
      assetCleanupService.recordPendingAssets.mockResolvedValue(undefined);
      assetCleanupService.deleteAssetsNow.mockResolvedValue([]);

      const result = await service.remove(VALID_ID, ownerUser);

      const expectedAssets = [
        { publicId: 'shafaf/properties/1', resourceType: 'image' },
        { publicId: 'shafaf/properties/2', resourceType: 'image' },
        { publicId: 'shafaf/verifications/d1', resourceType: 'raw' },
      ];
      expect(assetCleanupService.recordPendingAssets).toHaveBeenCalledWith(
        expectedAssets,
      );
      expect(assetCleanupService.deleteAssetsNow).toHaveBeenCalledWith(
        expectedAssets,
      );
      expect(result).toEqual({ deleted: true });
    });

    it('keeps the soft delete successful when asset cleanup fails', async () => {
      const doc = {
        ...buildDoc(OWNER_ID),
        images: [{ url: 'https://x/1.jpg', publicId: 'img-1' }],
      };
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });
      assetCleanupService.recordPendingAssets.mockRejectedValue(
        new Error('mongo down'),
      );
      assetCleanupService.deleteAssetsNow.mockRejectedValue(
        new Error('cleanup down'),
      );

      const result = await service.remove(VALID_ID, ownerUser);

      expect(result).toEqual({ deleted: true });
      expect(propertyModel.findOneAndUpdate).toHaveBeenCalled();
    });

    it('still deletes when some assets fail and reports them pending', async () => {
      const doc = {
        ...buildDoc(OWNER_ID),
        images: [
          { url: 'https://x/1.jpg', publicId: 'img-ok' },
          { url: 'https://x/2.jpg', publicId: 'img-fail' },
        ],
      };
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });
      assetCleanupService.recordPendingAssets.mockResolvedValue(undefined);
      assetCleanupService.deleteAssetsNow.mockResolvedValue(['img-fail']);

      const result = await service.remove(VALID_ID, ownerUser);

      expect(result).toEqual({ deleted: true });
      expect(assetCleanupService.deleteAssetsNow).toHaveBeenCalled();
    });

    it('does not touch asset cleanup for an already deleted property', async () => {
      const doc = {
        ...buildDoc(OWNER_ID),
        deletedAt: new Date(),
        images: [{ url: 'https://x/1.jpg', publicId: 'img-1' }],
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.remove(VALID_ID, ownerUser);

      expect(assetCleanupService.recordPendingAssets).not.toHaveBeenCalled();
      expect(assetCleanupService.deleteAssetsNow).not.toHaveBeenCalled();
    });

    it('skips asset cleanup entirely when the property has no assets', async () => {
      const doc = buildDoc(OWNER_ID);
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });

      await service.remove(VALID_ID, ownerUser);

      expect(assetCleanupService.recordPendingAssets).not.toHaveBeenCalled();
      expect(assetCleanupService.deleteAssetsNow).not.toHaveBeenCalled();
    });
  });

  describe('report claim mirror', () => {
    const REPORT_ID = REPORT_ID_FOR_FENCE;
    const token = new Types.ObjectId();
    const until = new Date(Date.now() + 60_000);

    it('syncReportClaim only writes when the slot is free or already ours', async () => {
      propertyModel.updateOne.mockResolvedValue({ matchedCount: 1 });

      const result = await service.syncReportClaim(
        VALID_ID,
        REPORT_ID,
        token,
        until,
      );

      expect(result).toBe(true);
      const [filter, update] = propertyModel.updateOne.mock.calls[0];
      expect(filter.$or).toEqual([
        { [`reportClaims.${REPORT_ID}`]: { $exists: false } },
        { [`reportClaims.${REPORT_ID}.token`]: token },
        { [`reportClaims.${REPORT_ID}.until`]: { $lt: expect.any(Date) } },
      ]);
      expect(update.$set[`reportClaims.${REPORT_ID}`]).toEqual({
        token,
        until,
      });
    });

    it('syncReportClaim returns false when another token owns the slot', async () => {
      propertyModel.updateOne.mockResolvedValue({ matchedCount: 0 });

      const result = await service.syncReportClaim(
        VALID_ID,
        REPORT_ID,
        token,
        until,
      );

      expect(result).toBe(false);
    });

    it('clearReportClaim only removes the mirror when it holds our token', async () => {
      propertyModel.updateOne.mockResolvedValue({ modifiedCount: 1 });

      await service.clearReportClaim(VALID_ID, REPORT_ID, token);

      expect(propertyModel.updateOne).toHaveBeenCalledWith(
        {
          _id: VALID_ID,
          [`reportClaims.${REPORT_ID}.token`]: token,
        },
        { $unset: { [`reportClaims.${REPORT_ID}`]: 1 } },
      );
    });
  });

  describe('confirm', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    const buildDoc = (status: string) => ({
      owner: new Types.ObjectId(OWNER_ID),
      status,
      lastConfirmedAt: new Date('2020-01-01'),
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi.fn().mockReturnValue({ _id: VALID_ID, status: 'active' }),
      set: vi.fn(),
      deleteOne: vi.fn(),
    });

    it('confirms an active property and refreshes lastConfirmedAt', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);

      await service.confirm(VALID_ID, ownerUser);

      expect(doc.lastConfirmedAt.getTime()).toBeGreaterThan(
        new Date('2020-01-01').getTime(),
      );
      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('brings a hidden property back to active', async () => {
      const doc = buildDoc('hidden');
      propertyModel.findById.mockResolvedValue(doc);

      await service.confirm(VALID_ID, ownerUser);

      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('lets an admin confirm any property', async () => {
      const doc = buildDoc('hidden');
      propertyModel.findById.mockResolvedValue(doc);

      await service.confirm(VALID_ID, adminUser);

      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('throws NotFoundException when the property does not exist', async () => {
      propertyModel.findById.mockResolvedValue(null);

      await expect(service.confirm(VALID_ID, ownerUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('forbids a non-owner non-admin', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc('active'));

      await expect(
        service.confirm(VALID_ID, { id: OTHER_ID, role: ROLES.SEEKER }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('rejects confirming a rented property', async () => {
      const doc = buildDoc('rented');
      propertyModel.findById.mockResolvedValue(doc);

      await expect(service.confirm(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('rented');
    });

    it('rejects confirming a property hidden by a report', async () => {
      const doc = { ...buildDoc('hidden'), hiddenByReport: true };
      propertyModel.findById.mockResolvedValue(doc);
      const previousConfirmedAt = doc.lastConfirmedAt;

      await expect(service.confirm(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('hidden');
      expect(doc.lastConfirmedAt).toBe(previousConfirmedAt);
    });

    it('still confirms a property hidden by the cron (no report flag)', async () => {
      const doc = { ...buildDoc('hidden'), hiddenByReport: false };
      propertyModel.findById.mockResolvedValue(doc);

      await service.confirm(VALID_ID, ownerUser);

      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects confirming a property hidden by verification rejection', async () => {
      const doc = {
        ...buildDoc('hidden'),
        hiddenByReport: false,
        hiddenByVerificationRejection: true,
      };
      propertyModel.findById.mockResolvedValue(doc);
      const previousConfirmedAt = doc.lastConfirmedAt;

      await expect(service.confirm(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(true);
      expect(doc.lastConfirmedAt).toBe(previousConfirmedAt);
    });

    it('rejects confirming a verification-rejected listing without the hide flag', async () => {
      const doc = {
        ...buildDoc('unavailable'),
        hiddenByReport: false,
        hiddenByVerificationRejection: false,
        verificationStatus: 'rejected',
      };
      propertyModel.findById.mockResolvedValue(doc);

      await expect(service.confirm(VALID_ID, ownerUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('unavailable');
    });

    it('rejects confirming a verification-rejected property for admins too', async () => {
      const doc = {
        ...buildDoc('hidden'),
        hiddenByVerificationRejection: true,
      };
      propertyModel.findById.mockResolvedValue(doc);

      await expect(service.confirm(VALID_ID, adminUser)).rejects.toThrow(
        ConflictException,
      );
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('still confirms a hidden property without the rejection flag', async () => {
      const doc = {
        ...buildDoc('hidden'),
        hiddenByReport: false,
        hiddenByVerificationRejection: false,
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.confirm(VALID_ID, ownerUser);

      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });
  });

  describe('setAvailability', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };

    const buildDoc = (extra: Record<string, unknown> = {}) => ({
      owner: new Types.ObjectId(OWNER_ID),
      status: 'unavailable',
      verificationStatus: 'unsubmitted',
      hiddenByReport: false,
      hiddenByVerificationRejection: false,
      deletedAt: null,
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi
        .fn()
        .mockReturnValue({ _id: VALID_ID, status: 'active' }),
      ...extra,
    });

    it('republishes an unavailable listing immediately as active', async () => {
      const doc = buildDoc({ status: 'unavailable' });
      propertyModel.findById.mockResolvedValue(doc);

      const result = await service.setAvailability(
        VALID_ID,
        ownerUser,
        'active',
      );

      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
      expect(result.id).toBe(VALID_ID);
    });

    it('does not wait for ownership verification to republish', async () => {
      const doc = buildDoc({
        status: 'unavailable',
        verificationStatus: 'pending',
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.setAvailability(VALID_ID, ownerUser, 'active');

      expect(doc.status).toBe('active');
      expect(doc.verificationStatus).toBe('pending');
    });

    it('is a no-op when the listing is already active', async () => {
      const doc = buildDoc({ status: 'active' });
      propertyModel.findById.mockResolvedValue(doc);

      await service.setAvailability(VALID_ID, ownerUser, 'active');

      expect(doc.save).not.toHaveBeenCalled();
    });

    it('pauses an active listing as unavailable', async () => {
      const doc = buildDoc({ status: 'active' });
      propertyModel.findById.mockResolvedValue(doc);

      await service.setAvailability(VALID_ID, ownerUser, 'unavailable');

      expect(doc.status).toBe('unavailable');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects republishing a verification-rejected listing', async () => {
      const doc = buildDoc({
        status: 'hidden',
        verificationStatus: 'rejected',
      });
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.setAvailability(VALID_ID, ownerUser, 'active'),
      ).rejects.toThrow(ConflictException);
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('hidden');
    });

    it('rejects republishing a rejection-hidden listing even if verification was resubmitted', async () => {
      const doc = buildDoc({
        status: 'hidden',
        verificationStatus: 'pending',
        hiddenByVerificationRejection: true,
      });
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.setAvailability(VALID_ID, ownerUser, 'active'),
      ).rejects.toThrow(ConflictException);
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('hidden');
    });

    it('rejects republishing a report-hidden listing', async () => {
      const doc = buildDoc({ status: 'hidden', hiddenByReport: true });
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.setAvailability(VALID_ID, ownerUser, 'active'),
      ).rejects.toThrow(ConflictException);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('rejects republishing a rented listing', async () => {
      const doc = buildDoc({ status: 'rented' });
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.setAvailability(VALID_ID, ownerUser, 'active'),
      ).rejects.toThrow(ConflictException);
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.status).toBe('rented');
    });

    it('lets an admin republish another owner listing', async () => {
      const doc = buildDoc({ status: 'unavailable' });
      propertyModel.findById.mockResolvedValue(doc);

      await service.setAvailability(VALID_ID, adminUser, 'active');

      expect(doc.status).toBe('active');
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects republishing a soft-deleted listing', async () => {
      const doc = buildDoc({ deletedAt: new Date() });
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.setAvailability(VALID_ID, ownerUser, 'active'),
      ).rejects.toThrow(NotFoundException);
    });

    it('forbids a non-owner non-admin', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc());

      await expect(
        service.setAvailability(VALID_ID, {
          id: OTHER_ID,
          role: ROLES.SEEKER,
        }, 'active'),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('hideAsAdmin', () => {
    const buildDoc = (status: string, extra: Record<string, unknown> = {}) => ({
      _id: new Types.ObjectId(VALID_ID),
      owner: new Types.ObjectId(OWNER_ID),
      status,
      deletedAt: undefined as Date | undefined,
      hiddenByReport: false,
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi.fn().mockReturnValue({ _id: VALID_ID, status }),
      ...extra,
    });

    it('hides an active property and sets hiddenByReport when requested', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, status: 'hidden' }),
      });

      await service.hideAsAdmin(VALID_ID, true);

      expect(propertyModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: expect.anything(),
          status: 'active',
          deletedAt: null,
        }),
        { $set: { status: 'hidden', hiddenByReport: true } },
        { new: true },
      );
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('hides without the flag when not requested', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, status: 'hidden' }),
      });

      await service.hideAsAdmin(VALID_ID);

      expect(propertyModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'active' }),
        { $set: { status: 'hidden' } },
        { new: true },
      );
    });

    it('adds fencing conditions to the hide update when a fence is given', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, status: 'hidden' }),
      });
      const fence = {
        reportId: REPORT_ID_FOR_FENCE,
        propertyId: VALID_ID,
        token: new Types.ObjectId(),
      };

      await service.hideAsAdmin(VALID_ID, true, fence);

      const [filter] = propertyModel.findOneAndUpdate.mock.calls[0];
      expect(filter[`reportClaims.${REPORT_ID_FOR_FENCE}.token`]).toEqual(
        fence.token,
      );
      expect(filter[`reportClaims.${REPORT_ID_FOR_FENCE}.until`]).toEqual({
        $gt: expect.any(Date),
      });
    });

    it('throws ConflictException when the fenced hide update matches nothing', async () => {
      const doc = buildDoc('active');
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(
        service.hideAsAdmin(VALID_ID, true, {
          reportId: REPORT_ID_FOR_FENCE,
          propertyId: VALID_ID,
          token: new Types.ObjectId(),
        }),
      ).rejects.toThrow(ConflictException);
    });

    it('does not set the flag on an already-hidden property', async () => {
      const doc = buildDoc('hidden');
      propertyModel.findById.mockResolvedValue(doc);

      await service.hideAsAdmin(VALID_ID, true);

      expect(doc.hiddenByReport).toBe(false);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('leaves a rented property untouched', async () => {
      const doc = buildDoc('rented');
      propertyModel.findById.mockResolvedValue(doc);

      await service.hideAsAdmin(VALID_ID, true);

      expect(doc.status).toBe('rented');
      expect(doc.hiddenByReport).toBe(false);
      expect(doc.save).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for a deleted property', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc('active', { deletedAt: new Date() }),
      );

      await expect(service.hideAsAdmin(VALID_ID, true)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('unhide', () => {
    const adminUser = { id: OTHER_ID, role: ROLES.ADMIN };
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };

    const buildDoc = (status: string, extra: Record<string, unknown> = {}) => ({
      owner: new Types.ObjectId(OWNER_ID),
      status,
      deletedAt: undefined as Date | undefined,
      hiddenByReport: true,
      save: vi.fn().mockResolvedValue(undefined),
      toObject: vi.fn().mockReturnValue({ _id: VALID_ID, status: 'active' }),
      ...extra,
    });

    it('restores a report-hidden property to active for an admin', async () => {
      const doc = buildDoc('hidden');
      propertyModel.findById.mockResolvedValue(doc);

      await service.unhide(VALID_ID, adminUser);

      expect(doc.status).toBe('active');
      expect(doc.hiddenByReport).toBe(false);
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('forbids the owner and any non-admin', async () => {
      await expect(service.unhide(VALID_ID, ownerUser)).rejects.toThrow(
        ForbiddenException,
      );
      expect(propertyModel.findById).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for a missing property', async () => {
      propertyModel.findById.mockResolvedValue(null);

      await expect(service.unhide(VALID_ID, adminUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws NotFoundException for a deleted property', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc('hidden', { deletedAt: new Date() }),
      );

      await expect(service.unhide(VALID_ID, adminUser)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('conflicts when the property was not hidden by a report', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc('hidden', { hiddenByReport: false }),
      );

      await expect(service.unhide(VALID_ID, adminUser)).rejects.toThrow(
        ConflictException,
      );
    });

    it('conflicts on an active or rented property', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc('active'));
      await expect(service.unhide(VALID_ID, adminUser)).rejects.toThrow(
        ConflictException,
      );

      propertyModel.findById.mockResolvedValue(buildDoc('rented'));
      await expect(service.unhide(VALID_ID, adminUser)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('images', () => {
    // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const file = { buffer: pngBuffer } as Express.Multer.File;
    const fakeFile = { buffer: Buffer.from('not-an-image') } as Express.Multer.File;
    const uploaded = {
      secureUrl: 'https://res.cloudinary.com/demo/image/upload/v1/shafaf/properties/1.jpg',
      publicId: 'shafaf/properties/1',
    };
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };

    it('uploads images on create and stores url + publicId', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(createDto, OWNER_ID, ownerActor, [file]);

      expect(cloudinaryService.uploadImage).toHaveBeenCalledWith(file.buffer);
      expect(propertyModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          images: [
            { url: uploaded.secureUrl, publicId: uploaded.publicId },
          ],
        }),
      );
    });

    it('deletes uploaded images when property creation fails', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });
      propertyModel.create.mockRejectedValue(new Error('db failure'));

      await expect(
        service.create(createDto, OWNER_ID, ownerActor, [file]),
      ).rejects.toThrow('db failure');
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        uploaded.publicId,
      );
    });

    it('replaces images on update and deletes the old ones after save', async () => {
      const oldImage = { url: 'old-url', publicId: 'old-id' };
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [oldImage],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.update(VALID_ID, {} as never, ownerUser, [file]);

      expect(doc.set).toHaveBeenCalledWith('images', [
        { url: uploaded.secureUrl, publicId: uploaded.publicId },
      ]);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('old-id');
    });

    it('records a pending cleanup asset when old-image deletion fails on update', async () => {
      const oldImage = { url: 'old-url', publicId: 'old-id' };
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [oldImage],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockRejectedValue(new Error('cloudinary down'));
      assetCleanupService.recordPendingAssets.mockResolvedValue(undefined);

      const result = await service.update(VALID_ID, {} as never, ownerUser, [
        file,
      ]);

      expect(result.id).toBe(VALID_ID);
      expect(assetCleanupService.recordPendingAssets).toHaveBeenCalledWith([
        { publicId: 'old-id', resourceType: 'image' },
      ]);
    });

    it('does not record a pending asset when deletion returns not found', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [{ url: 'u', publicId: 'pid' }],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      // deleteImage resolves {deleted:false} for 'not found' — not a failure.
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: false });

      await service.update(VALID_ID, {} as never, ownerUser, [file]);

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('pid');
      expect(assetCleanupService.recordPendingAssets).not.toHaveBeenCalled();
    });

    it('does not record a pending asset when deletion succeeds', async () => {
      const oldImage = { url: 'old-url', publicId: 'old-id' };
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [oldImage],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.update(VALID_ID, {} as never, ownerUser, [file]);

      expect(assetCleanupService.recordPendingAssets).not.toHaveBeenCalled();
    });

    it('keeps the update successful when recording the pending asset fails', async () => {
      const oldImage = { url: 'old-url', publicId: 'old-id' };
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [oldImage],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockRejectedValue(new Error('cloudinary down'));
      assetCleanupService.recordPendingAssets.mockRejectedValue(
        new Error('mongo down'),
      );

      const result = await service.update(VALID_ID, {} as never, ownerUser, [
        file,
      ]);

      expect(result.id).toBe(VALID_ID);
    });

    it('keeps old images when update has no new files', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [{ url: 'u', publicId: 'pid' }],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { title: 'x' }, ownerUser);

      expect(cloudinaryService.uploadImage).not.toHaveBeenCalled();
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalled();
      expect(doc.set).not.toHaveBeenCalledWith('images', expect.anything());
    });

    it('rejects files with invalid image content before reaching Cloudinary', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });

      await expect(
        service.create(createDto, OWNER_ID, ownerActor, [fakeFile]),
      ).rejects.toThrow(BadRequestException);
      expect(cloudinaryService.uploadImage).not.toHaveBeenCalled();
      expect(propertyModel.create).not.toHaveBeenCalled();
    });

    it('accepts buffers with valid image signatures', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });
      const jpegFile = {
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]),
      } as Express.Multer.File;

      await service.create(createDto, OWNER_ID, ownerActor, [jpegFile]);

      expect(cloudinaryService.uploadImage).toHaveBeenCalledWith(
        jpegFile.buffer,
      );
    });

    it('deletes newly uploaded images when update save fails', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [{ url: 'old', publicId: 'old-id' }],
        set: vi.fn(),
        save: vi.fn().mockRejectedValue(new Error('save failed')),
        toObject: vi.fn(),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await expect(
        service.update(VALID_ID, {} as never, ownerUser, [file]),
      ).rejects.toThrow('save failed');

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        uploaded.publicId,
      );
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalledWith('old-id');
    });

    it('clears all images when clearImages is true and no files sent', async () => {
      const oldImages = [{ url: 'old', publicId: 'old-id' }];
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: oldImages,
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID, images: [] }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.update(
        VALID_ID,
        { clearImages: true },
        ownerUser,
      );

      expect(doc.set).toHaveBeenCalledWith('images', []);
      expect(cloudinaryService.uploadImage).not.toHaveBeenCalled();
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('old-id');
    });

    it('new uploads take precedence over clearImages', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [{ url: 'old', publicId: 'old-id' }],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadImage.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.update(
        VALID_ID,
        { clearImages: true },
        ownerUser,
        [file],
      );

      expect(doc.set).toHaveBeenCalledWith('images', [
        { url: uploaded.secureUrl, publicId: uploaded.publicId },
      ]);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('old-id');
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalledWith(
        uploaded.publicId,
      );
    });

    it('does not clear images when clearImages is false', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        images: [{ url: 'u', publicId: 'pid' }],
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(VALID_ID, { clearImages: false }, ownerUser);

      expect(doc.set).not.toHaveBeenCalledWith('images', expect.anything());
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalled();
    });

    it('routes image cleanup through the asset-cleanup service on soft delete', async () => {
      const doc = {
        _id: new Types.ObjectId(VALID_ID),
        owner: new Types.ObjectId(OWNER_ID),
        status: 'active',
        deletedAt: undefined as Date | undefined,
        images: [{ url: 'u', publicId: 'pid-1' }],
        deleteOne: vi.fn(),
      };
      propertyModel.findById.mockResolvedValue(doc);
      propertyModel.findOneAndUpdate.mockResolvedValue({ _id: VALID_ID });
      assetCleanupService.recordPendingAssets.mockResolvedValue(undefined);
      assetCleanupService.deleteAssetsNow.mockResolvedValue([]);

      const result = await service.remove(VALID_ID, ownerUser);

      expect(result).toEqual({ deleted: true });
      expect(doc.deleteOne).not.toHaveBeenCalled();
      // Cloudinary assets go through AssetCleanupService (with pending-asset
      // tracking), never a bare deleteImage call.
      expect(cloudinaryService.deleteImage).not.toHaveBeenCalled();
      expect(assetCleanupService.deleteAssetsNow).toHaveBeenCalledWith([
        { publicId: 'pid-1', resourceType: 'image' },
      ]);
    });
  });

  describe('amenity fields', () => {
    const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };

    it('creates a property with all three amenities', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(
        {
          ...createDto,
          solarPower: true,
          nearUniversity: true,
          nearTransportation: false,
        },
        OWNER_ID,
        ownerActor,
      );

      expect(propertyModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          features: expect.objectContaining({
            solarPower: true,
            nearUniversity: true,
            nearTransportation: false,
          }),
          hasSolarPower: true,
          nearUniversity: true,
          nearTransportation: false,
        }),
      );
    });

    it('creates a property without amenities (schema defaults apply)', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(createDto, OWNER_ID, ownerActor);

      const payload = propertyModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      // All feature flags default to false and the legacy flat booleans
      // are kept in sync with them.
      expect(payload.features).toEqual({
        solarPower: false,
        furnished: false,
        elevator: false,
        nearUniversity: false,
        nearTransportation: false,
        transportProvided: false,
        internet: false,
      });
      expect(payload.hasSolarPower).toBe(false);
      expect(payload.nearUniversity).toBe(false);
      expect(payload.nearTransportation).toBe(false);
    });

    it('creates a property honoring the legacy hasSolarPower alias', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(
        { ...createDto, hasSolarPower: true },
        OWNER_ID,
        ownerActor,
      );

      expect(propertyModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          features: expect.objectContaining({ solarPower: true }),
          hasSolarPower: true,
        }),
      );
    });

    it('prefers the canonical solarPower field over the hasSolarPower alias on create', async () => {
      usersService.findOne.mockResolvedValue({ _id: OWNER_ID });
      propertyModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID }),
      });

      await service.create(
        { ...createDto, solarPower: true, hasSolarPower: false },
        OWNER_ID,
        ownerActor,
      );

      expect(propertyModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          features: expect.objectContaining({ solarPower: true }),
          hasSolarPower: true,
        }),
      );
    });

    it('applies the hasSolarPower alias on partial update without touching other features', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        features: {
          solarPower: false,
          nearUniversity: true,
          nearTransportation: true,
        },
        hasSolarPower: false,
        nearUniversity: true,
        nearTransportation: true,
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(
        VALID_ID,
        { hasSolarPower: true },
        ownerUser,
      );

      expect(doc.set).toHaveBeenCalledWith('features', {
        solarPower: true,
        nearUniversity: true,
        nearTransportation: true,
      });
      expect(doc.set).toHaveBeenCalledWith('hasSolarPower', true);
      expect(doc.set).toHaveBeenCalledWith('nearUniversity', true);
      expect(doc.set).toHaveBeenCalledWith('nearTransportation', true);
    });

    it('updates a single amenity and syncs the legacy flat booleans', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        features: {
          solarPower: false,
          nearUniversity: true,
          nearTransportation: true,
        },
        hasSolarPower: false,
        nearUniversity: true,
        nearTransportation: true,
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(
        VALID_ID,
        { solarPower: true },
        ownerUser,
      );

      // Feature flags merge into the features subdocument; the three
      // legacy flat booleans are rewritten from the merged result.
      expect(doc.set).toHaveBeenCalledWith('features', {
        solarPower: true,
        nearUniversity: true,
        nearTransportation: true,
      });
      expect(doc.set).toHaveBeenCalledWith('hasSolarPower', true);
      expect(doc.set).toHaveBeenCalledWith('nearUniversity', true);
      expect(doc.set).toHaveBeenCalledWith('nearTransportation', true);
    });

    it('rejects internal fields even if smuggled into the update DTO', async () => {
      const doc = {
        owner: new Types.ObjectId(OWNER_ID),
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
      };
      propertyModel.findById.mockResolvedValue(doc);

      await service.update(
        VALID_ID,
        {
          hasSolarPower: true,
          status: 'rented',
          owner: OTHER_ID,
          deletedAt: new Date(),
        } as never,
        ownerUser,
      );

      expect(doc.set).toHaveBeenCalledWith('hasSolarPower', true);
      expect(doc.set).not.toHaveBeenCalledWith('status', expect.anything());
      expect(doc.set).not.toHaveBeenCalledWith('owner', expect.anything());
      expect(doc.set).not.toHaveBeenCalledWith('deletedAt', expect.anything());
    });

    // Query params map onto feature keys; each required feature becomes an
    // $or across the new `features.*` path and the legacy flat boolean.
    const FEATURE_FILTER_CASES = [
      ['hasSolarPower', 'solarPower', 'hasSolarPower'],
      ['nearUniversity', 'nearUniversity', 'nearUniversity'],
      ['nearTransportation', 'nearTransportation', 'nearTransportation'],
    ] as const;

    it.each(FEATURE_FILTER_CASES)(
      'filters %s=true across features.* and the legacy field',
      async (param, featureKey, legacyField) => {
        const chain = queryChain();
        propertyModel.find.mockReturnValue(chain);
        propertyModel.countDocuments.mockResolvedValue(0);

        await service.findAll({
          page: 1,
          limit: 10,
          [param]: true,
        } as never);

        expect(propertyModel.find).toHaveBeenCalledWith(
          expect.objectContaining({
            status: 'active',
            deletedAt: null,
            $and: [
              {
                $or: [
                  { [`features.${featureKey}`]: true },
                  { [legacyField]: true },
                ],
              },
            ],
          }),
        );
      },
    );

    it.each(FEATURE_FILTER_CASES)(
      'filters %s=false matching explicit false/missing on both shapes',
      async (param, featureKey, legacyField) => {
        const chain = queryChain();
        propertyModel.find.mockReturnValue(chain);
        propertyModel.countDocuments.mockResolvedValue(0);

        await service.findAll({ page: 1, limit: 10, [param]: false } as never);

        // "Does not have feature X": false or missing on either the
        // features subdocument or the legacy flat field; excludes null
        // and any non-boolean value.
        expect(propertyModel.find).toHaveBeenCalledWith(
          expect.objectContaining({
            $and: [
              {
                $or: [
                  { [`features.${featureKey}`]: false },
                  { [`features.${featureKey}`]: { $exists: false } },
                  { [legacyField]: false },
                  { [legacyField]: { $exists: false } },
                ],
              },
            ],
          }),
        );
      },
    );

    it('combines multiple amenity filters with existing filters', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        propertyType: 'student',
        neighborhood: 'الزقزقانية',
        minPrice: 1000,
        hasSolarPower: true,
        nearUniversity: true,
        nearTransportation: false,
      } as never);

      expect(propertyModel.find).toHaveBeenCalledWith({
        status: 'active',
        deletedAt: null,
        propertyType: 'student',
        neighborhood: 'الزقزقانية',
        price: { $gte: 1000 },
        $and: [
          {
            $or: [
              { 'features.solarPower': true },
              { hasSolarPower: true },
            ],
          },
          {
            $or: [
              { 'features.nearUniversity': true },
              { nearUniversity: true },
            ],
          },
          {
            $or: [
              { 'features.nearTransportation': false },
              { 'features.nearTransportation': { $exists: false } },
              { nearTransportation: false },
              { nearTransportation: { $exists: false } },
            ],
          },
        ],
      });
    });

    it('combines two false amenity filters into separate $and clauses', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        hasSolarPower: false,
        nearTransportation: false,
      } as never);

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(filter.$and).toEqual([
        {
          $or: [
            { 'features.solarPower': false },
            { 'features.solarPower': { $exists: false } },
            { hasSolarPower: false },
            { hasSolarPower: { $exists: false } },
          ],
        },
        {
          $or: [
            { 'features.nearTransportation': false },
            { 'features.nearTransportation': { $exists: false } },
            { nearTransportation: false },
            { nearTransportation: { $exists: false } },
          ],
        },
      ]);
    });

    it('ignores the removed hasWellWater query param entirely', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      // Even if a caller bypasses DTO validation, the field is not in
      // AMENITY_FILTER_FIELDS so it never reaches the Mongo filter.
      await service.findAll({
        page: 1,
        limit: 10,
        hasWellWater: true,
      } as never);

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(filter).toEqual({ status: 'active', deletedAt: null });
    });

    it('does not leak amenity filters into the filters object whitelist', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(0);

      await service.findAll({
        page: 1,
        limit: 10,
        filters: { hasSolarPower: true, status: 'rented' },
      } as never);

      const filter = propertyModel.find.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      // filters{} whitelist only allows propertyType/neighborhood — the
      // smuggled amenity key must not reach the query.
      expect(filter).toEqual({ status: 'active', deletedAt: null });
    });
  });
});
