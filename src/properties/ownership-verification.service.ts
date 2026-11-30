import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssetCleanupService } from '../cloudinary/asset-cleanup.service.js';
import { CloudinaryService } from '../cloudinary/cloudinary.service.js';
import { ROLES } from '../common/constants/roles.constants.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  isValidDocumentBuffer,
} from './document-upload.js';
import {
  Property,
  PropertyDocument,
  VerificationDocument,
} from './schemas/property.schema.js';
import { toApiProperty } from './property.serializer.js';

interface RequestUser {
  id: string;
  role: string;
}

@Injectable()
export class OwnershipVerificationService {
  private readonly logger = new Logger(OwnershipVerificationService.name);

  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
    private readonly cloudinaryService: CloudinaryService,
    private readonly assetCleanupService: AssetCleanupService,
  ) {}

  async submitDocuments(
    propertyId: string,
    user: RequestUser,
    files: Express.Multer.File[],
  ) {
    const property = await this.findOwnedProperty(propertyId, user);
    if (!files?.length) {
      throw new BadRequestException('At least one document is required');
    }
    if (
      property.verificationStatus !== 'unsubmitted' &&
      property.verificationStatus !== 'rejected'
    ) {
      throw new ConflictException(
        `Verification already ${property.verificationStatus}`,
      );
    }

    const documents = await this.uploadDocuments(files);
    const previousDocuments = property.verificationDocuments ?? [];

    property.verificationDocuments = documents;
    property.verificationStatus = 'pending';
    property.verificationSubmittedAt = new Date();
    property.verificationRejectionReason = undefined;
    property.verificationReviewedBy = undefined;
    property.verificationReviewedAt = undefined;
    // Resubmission puts the listing back under review: lift the rejection
    // hide so it is not stuck in the rejected/expired state.
    if (property.hiddenByVerificationRejection) {
      property.hiddenByVerificationRejection = false;
      if (property.status === 'hidden' || property.status === 'rejected') {
        property.status = 'pending';
      }
    }

    try {
      await property.save();
    } catch (error) {
      await this.deleteDocumentsQuietly(documents);
      throw error;
    }

    await this.deleteDocumentsQuietly(previousDocuments);
    return toApiProperty(property.toObject());
  }

  async listPending(query: PaginationQueryDto, user: RequestUser) {
    this.assertAdmin(user);
    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['verificationSubmittedAt', 'createdAt'],
    });
    filter.deletedAt = null;
    // The admin queue covers both fresh ownership submissions and listings
    // republished as 'pending' after an edit.
    filter.$or = [
      { verificationStatus: 'pending' },
      { status: 'pending' },
    ];
    if (Object.keys(sort).length === 0) {
      sort.verificationSubmittedAt = 1;
    }

    const [data, total] = await Promise.all([
      this.propertyModel
        .find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate('owner', 'name')
        .lean(),
      this.propertyModel.countDocuments(filter),
    ]);

    return {
      data: data.map((property) => toApiProperty(property)),
      meta: paginationMeta(total, query),
    };
  }

  async getDocumentUrls(propertyId: string, user: RequestUser) {
    this.assertValidId(propertyId);
    const property = await this.propertyModel.findById(propertyId).lean();
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${propertyId} not found`);
    }
    // Admins moderate every listing; owners may inspect their own documents.
    const ownerRef = property.owner as { _id?: unknown } | undefined;
    const ownerId = ownerRef?._id
      ? String(ownerRef._id)
      : String(property.owner);
    if (user.role !== ROLES.ADMIN && ownerId !== user.id) {
      throw new ForbiddenException(
        'Only the property owner or an admin can view verification documents',
      );
    }
    const documents = property.verificationDocuments ?? [];
    return documents.map((doc) => ({
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      uploadedAt: doc.uploadedAt,
      url: this.cloudinaryService.getSignedDocumentUrl(
        doc.publicId,
        doc.resourceType,
        this.documentFormat(doc),
      ),
    }));
  }

  async approve(propertyId: string, user: RequestUser) {
    this.assertAdmin(user);
    const property = await this.findPropertyOrThrow(propertyId);

    const verificationPending = property.verificationStatus === 'pending';
    const publicationPending = property.status === 'pending';
    const hiddenByRejection =
      property.status === 'hidden' && property.hiddenByVerificationRejection;
    if (!verificationPending && !publicationPending && !hiddenByRejection) {
      throw new ConflictException(
        `Nothing to approve: verification is ${property.verificationStatus}, status is ${property.status}`,
      );
    }

    if (verificationPending) {
      property.verificationStatus = 'approved';
      property.verificationRejectionReason = undefined;
      property.verificationReviewedBy = new Types.ObjectId(user.id);
      property.verificationReviewedAt = new Date();
    }
    if (publicationPending || hiddenByRejection || property.status === 'rejected') {
      property.status = 'active';
    }
    property.hiddenByVerificationRejection = false;
    await property.save();
    return toApiProperty(property.toObject());
  }

  async reject(propertyId: string, user: RequestUser, reason: string) {
    this.assertAdmin(user);
    if (!reason?.trim()) {
      throw new BadRequestException('Rejection reason is required');
    }
    const property = await this.findPropertyOrThrow(propertyId);

    const verificationPending = property.verificationStatus === 'pending';
    const publicationPending = property.status === 'pending';
    if (!verificationPending && !publicationPending) {
      throw new ConflictException(
        `Nothing to reject: verification is ${property.verificationStatus}, status is ${property.status}`,
      );
    }

    property.verificationRejectionReason = reason.trim();
    property.verificationReviewedBy = new Types.ObjectId(user.id);
    property.verificationReviewedAt = new Date();
    if (verificationPending) {
      property.verificationStatus = 'rejected';
    }
    // Hide live/pending listings; already-unavailable ones stay put but
    // still carry the rejection flag so the frontend shows 'rejected'.
    if (property.status === 'active' || property.status === 'pending') {
      property.status = 'hidden';
    }
    property.hiddenByVerificationRejection = true;
    await property.save();
    return toApiProperty(property.toObject());
  }

  /**
   * Uploads ownership-proof files to Cloudinary without touching any
   * property document. Used by property creation, which accepts the
   * document in the same multipart request.
   */
  async uploadDocuments(
    files: Express.Multer.File[],
  ): Promise<VerificationDocument[]> {
    const documents: VerificationDocument[] = [];
    try {
      for (const file of files) {
        if (!isValidDocumentBuffer(file.buffer)) {
          throw new BadRequestException('Invalid document file content');
        }
        const { publicId, resourceType, format } =
          await this.cloudinaryService.uploadPrivateDocument(file.buffer);
        documents.push({
          publicId,
          resourceType,
          format,
          fileName: file.originalname,
          mimeType: file.mimetype,
          uploadedAt: new Date(),
        });
      }
      return documents;
    } catch (error) {
      await this.deleteDocumentsQuietly(documents);
      throw error;
    }
  }

  private documentFormat(doc: VerificationDocument): string {
    if (doc.format) {
      return doc.format;
    }
    const extension = doc.fileName?.split('.').pop();
    return extension || '';
  }

  /** Public wrapper so PropertiesService can clean up replaced documents. */
  async deleteDocumentsQuietlyPublic(
    documents: { publicId: string; resourceType: string }[],
  ) {
    await this.deleteDocumentsQuietly(
      documents as VerificationDocument[],
    );
  }

  private async deleteDocumentsQuietly(documents: VerificationDocument[]) {
    for (const doc of documents) {
      try {
        await this.cloudinaryService.deleteImage(
          doc.publicId,
          doc.resourceType,
        );
      } catch (error) {
        this.logger.warn(
          `Failed to delete verification document ${doc.publicId}: ${(error as Error).message}`,
        );
        try {
          await this.assetCleanupService.recordPendingAssets([
            { publicId: doc.publicId, resourceType: doc.resourceType },
          ]);
        } catch (recordError) {
          this.logger.error(
            `Failed to record pending cleanup for ${doc.publicId}: ${(recordError as Error).message}`,
          );
        }
      }
    }
  }

  private async findOwnedProperty(
    id: string,
    user: RequestUser,
  ): Promise<PropertyDocument> {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id);
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (String(property.owner) !== user.id) {
      throw new ForbiddenException(
        'Only the property owner can submit verification documents',
      );
    }
    return property;
  }

  private async findPropertyOrThrow(id: string): Promise<PropertyDocument> {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id);
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return property;
  }

  private assertAdmin(user: RequestUser) {
    if (user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Admin access required');
    }
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid property ID');
    }
  }
}
