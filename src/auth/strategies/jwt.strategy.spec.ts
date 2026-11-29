import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { UsersService } from '../../users/users.service.js';
import { JwtPayload, JwtStrategy } from './jwt.strategy.js';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  const usersService = { findOne: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        {
          provide: ConfigService,
          useValue: { getOrThrow: () => 'test-secret' },
        },
        { provide: UsersService, useValue: usersService },
      ],
    }).compile();

    strategy = module.get<JwtStrategy>(JwtStrategy);
  });

  const payload: JwtPayload = {
    sub: 'u1',
    email: 'awa@example.com',
    role: 'user',
  };

  it('returns the user from the database, not the token claims', async () => {
    usersService.findOne.mockResolvedValue({
      _id: 'u1',
      email: 'awa@example.com',
      role: 'admin',
    });

    const result = await strategy.validate({ ...payload, role: 'user' });

    expect(result).toEqual({
      id: 'u1',
      email: 'awa@example.com',
      role: 'admin',
    });
    expect(usersService.findOne).toHaveBeenCalledWith('u1');
  });

  it('returns null when the user no longer exists', async () => {
    usersService.findOne.mockRejectedValue(
      new NotFoundException('User not found'),
    );

    await expect(strategy.validate(payload)).resolves.toBeNull();
  });

  it('propagates infrastructure errors instead of returning null', async () => {
    usersService.findOne.mockRejectedValue(new Error('connection reset'));

    await expect(strategy.validate(payload)).rejects.toThrow(
      'connection reset',
    );
  });

  it('returns null for a soft-deleted user with a valid token', async () => {
    usersService.findOne.mockResolvedValue({
      _id: 'u1',
      email: 'deleted-u1@deleted.local',
      role: 'user',
      deletedAt: new Date(),
    });

    await expect(strategy.validate(payload)).resolves.toBeNull();
  });
});
