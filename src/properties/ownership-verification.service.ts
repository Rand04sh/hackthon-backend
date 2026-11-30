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

    try {
      await property.save();
    } catch (error) {
      await this.deleteDocumentsQuietly(documents);
      throw error;
    }

    await this.deleteDocumentsQuietly(previousDocuments);
    return property.toObject();
  }

  async listPending(query: PaginationQueryDto, user: RequestUser) {
    this.assertAdmin(user);
    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['verificationSubmittedAt', 'createdAt'],
    });
    filter.verificationStatus = 'pending';
    filter.deletedAt = null;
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

    return { data, meta: paginationMeta(total, query) };
  }

  async getDocumentUrls(propertyId: string, user: RequestUser) {
    this.assertAdmin(user);
    this.assertValidId(propertyId);
    const property = await this.propertyModel.findById(propertyId).lean();
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${propertyId} not found`);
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
    this.assertPending(property);

    property.verificationStatus = 'approved';
    property.verificationRejectionReason = undefined;
    property.verificationReviewedBy = new Types.ObjectId(user.id);
    property.verificationReviewedAt = new Date();
    if (property.status === 'hidden' && property.hiddenByVerificationRejection) {
      property.status = 'active';
    }
    property.hiddenByVerificationRejection = false;
    await property.save();
    return property.toObject();
  }

  async reject(propertyId: string, user: RequestUser, reason: string) {
    this.assertAdmin(user);
    if (!reason?.trim()) {
      throw new BadRequestException('Rejection reason is required');
    }
    const property = await this.findPropertyOrThrow(propertyId);
    this.assertPending(property);

    property.verificationStatus = 'rejected';
    property.verificationRejectionReason = reason.trim();
    property.verificationReviewedBy = new Types.ObjectId(user.id);
    property.verificationReviewedAt = new Date();
    if (property.status === 'active') {
      property.status = 'hidden';
      property.hiddenByVerificationRejection = true;
    }
    await property.save();
    return property.toObject();
  }

  private async uploadDocuments(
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

  private assertPending(property: PropertyDocument) {
    if (property.verificationStatus !== 'pending') {
      throw new ConflictException(
        `Verification is ${property.verificationStatus}, expected pending`,
      );
    }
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
