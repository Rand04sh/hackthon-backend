import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';
import { ROLES } from '../common/constants/roles.constants.js';

describe('UsersController', () => {
  let controller: UsersController;

  const usersService = {
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();

    controller = new UsersController(usersService as unknown as UsersService);
  });

  const normalUser = {
    id: 'user-1',
    role: ROLES.SEEKER,
  };

  const adminUser = {
    id: 'admin-1',
    role: ROLES.ADMIN,
  };

  describe('findOne', () => {
    it('allows a user to view their own account', () => {
      void controller.findOne('user-1', {
        user: normalUser,
      });

      expect(usersService.findOne).toHaveBeenCalledWith('user-1');
    });

    it('prevents a user from viewing another account', () => {
      expect(() =>
        controller.findOne('user-2', {
          user: normalUser,
        }),
      ).toThrow(ForbiddenException);
    });

    it('allows admin to view another account', () => {
      void controller.findOne('user-2', {
        user: adminUser,
      });

      expect(usersService.findOne).toHaveBeenCalledWith('user-2');
    });
  });

  describe('update', () => {
    it('allows a user to update their own account', () => {
      void controller.update('user-1', { name: 'New Name' }, { user: normalUser });

      expect(usersService.update).toHaveBeenCalled();
    });

    it('allows admin to update another account', () => {
      void controller.update(
        'user-2',
        { name: 'Updated Name' },
        { user: adminUser },
      );

      expect(usersService.update).toHaveBeenCalledWith('user-2', {
        name: 'Updated Name',
      });
    });

    it('prevents a user from updating another account', () => {
      expect(() =>
        controller.update('user-2', { name: 'New Name' }, { user: normalUser }),
      ).toThrow(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('allows a user to delete their own account', () => {
      void controller.remove('user-1', {
        user: normalUser,
      });

      expect(usersService.remove).toHaveBeenCalledWith('user-1');
    });

    it('prevents a user from deleting another account', () => {
      expect(() =>
        controller.remove('user-2', {
          user: normalUser,
        }),
      ).toThrow(ForbiddenException);
    });

    it('allows admin to delete another account', () => {
      void controller.remove('user-2', {
        user: adminUser,
      });

      expect(usersService.remove).toHaveBeenCalledWith('user-2');
    });
  });
});
