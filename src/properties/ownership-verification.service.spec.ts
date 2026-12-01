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
import { Property } from './schemas/property.schema.js';
import { OwnershipVerificationService } from './ownership-verification.service.js';

const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const ADMIN_ID = '64b64c5f2f1a2b3c4d5e6f72';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f73';
const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';

const ownerUser = { id: OWNER_ID, role: ROLES.OWNER };
const adminUser = { id: ADMIN_ID, role: ROLES.ADMIN };
const otherUser = { id: OTHER_ID, role: ROLES.SEEKER };

// PNG magic bytes
const pngBuffer = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
const pdfBuffer = Buffer.from('%PDF-1.4 fake');
const validFile = {
  buffer: pngBuffer,
  mimetype: 'image/png',
  originalname: 'proof.png',
} as Express.Multer.File;
const pdfFile = {
  buffer: pdfBuffer,
  mimetype: 'application/pdf',
  originalname: 'contract.pdf',
} as Express.Multer.File;
const fakeFile = {
  buffer: Buffer.from('not-a-document'),
  mimetype: 'image/png',
  originalname: 'evil.png',
} as Express.Multer.File;

const uploaded = {
  publicId: 'shafaf/verifications/doc1',
  resourceType: 'image',
  format: 'png',
};

describe('OwnershipVerificationService', () => {
  let service: OwnershipVerificationService;

  const propertyModel = {
    findById: vi.fn(),
    find: vi.fn(),
    countDocuments: vi.fn(),
  };

  const cloudinaryService = {
    uploadPrivateDocument: vi.fn(),
    getSignedDocumentUrl: vi.fn(),
    deleteImage: vi.fn(),
  };

  const assetCleanupService = {
    recordPendingAssets: vi.fn(),
  };

  const buildDoc = (overrides: Record<string, unknown> = {}) => ({
    _id: VALID_ID,
    owner: new Types.ObjectId(OWNER_ID),
    status: 'active',
    verificationStatus: 'unsubmitted',
    verificationDocuments: [],
    verificationSubmittedAt: undefined as Date | undefined,
    verificationRejectionReason: undefined as string | undefined,
    verificationReviewedBy: undefined as Types.ObjectId | undefined,
    verificationReviewedAt: undefined as Date | undefined,
    hiddenByVerificationRejection: false,
    save: vi.fn().mockResolvedValue(undefined),
    toObject: vi.fn().mockReturnValue({ _id: VALID_ID }),
    ...overrides,
  });

  const queryChain = () => ({
    sort: vi.fn().mockReturnThis(),
    skip: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(),
    populate: vi.fn().mockReturnThis(),
    lean: vi.fn().mockResolvedValue([]),
  });

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        OwnershipVerificationService,
        {
          provide: getModelToken(Property.name),
          useValue: propertyModel,
        },
        {
          provide: CloudinaryService,
          useValue: cloudinaryService,
        },
        {
          provide: AssetCleanupService,
          useValue: assetCleanupService,
        },
      ],
    }).compile();

    service = module.get<OwnershipVerificationService>(
      OwnershipVerificationService,
    );
  });

  describe('submitDocuments', () => {
    it('lets the owner submit proofs and sets status to pending', async () => {
      const doc = buildDoc();
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.submitDocuments(VALID_ID, ownerUser, [validFile, pdfFile]);

      expect(cloudinaryService.uploadPrivateDocument).toHaveBeenCalledTimes(2);
      expect(doc.verificationStatus).toBe('pending');
      expect(doc.verificationDocuments).toHaveLength(2);
      expect(doc.verificationDocuments[0]).toMatchObject({
        publicId: uploaded.publicId,
        resourceType: 'image',
        format: 'png',
        fileName: 'proof.png',
        mimeType: 'image/png',
      });
      expect(doc.verificationSubmittedAt).toBeInstanceOf(Date);
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('rejects submission for another user\'s property', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc());

      await expect(
        service.submitDocuments(VALID_ID, otherUser, [validFile]),
      ).rejects.toThrow(ForbiddenException);
      expect(cloudinaryService.uploadPrivateDocument).not.toHaveBeenCalled();
    });

    it('rejects submission by admin (owner only)', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc());

      await expect(
        service.submitDocuments(VALID_ID, adminUser, [validFile]),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws NotFoundException for a missing property', async () => {
      propertyModel.findById.mockResolvedValue(null);

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException for an invalid id', async () => {
      await expect(
        service.submitDocuments('bad-id', ownerUser, [validFile]),
      ).rejects.toThrow(BadRequestException);
      expect(propertyModel.findById).not.toHaveBeenCalled();
    });

    it('rejects when verification is already pending', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({ verificationStatus: 'pending' }),
      );

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).rejects.toThrow(ConflictException);
      expect(cloudinaryService.uploadPrivateDocument).not.toHaveBeenCalled();
    });

    it('rejects when verification is already approved', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({ verificationStatus: 'approved' }),
      );

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects an empty file list with 400 and changes nothing', async () => {
      const doc = buildDoc();
      propertyModel.findById.mockResolvedValue(doc);

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, []),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.submitDocuments(
          VALID_ID,
          ownerUser,
          undefined as unknown as Express.Multer.File[],
        ),
      ).rejects.toThrow(BadRequestException);

      expect(cloudinaryService.uploadPrivateDocument).not.toHaveBeenCalled();
      expect(doc.save).not.toHaveBeenCalled();
      expect(doc.verificationStatus).toBe('unsubmitted');
      expect(doc.verificationDocuments).toHaveLength(0);
    });

    it('rejects files with invalid content before reaching Cloudinary', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc());

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [fakeFile]),
      ).rejects.toThrow(BadRequestException);
      expect(cloudinaryService.uploadPrivateDocument).not.toHaveBeenCalled();
    });

    it('cleans up already-uploaded documents when a later file is invalid', async () => {
      propertyModel.findById.mockResolvedValue(buildDoc());
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile, fakeFile]),
      ).rejects.toThrow(BadRequestException);
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        uploaded.publicId,
        'image',
      );
    });

    it('deletes newly uploaded documents when save fails', async () => {
      const doc = buildDoc();
      doc.save.mockRejectedValue(new Error('db failure'));
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).rejects.toThrow('db failure');
      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        uploaded.publicId,
        'image',
      );
    });

    it('deletes previous documents after a successful resubmission', async () => {
      const oldDoc = {
        publicId: 'shafaf/verifications/old',
        resourceType: 'raw',
      };
      const doc = buildDoc({
        verificationStatus: 'rejected',
        verificationDocuments: [oldDoc],
        verificationRejectionReason: 'blurry scan',
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.submitDocuments(VALID_ID, ownerUser, [validFile]);

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith(
        'shafaf/verifications/old',
        'raw',
      );
      expect(doc.verificationStatus).toBe('pending');
      expect(doc.verificationRejectionReason).toBeUndefined();
      expect(doc.verificationReviewedBy).toBeUndefined();
    });

    it('does not fail submission when old document cleanup fails', async () => {
      const doc = buildDoc({
        verificationStatus: 'rejected',
        verificationDocuments: [
          { publicId: 'old', resourceType: 'image' },
        ],
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockRejectedValue(new Error('cloudinary down'));

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).resolves.toBeDefined();
      expect(doc.verificationStatus).toBe('pending');
    });

    it('records a pending cleanup asset when document deletion fails', async () => {
      const doc = buildDoc({
        verificationStatus: 'rejected',
        verificationDocuments: [
          { publicId: 'old', resourceType: 'image' },
        ],
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockRejectedValue(new Error('cloudinary down'));
      assetCleanupService.recordPendingAssets.mockResolvedValue(undefined);

      await service.submitDocuments(VALID_ID, ownerUser, [validFile]);

      expect(assetCleanupService.recordPendingAssets).toHaveBeenCalledWith([
        { publicId: 'old', resourceType: 'image' },
      ]);
    });

    it('does not record a pending asset when document deletion succeeds or returns not found', async () => {
      const doc = buildDoc({
        verificationStatus: 'rejected',
        verificationDocuments: [
          { publicId: 'old', resourceType: 'raw' },
        ],
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: false });

      await service.submitDocuments(VALID_ID, ownerUser, [validFile]);

      expect(cloudinaryService.deleteImage).toHaveBeenCalledWith('old', 'raw');
      expect(assetCleanupService.recordPendingAssets).not.toHaveBeenCalled();
    });

    it('does not fail submission when recording the pending asset fails', async () => {
      const doc = buildDoc({
        verificationStatus: 'rejected',
        verificationDocuments: [
          { publicId: 'old', resourceType: 'image' },
        ],
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockRejectedValue(new Error('cloudinary down'));
      assetCleanupService.recordPendingAssets.mockRejectedValue(
        new Error('mongo down'),
      );

      await expect(
        service.submitDocuments(VALID_ID, ownerUser, [validFile]),
      ).resolves.toBeDefined();
      expect(doc.verificationStatus).toBe('pending');
    });

    it('keeps publication status and rejection hide untouched on resubmission', async () => {
      const doc = buildDoc({
        status: 'hidden',
        hiddenByVerificationRejection: true,
        verificationStatus: 'rejected',
        verificationDocuments: [
          { publicId: 'old', resourceType: 'image' },
        ],
      });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.submitDocuments(VALID_ID, ownerUser, [validFile]);

      expect(doc.verificationStatus).toBe('pending');
      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(true);
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('does not change an active listing status on first submission', async () => {
      const doc = buildDoc({ status: 'active' });
      propertyModel.findById.mockResolvedValue(doc);
      cloudinaryService.uploadPrivateDocument.mockResolvedValue(uploaded);
      cloudinaryService.deleteImage.mockResolvedValue({ deleted: true });

      await service.submitDocuments(VALID_ID, ownerUser, [validFile]);

      expect(doc.status).toBe('active');
      expect(doc.verificationStatus).toBe('pending');
    });
  });

  describe('listPending', () => {
    it('forbids non-admin users', async () => {
      await expect(
        service.listPending({ page: 1, limit: 10 } as never, ownerUser),
      ).rejects.toThrow(ForbiddenException);
      expect(propertyModel.find).not.toHaveBeenCalled();
    });

    it('returns only pending verifications for admin with pagination', async () => {
      const chain = queryChain();
      propertyModel.find.mockReturnValue(chain);
      propertyModel.countDocuments.mockResolvedValue(1);

      const result = await service.listPending(
        { page: 1, limit: 10 } as never,
        adminUser,
      );

      expect(propertyModel.find).toHaveBeenCalledWith(
        expect.objectContaining({
          deletedAt: null,
          $or: [
            { verificationStatus: 'pending' },
            { status: 'pending' },
          ],
        }),
      );
      expect(chain.populate).toHaveBeenCalledWith('owner', 'name');
      expect(chain.sort).toHaveBeenCalledWith({ verificationSubmittedAt: 1 });
      expect(result.meta.total).toBe(1);
    });
  });

  describe('getDocumentUrls', () => {
    it('forbids the owner and any non-admin', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: VALID_ID,
          verificationDocuments: [
            { publicId: 'doc', resourceType: 'raw' },
          ],
        }),
      });

      await expect(
        service.getDocumentUrls(VALID_ID, ownerUser),
      ).rejects.toThrow(ForbiddenException);
      expect(cloudinaryService.getSignedDocumentUrl).not.toHaveBeenCalled();
    });

    it('returns signed URLs without exposing publicIds', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: VALID_ID,
          verificationDocuments: [
            {
              publicId: 'shafaf/verifications/doc1',
              resourceType: 'raw',
              format: 'pdf',
              fileName: 'contract.pdf',
              mimeType: 'application/pdf',
              uploadedAt: new Date('2026-01-01'),
            },
          ],
        }),
      });
      cloudinaryService.getSignedDocumentUrl.mockReturnValue(
        'https://res.cloudinary.com/demo/ authenticated/s--sig--/doc',
      );

      const result = await service.getDocumentUrls(VALID_ID, adminUser);

      expect(cloudinaryService.getSignedDocumentUrl).toHaveBeenCalledWith(
        'shafaf/verifications/doc1',
        'raw',
        'pdf',
      );
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        fileName: 'contract.pdf',
        mimeType: 'application/pdf',
      });
      expect(result[0]).not.toHaveProperty('publicId');
      expect(result[0].url).toContain('s--sig--');
    });

    it('throws NotFoundException for a missing property', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue(null),
      });

      await expect(
        service.getDocumentUrls(VALID_ID, adminUser),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws NotFoundException for a soft-deleted property', async () => {
      propertyModel.findById.mockReturnValue({
        lean: vi.fn().mockResolvedValue({
          _id: VALID_ID,
          deletedAt: new Date(),
          verificationDocuments: [],
        }),
      });

      await expect(
        service.getDocumentUrls(VALID_ID, adminUser),
      ).rejects.toThrow(NotFoundException);
      expect(cloudinaryService.getSignedDocumentUrl).not.toHaveBeenCalled();
    });
  });

  describe('approve', () => {
    it('forbids non-admin users', async () => {
      await expect(service.approve(VALID_ID, ownerUser)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('approves a pending request, records reviewer and reactivates a rejection-hidden listing', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'hidden',
        hiddenByVerificationRejection: true,
        verificationRejectionReason: 'old reason',
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.approve(VALID_ID, adminUser);

      expect(doc.verificationStatus).toBe('approved');
      expect(doc.status).toBe('active');
      expect(doc.hiddenByVerificationRejection).toBe(false);
      expect(doc.verificationReviewedBy).toBeInstanceOf(Types.ObjectId);
      expect(String(doc.verificationReviewedBy)).toBe(ADMIN_ID);
      expect(doc.verificationReviewedAt).toBeInstanceOf(Date);
      expect(doc.verificationRejectionReason).toBeUndefined();
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('does not reactivate a listing hidden for another reason', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'hidden',
        hiddenByVerificationRejection: false,
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.approve(VALID_ID, adminUser);

      expect(doc.verificationStatus).toBe('approved');
      expect(doc.status).toBe('hidden');
    });

    it('does not change a rented listing status on approve', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'rented',
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.approve(VALID_ID, adminUser);

      expect(doc.verificationStatus).toBe('approved');
      expect(doc.status).toBe('rented');
    });

    it('rejects approval when verification is not pending', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({ verificationStatus: 'unsubmitted' }),
      );

      await expect(service.approve(VALID_ID, adminUser)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rejects approval for a soft-deleted property', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({
          verificationStatus: 'pending',
          deletedAt: new Date(),
        }),
      );

      await expect(service.approve(VALID_ID, adminUser)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('reject', () => {
    it('forbids non-admin users', async () => {
      await expect(
        service.reject(VALID_ID, ownerUser, 'reason'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('requires a rejection reason', async () => {
      await expect(
        service.reject(VALID_ID, adminUser, '   '),
      ).rejects.toThrow(BadRequestException);
      expect(propertyModel.findById).not.toHaveBeenCalled();
    });

    it('rejects a pending request, stores reason and hides the listing', async () => {
      const doc = buildDoc({ verificationStatus: 'pending' });
      propertyModel.findById.mockResolvedValue(doc);

      await service.reject(VALID_ID, adminUser, '  blurry documents  ');

      expect(doc.verificationStatus).toBe('rejected');
      expect(doc.verificationRejectionReason).toBe('blurry documents');
      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(true);
      expect(String(doc.verificationReviewedBy)).toBe(ADMIN_ID);
      expect(doc.verificationReviewedAt).toBeInstanceOf(Date);
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('keeps a cron-hidden listing hidden without setting the rejection flag', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'hidden',
        hiddenByVerificationRejection: false,
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.reject(VALID_ID, adminUser, 'insufficient proof');

      expect(doc.verificationStatus).toBe('rejected');
      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(false);
      expect(doc.save).toHaveBeenCalledTimes(1);
    });

    it('preserves the rejection flag when rejecting an already rejection-hidden listing', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'hidden',
        hiddenByVerificationRejection: true,
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.reject(VALID_ID, adminUser, 'still unclear');

      expect(doc.verificationStatus).toBe('rejected');
      expect(doc.status).toBe('hidden');
      expect(doc.hiddenByVerificationRejection).toBe(true);
    });

    it('does not hide a rented listing on reject', async () => {
      const doc = buildDoc({
        verificationStatus: 'pending',
        status: 'rented',
      });
      propertyModel.findById.mockResolvedValue(doc);

      await service.reject(VALID_ID, adminUser, 'invalid proof');

      expect(doc.verificationStatus).toBe('rejected');
      expect(doc.status).toBe('rented');
      expect(doc.hiddenByVerificationRejection).toBe(false);
    });

    it('rejects rejection when verification is not pending', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({ verificationStatus: 'approved' }),
      );

      await expect(
        service.reject(VALID_ID, adminUser, 'reason'),
      ).rejects.toThrow(ConflictException);
    });

    it('rejects review for a soft-deleted property', async () => {
      propertyModel.findById.mockResolvedValue(
        buildDoc({
          verificationStatus: 'pending',
          deletedAt: new Date(),
        }),
      );

      await expect(
        service.reject(VALID_ID, adminUser, 'reason'),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
