import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PropertiesController } from './properties.controller.js';
import { PropertiesService } from './properties.service.js';

const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';

describe('PropertiesController', () => {
  let controller: PropertiesController;

  const propertiesService = {
    create: vi.fn(),
    findAll: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    confirm: vi.fn(),
    remove: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [PropertiesController],
      providers: [
        {
          provide: PropertiesService,
          useValue: propertiesService,
        },
      ],
    }).compile();

    controller = module.get<PropertiesController>(PropertiesController);
  });

  describe('create', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'create',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the authenticated user id as owner, not request body data', async () => {
      const dto = { title: 'test' } as never;
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.create(dto, [], request);

      expect(propertiesService.create).toHaveBeenCalledWith(dto, OWNER_ID, []);
    });
  });

  describe('update', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'update',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the authenticated user to the service for ownership checks', async () => {
      const dto = { title: 'test' } as never;
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.update(VALID_ID, dto, [], request);

      expect(propertiesService.update).toHaveBeenCalledWith(
        VALID_ID,
        dto,
        request.user,
        [],
      );
    });
  });

  describe('confirm', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'confirm',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the id and authenticated user to the service', async () => {
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.confirm(VALID_ID, request);

      expect(propertiesService.confirm).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
      );
    });
  });

  describe('remove', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'remove',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the authenticated user to the service for ownership checks', async () => {
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.remove(VALID_ID, request);

      expect(propertiesService.remove).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
      );
    });
  });
});
