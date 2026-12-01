import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { hashPassword } from '../common/utils/password.util.js';
import { User } from './schemas/user.schema.js';
import { Property } from '../properties/schemas/property.schema.js';
import { AssetCleanupService } from '../cloudinary/asset-cleanup.service.js';
import { UsersService } from './users.service.js';

const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';

describe('UsersService', () => {
  let service: UsersService;

  const userModel = {
    create: vi.fn(),
    find: vi.fn(),
    findById: vi.fn(),
    findByIdAndDelete: vi.fn(),
    countDocuments: vi.fn(),
  };

  const propertyModel = {
    find: vi.fn(),
    deleteMany: vi.fn(),
    updateMany: vi.fn(),
  };

  const assetCleanup = {
    recordPendingAssets: vi.fn(),
    deleteAssetsNow: vi.fn(),
  };

  const mockNoProperties = () => {
    propertyModel.find.mockReturnValue({
      lean: () => Promise.resolve([]),
    });
    propertyModel.deleteMany.mockResolvedValue({ deletedCount: 0 });
    propertyModel.updateMany.mockResolvedValue({ modifiedCount: 0 });
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    assetCleanup.recordPendingAssets.mockResolvedValue(undefined);
    assetCleanup.deleteAssetsNow.mockResolvedValue([]);
    mockNoProperties();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: userModel,
        },
        {
          provide: getModelToken(Property.name),
          useValue: propertyModel,
        },
        {
          provide: AssetCleanupService,
          useValue: assetCleanup,
        },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  describe('create', () => {
    it('creates a user and strips the password from the response', async () => {
      userModel.create.mockResolvedValue({
        toObject: () => ({
          _id: VALID_ID,
          name: 'Awa',
          email: 'awa@example.com',
          role: 'user',
          password: 'salt:hash',
        }),
      });

      const result = await service.create({
        name: 'Awa',
        email: 'awa@example.com',
        password: 'password123',
      });

      expect(result).not.toHaveProperty('password');
      expect(result.email).toBe('awa@example.com');
    });

    it('forces role seeker on registration so a smuggled role cannot elevate', async () => {
      userModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, name: 'Awa', email: 'a@b.co' }),
      });

      await service.create({
        name: 'Awa',
        email: 'a@b.co',
        password: 'password123',
        role: 'admin',
      } as never);

      const created = userModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      // Self-service registration always starts as seeker — even an
      // explicit 'owner' choice is ignored; owner access goes through
      // become-owner and admin stays CLI-only.
      expect(created.role).toBe('seeker');
    });

    it('ignores an explicit owner role during registration', async () => {
      userModel.create.mockResolvedValue({
        toObject: () => ({ _id: VALID_ID, name: 'Awa', email: 'a@b.co' }),
      });

      await service.create({
        name: 'Awa',
        email: 'a@b.co',
        password: 'password123',
        role: 'owner',
      });

      const created = userModel.create.mock.calls[0][0] as Record<
        string,
        unknown
      >;
      expect(created.role).toBe('seeker');
    });

    it('throws ConflictException on duplicate email', async () => {
      userModel.create.mockRejectedValue({ code: 11000 });

      await expect(
        service.create({
          name: 'Awa',
          email: 'awa@example.com',
          password: 'password123',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('findAll', () => {
    it('returns paginated users without passwords', async () => {
      const users = [{ _id: VALID_ID, email: 'awa@example.com' }];

      userModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        select: vi.fn().mockReturnThis(),
        lean: () => Promise.resolve(users),
      });
      userModel.countDocuments.mockResolvedValue(1);

      const result = await service.findAll({
        page: 1,
        limit: 10,
        sortOrder: 'desc',
      } as never);

      expect(result.data).toEqual(users);
      expect(result.meta).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(userModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ deletedAt: null }),
      );
    });
  });

  describe('findOne', () => {
    it('rejects invalid MongoDB ids', async () => {
      await expect(service.findOne('not-an-id')).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(userModel.findById).not.toHaveBeenCalled();
    });

    it('throws NotFoundException for a missing user', async () => {
      userModel.findById.mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve(null),
        }),
      });

      await expect(service.findOne(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('returns a user without password', async () => {
      const user = {
        _id: VALID_ID,
        email: 'awa@example.com',
      };

      userModel.findById.mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve(user),
        }),
      });

      await expect(service.findOne(VALID_ID)).resolves.toEqual(user);
    });

    it('throws NotFoundException for a soft-deleted user', async () => {
      userModel.findById.mockReturnValue({
        select: () => ({
          lean: () =>
            Promise.resolve({
              _id: VALID_ID,
              email: `deleted-${VALID_ID}@deleted.local`,
              deletedAt: new Date(),
            }),
        }),
      });

      await expect(service.findOne(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('update', () => {
    it('does not touch the password when updating other fields', async () => {
      const user = {
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({
          _id: VALID_ID,
          name: 'Awa New',
        }),
      };

      userModel.findById.mockResolvedValue(user);

      await service.update(VALID_ID, {
        name: 'Awa New',
      });

      expect(user.set).toHaveBeenCalledWith('name', 'Awa New');

      expect(user.set).not.toHaveBeenCalledWith('password', expect.anything());
    });

    it('ignores a smuggled role field during update', async () => {
      const user = {
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({ _id: VALID_ID, name: 'Awa' }),
      };
      userModel.findById.mockResolvedValue(user);

      await service.update(VALID_ID, {
        name: 'Awa',
        role: 'admin',
      } as never);

      expect(user.set).not.toHaveBeenCalledWith('role', expect.anything());
    });

    it('updates a user and strips the password from the response', async () => {
      const user = {
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({
          _id: VALID_ID,
          name: 'Awa New',
          password: 'salt:hash',
        }),
      };

      userModel.findById.mockResolvedValue(user);

      const result = await service.update(VALID_ID, {
        name: 'Awa New',
      });

      expect(result).not.toHaveProperty('password');
      expect(result.name).toBe('Awa New');
    });

    it('throws NotFoundException when updating a missing user', async () => {
      userModel.findById.mockResolvedValue(null);

      await expect(
        service.update(VALID_ID, {
          name: 'Ghost',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws ConflictException on duplicate email', async () => {
      const user = {
        set: vi.fn(),
        save: vi.fn().mockRejectedValue({ code: 11000 }),
        toObject: () => ({}),
      };

      userModel.findById.mockResolvedValue(user);

      await expect(
        service.update(VALID_ID, {
          email: 'taken@example.com',
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('blocks updates on a deleted user', async () => {
      const user = {
        deletedAt: new Date(),
        set: vi.fn(),
        save: vi.fn(),
      };
      userModel.findById.mockResolvedValue(user);

      await expect(
        service.update(VALID_ID, { name: 'New Name' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(user.set).not.toHaveBeenCalled();
    });

    describe('password changes', () => {
      const PASSWORD = 'oldpassword123';
      let hashedPassword: string;

      const passwordUser = () => ({
        password: hashedPassword,
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({ _id: VALID_ID, name: 'Awa' }),
      });

      const mockFindByIdWithPassword = (doc: unknown) => {
        const query = Object.assign(Promise.resolve(doc), {
          select: vi.fn().mockReturnThis(),
        });
        userModel.findById.mockReturnValue(query);
      };

      beforeEach(async () => {
        hashedPassword = await hashPassword(PASSWORD);
      });

      it('changes the password with the correct current password', async () => {
        const user = passwordUser();
        mockFindByIdWithPassword(user);

        await service.update(VALID_ID, {
          password: 'newpassword123',
          currentPassword: PASSWORD,
        });

        expect(user.set).toHaveBeenCalledWith(
          'password',
          'newpassword123',
        );
        expect(user.set).not.toHaveBeenCalledWith(
          'currentPassword',
          expect.anything(),
        );
      });

      it('rejects when currentPassword is missing', async () => {
        mockFindByIdWithPassword(passwordUser());

        await expect(
          service.update(VALID_ID, { password: 'newpassword123' }),
        ).rejects.toBeInstanceOf(BadRequestException);
      });

      it('rejects an incorrect current password', async () => {
        const user = passwordUser();
        mockFindByIdWithPassword(user);

        await expect(
          service.update(VALID_ID, {
            password: 'newpassword123',
            currentPassword: 'wrongpassword1',
          }),
        ).rejects.toBeInstanceOf(UnauthorizedException);
        expect(user.set).not.toHaveBeenCalledWith(
          'password',
          expect.anything(),
        );
      });

      it('does not require currentPassword for profile updates', async () => {
        const user = passwordUser();
        mockFindByIdWithPassword(user);

        await service.update(VALID_ID, { name: 'Awa New' });

        expect(user.set).toHaveBeenCalledWith('name', 'Awa New');
      });
    });
  });

  describe('becomeOwner', () => {
    const buildUser = (overrides: Record<string, unknown> = {}) => ({
      _id: VALID_ID,
      name: 'Awa',
      email: 'awa@example.com',
      role: 'seeker',
      status: 'active',
      deletedAt: undefined as Date | undefined,
      save: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });

    it('upgrades a seeker to owner', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      const result = await service.becomeOwner(VALID_ID);

      expect(user.role).toBe('owner');
      expect(user.save).toHaveBeenCalledTimes(1);
      expect(result).toEqual({
        id: VALID_ID,
        name: 'Awa',
        email: 'awa@example.com',
        role: 'owner',
        status: 'active',
      });
    });

    it('is idempotent for an existing owner', async () => {
      const user = buildUser({ role: 'owner' });
      userModel.findById.mockResolvedValue(user);

      const result = await service.becomeOwner(VALID_ID);

      expect(user.save).not.toHaveBeenCalled();
      expect(result.role).toBe('owner');
    });

    it('rejects admin accounts', async () => {
      userModel.findById.mockResolvedValue(buildUser({ role: 'admin' }));

      await expect(service.becomeOwner(VALID_ID)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('rejects a suspended account', async () => {
      userModel.findById.mockResolvedValue(
        buildUser({ status: 'suspended' }),
      );

      await expect(service.becomeOwner(VALID_ID)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('throws NotFoundException for a missing or deleted user', async () => {
      userModel.findById.mockResolvedValue(null);
      await expect(service.becomeOwner(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );

      userModel.findById.mockResolvedValue(
        buildUser({ deletedAt: new Date() }),
      );
      await expect(service.becomeOwner(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('updateStatus', () => {
    it('suspends and reactivates a user, normalizing legacy roles', async () => {
      const user = {
        role: 'user',
        status: 'active',
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({ _id: VALID_ID, role: 'user' }),
      };
      userModel.findById.mockResolvedValue(user);

      await service.updateStatus(VALID_ID, 'suspended');

      expect(user.status).toBe('suspended');
      expect(user.role).toBe('seeker');
      expect(user.save).toHaveBeenCalledTimes(1);
    });

    it('throws NotFoundException for a missing user', async () => {
      userModel.findById.mockResolvedValue(null);

      await expect(
        service.updateStatus(VALID_ID, 'suspended'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    const buildUser = (overrides: Record<string, unknown> = {}) => ({
      _id: VALID_ID,
      name: 'Awa Diallo',
      email: 'awa@example.com',
      password: 'salt:hash',
      role: 'user',
      deletedAt: undefined as Date | undefined,
      save: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    });

    it('soft-deletes and anonymizes an existing user', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      const result = await service.remove(VALID_ID);

      expect(result).toEqual({ deleted: true, failedAssetDeletions: [] });
      expect(user.name).toBe('Deleted user');
      expect(user.email).toBe(`deleted-${VALID_ID}@deleted.local`);
      expect(user.password).not.toBe('salt:hash');
      expect(user.password).toMatch(/^[0-9a-f]{64}$/);
      expect(user.deletedAt).toBeInstanceOf(Date);
      expect(user.save).toHaveBeenCalledTimes(1);
      expect(userModel.findByIdAndDelete).not.toHaveBeenCalled();
    });

    it('releases the original email so it can be reused by a new account', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      await service.remove(VALID_ID);

      expect(user.email).not.toBe('awa@example.com');
      expect(user.email).toBe(`deleted-${VALID_ID}@deleted.local`);
      expect(user.deletedAt).toBeInstanceOf(Date);
    });

    it('is idempotent for an already deleted user', async () => {
      const user = buildUser({ deletedAt: new Date() });
      userModel.findById.mockResolvedValue(user);

      const result = await service.remove(VALID_ID);

      expect(result).toEqual({ deleted: true, failedAssetDeletions: [] });
      expect(user.save).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the user does not exist', async () => {
      userModel.findById.mockResolvedValue(null);

      await expect(service.remove(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(propertyModel.find).not.toHaveBeenCalled();
      expect(userModel.findByIdAndDelete).not.toHaveBeenCalled();
    });

    it('soft-deletes an existing user\'s properties and anonymizes the account', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      const result = await service.remove(VALID_ID);

      expect(propertyModel.find).toHaveBeenCalledWith({
        owner: expect.any(Types.ObjectId),
      });
      expect(propertyModel.updateMany).toHaveBeenCalledWith(
        { owner: expect.any(Types.ObjectId), deletedAt: null },
        { $set: { deletedAt: expect.any(Date) } },
      );
      expect(propertyModel.deleteMany).not.toHaveBeenCalled();
      expect(user.save).toHaveBeenCalledTimes(1);
      expect(user.deletedAt).toBeInstanceOf(Date);
      expect(userModel.findByIdAndDelete).not.toHaveBeenCalled();
      expect(result).toEqual({ deleted: true, failedAssetDeletions: [] });
    });

    it('collects assets from previously soft-deleted properties too', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);
      propertyModel.find.mockReturnValue({
        lean: () =>
          Promise.resolve([
            {
              deletedAt: new Date('2026-01-01'),
              images: [{ url: 'u', publicId: 'prop/old-img' }],
              verificationDocuments: [
                { publicId: 'verif/old-doc', resourceType: 'raw' },
              ],
            },
          ]),
      });

      await service.remove(VALID_ID);

      expect(assetCleanup.recordPendingAssets).toHaveBeenCalledWith([
        { publicId: 'prop/old-img', resourceType: 'image' },
        { publicId: 'verif/old-doc', resourceType: 'raw' },
      ]);
      expect(assetCleanup.deleteAssetsNow).toHaveBeenCalledWith([
        { publicId: 'prop/old-img', resourceType: 'image' },
        { publicId: 'verif/old-doc', resourceType: 'raw' },
      ]);
    });

    it('collects assets from active, hidden, rented and deleted properties together', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);
      propertyModel.find.mockReturnValue({
        lean: () =>
          Promise.resolve([
            { images: [{ publicId: 'p/active' }], verificationDocuments: [] },
            { images: [{ publicId: 'p/hidden' }], verificationDocuments: [] },
            { images: [{ publicId: 'p/rented' }], verificationDocuments: [] },
            {
              deletedAt: new Date(),
              images: [{ publicId: 'p/deleted' }],
              verificationDocuments: [],
            },
          ]),
      });

      await service.remove(VALID_ID);

      expect(assetCleanup.recordPendingAssets).toHaveBeenCalledWith([
        { publicId: 'p/active', resourceType: 'image' },
        { publicId: 'p/hidden', resourceType: 'image' },
        { publicId: 'p/rented', resourceType: 'image' },
        { publicId: 'p/deleted', resourceType: 'image' },
      ]);
    });

    it('does not update deletedAt on previously soft-deleted properties', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      await service.remove(VALID_ID);

      const [filter] = propertyModel.updateMany.mock.calls[0] as [
        Record<string, unknown>,
      ];
      // deletedAt: null in the filter means already-deleted properties
      // keep their original deletion timestamp.
      expect(filter.deletedAt).toBeNull();
    });

    it('collects property images and verification documents as cleanup assets', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);
      propertyModel.find.mockReturnValue({
        lean: () =>
          Promise.resolve([
            {
              images: [
                { url: 'u1', publicId: 'prop/img1' },
                { url: 'u2', publicId: 'prop/img2' },
              ],
              verificationDocuments: [
                {
                  publicId: 'verif/doc1',
                  resourceType: 'raw',
                },
                {
                  publicId: 'verif/doc2',
                  resourceType: 'image',
                },
              ],
            },
          ]),
      });

      await service.remove(VALID_ID);

      expect(assetCleanup.recordPendingAssets).toHaveBeenCalledWith([
        { publicId: 'prop/img1', resourceType: 'image' },
        { publicId: 'prop/img2', resourceType: 'image' },
        { publicId: 'verif/doc1', resourceType: 'raw' },
        { publicId: 'verif/doc2', resourceType: 'image' },
      ]);
      expect(assetCleanup.deleteAssetsNow).toHaveBeenCalledWith([
        { publicId: 'prop/img1', resourceType: 'image' },
        { publicId: 'prop/img2', resourceType: 'image' },
        { publicId: 'verif/doc1', resourceType: 'raw' },
        { publicId: 'verif/doc2', resourceType: 'image' },
      ]);
    });

    it('records cleanup assets before soft-deleting properties and anonymizing', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      await service.remove(VALID_ID);

      const recordOrder =
        assetCleanup.recordPendingAssets.mock.invocationCallOrder[0];
      const updateOrder =
        propertyModel.updateMany.mock.invocationCallOrder[0];
      const saveOrder = user.save.mock.invocationCallOrder[0];
      expect(recordOrder).toBeLessThan(updateOrder);
      expect(updateOrder).toBeLessThan(saveOrder);
    });

    it('returns failed asset deletions reported by the cleanup service', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);
      assetCleanup.deleteAssetsNow.mockResolvedValue(['prop/bad']);

      const result = await service.remove(VALID_ID);

      expect(result).toEqual({
        deleted: true,
        failedAssetDeletions: ['prop/bad'],
      });
    });

    it('does not touch another user\'s properties', async () => {
      const user = buildUser();
      userModel.findById.mockResolvedValue(user);

      await service.remove(VALID_ID);

      const [filter] = propertyModel.updateMany.mock.calls[0] as [
        Record<string, unknown>,
      ];
      expect(String((filter.owner as Types.ObjectId).toString())).toBe(
        VALID_ID,
      );
    });

    it('rejects invalid IDs', async () => {
      await expect(service.remove('not-an-id')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(userModel.findById).not.toHaveBeenCalled();
      expect(propertyModel.find).not.toHaveBeenCalled();
    });
  });
});
