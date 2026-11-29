import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { hashPassword } from '../common/utils/password.util.js';
import { User } from './schemas/user.schema.js';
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

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: getModelToken(User.name),
          useValue: userModel,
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

      expect(result).toEqual({ deleted: true });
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

      expect(result).toEqual({ deleted: true });
      expect(user.save).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the user does not exist', async () => {
      userModel.findById.mockResolvedValue(null);

      await expect(service.remove(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects invalid IDs', async () => {
      await expect(service.remove('not-an-id')).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(userModel.findById).not.toHaveBeenCalled();
    });
  });
});
