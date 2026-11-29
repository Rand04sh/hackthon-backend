import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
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
  };

  const propertyModel = {
    find: vi.fn(),
    deleteMany: vi.fn(),
  };

  const assetCleanup = {
    recordPendingAssets: vi.fn(),
    deleteAssetsNow: vi.fn(),
  };

  const mockUserExists = () => {
    userModel.findById.mockReturnValue({
      lean: () => Promise.resolve({ _id: VALID_ID }),
    });
  };

  const mockNoProperties = () => {
    propertyModel.find.mockReturnValue({
      lean: () => Promise.resolve([]),
    });
    propertyModel.deleteMany.mockResolvedValue({ deletedCount: 0 });
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    assetCleanup.recordPendingAssets.mockResolvedValue(undefined);
    assetCleanup.deleteAssetsNow.mockResolvedValue([]);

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
    it('returns all users without passwords', async () => {
      const users = [{ _id: VALID_ID, email: 'awa@example.com' }];

      userModel.find.mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve(users),
        }),
      });

      await expect(service.findAll()).resolves.toEqual(users);
      expect(userModel.find).toHaveBeenCalledWith();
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
  });

  describe('remove', () => {
    it('throws NotFoundException when the user does not exist', async () => {
      userModel.findById.mockReturnValue({
        lean: () => Promise.resolve(null),
      });

      await expect(service.remove(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(propertyModel.find).not.toHaveBeenCalled();
      expect(userModel.findByIdAndDelete).not.toHaveBeenCalled();
    });

    it('deletes an existing user and their properties', async () => {
      mockUserExists();
      mockNoProperties();
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
      });

      const result = await service.remove(VALID_ID);

      expect(propertyModel.find).toHaveBeenCalledWith({
        owner: expect.any(Types.ObjectId),
      });
      expect(propertyModel.deleteMany).toHaveBeenCalledWith({
        owner: expect.any(Types.ObjectId),
      });
      expect(userModel.findByIdAndDelete).toHaveBeenCalledWith(VALID_ID);
      expect(result).toEqual({ deleted: true, failedAssetDeletions: [] });
    });

    it('collects property images and verification documents as cleanup assets', async () => {
      mockUserExists();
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
      propertyModel.deleteMany.mockResolvedValue({ deletedCount: 1 });
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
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

    it('records cleanup assets before deleting properties and the user', async () => {
      mockUserExists();
      mockNoProperties();
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
      });

      await service.remove(VALID_ID);

      const recordOrder =
        assetCleanup.recordPendingAssets.mock.invocationCallOrder[0];
      const deleteManyOrder =
        propertyModel.deleteMany.mock.invocationCallOrder[0];
      const deleteUserOrder =
        userModel.findByIdAndDelete.mock.invocationCallOrder[0];
      expect(recordOrder).toBeLessThan(deleteManyOrder);
      expect(deleteManyOrder).toBeLessThan(deleteUserOrder);
    });

    it('returns failed asset deletions reported by the cleanup service', async () => {
      mockUserExists();
      mockNoProperties();
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
      });
      assetCleanup.deleteAssetsNow.mockResolvedValue(['prop/bad']);

      const result = await service.remove(VALID_ID);

      expect(result).toEqual({
        deleted: true,
        failedAssetDeletions: ['prop/bad'],
      });
    });

    it('does not touch another user\'s properties', async () => {
      mockUserExists();
      mockNoProperties();
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
      });

      await service.remove(VALID_ID);

      const [filter] = propertyModel.deleteMany.mock.calls[0] as [
        Record<string, unknown>,
      ];
      expect(String((filter.owner as Types.ObjectId).toString())).toBe(
        VALID_ID,
      );
    });

    it('rejects invalid MongoDB ids', async () => {
      await expect(service.remove('not-an-id')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(propertyModel.find).not.toHaveBeenCalled();
    });
  });
});
