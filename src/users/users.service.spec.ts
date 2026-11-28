import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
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
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve(null),
      });

      await expect(service.remove(VALID_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
    it('deletes an existing user successfully', async () => {
      userModel.findByIdAndDelete.mockReturnValue({
        lean: () => Promise.resolve({ _id: VALID_ID }),
      });

      await expect(service.remove(VALID_ID)).resolves.toEqual({
        deleted: true,
      });
    });
  });
});
