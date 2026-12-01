import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { PropertiesController } from './properties.controller.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';
import { PropertiesService } from './properties.service.js';

const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';

describe('PropertiesController', () => {
  let controller: PropertiesController;

  const propertiesService = {
    create: vi.fn(),
    findAll: vi.fn(),
    findMyProperties: vi.fn(),
    findOne: vi.fn(),
    update: vi.fn(),
    markAsRented: vi.fn(),
    setAvailability: vi.fn(),
    confirm: vi.fn(),
    unhide: vi.fn(),
    remove: vi.fn(),
  };

  const ownershipVerification = {
    submitDocuments: vi.fn(),
    listPending: vi.fn(),
    getDocumentUrls: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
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
        {
          provide: OwnershipVerificationService,
          useValue: ownershipVerification,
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

      await controller.create(dto, { images: [], documents: [] }, request);

      expect(propertiesService.create).toHaveBeenCalledWith(
        dto,
        OWNER_ID,
        request.user,
        [],
        [],
      );
    });
  });

  describe('findMy', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'findMy',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('takes the owner id from the JWT user, not from query input', async () => {
      const query = { page: 1, limit: 10, owner: 'attacker-id' } as never;
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.findMy(query, request);

      expect(propertiesService.findMyProperties).toHaveBeenCalledWith(
        query,
        request.user,
      );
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

      await controller.update(VALID_ID, dto, { images: [], documents: [] }, request);

      expect(propertiesService.update).toHaveBeenCalledWith(
        VALID_ID,
        dto,
        request.user,
        [],
        [],
      );
    });
  });

  describe('markAsRented', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'markAsRented',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the id and authenticated user to the service', async () => {
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.markAsRented(VALID_ID, request);

      expect(propertiesService.markAsRented).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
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

  describe('unhide', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'unhide',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the id and authenticated user to the service', async () => {
      const request = { user: { id: 'admin-id', role: 'admin' } };

      await controller.unhide(VALID_ID, request);

      expect(propertiesService.unhide).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
      );
    });
  });

  describe('verification endpoints', () => {
    const request = { user: { id: OWNER_ID, role: 'user' } };
    const adminRequest = { user: { id: 'admin-id', role: 'admin' } };

    it.each([
      'submitVerificationDocuments',
      'listPendingVerifications',
      'getVerificationDocuments',
      'approveVerification',
      'rejectVerification',
    ] as const)('%s is protected by JwtAuthGuard', (method) => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        method,
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('submitVerificationDocuments passes id, files and JWT user', async () => {
      const files = [{ buffer: Buffer.from('x') }] as never;

      await controller.submitVerificationDocuments(VALID_ID, files, request);

      expect(ownershipVerification.submitDocuments).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
        files,
      );
    });

    it('listPendingVerifications passes query and JWT user', async () => {
      const query = { page: 1, limit: 10 } as never;

      await controller.listPendingVerifications(query, adminRequest);

      expect(ownershipVerification.listPending).toHaveBeenCalledWith(
        query,
        adminRequest.user,
      );
    });

    it('getVerificationDocuments passes propertyId and JWT user', async () => {
      await controller.getVerificationDocuments(VALID_ID, adminRequest);

      expect(ownershipVerification.getDocumentUrls).toHaveBeenCalledWith(
        VALID_ID,
        adminRequest.user,
      );
    });

    it('approveVerification passes propertyId and JWT user', async () => {
      await controller.approveVerification(VALID_ID, adminRequest);

      expect(ownershipVerification.approve).toHaveBeenCalledWith(
        VALID_ID,
        adminRequest.user,
      );
    });

    it('rejectVerification passes propertyId, reason and JWT user', async () => {
      const dto = { reason: 'blurry' };

      await controller.rejectVerification(VALID_ID, dto, adminRequest);

      expect(ownershipVerification.reject).toHaveBeenCalledWith(
        VALID_ID,
        adminRequest.user,
        'blurry',
      );
    });
  });

  describe('setAvailability', () => {
    it('is protected by JwtAuthGuard', () => {
      const guards = Reflect.getMetadata(
        GUARDS_METADATA,
        PropertiesController.prototype,
        'setAvailability',
      );
      expect(guards).toContain(JwtAuthGuard);
    });

    it('passes the id, status and authenticated user to the service', async () => {
      const request = { user: { id: OWNER_ID, role: 'user' } };

      await controller.setAvailability(VALID_ID, { status: 'active' } as never, request);

      expect(propertiesService.setAvailability).toHaveBeenCalledWith(
        VALID_ID,
        request.user,
        'active',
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
