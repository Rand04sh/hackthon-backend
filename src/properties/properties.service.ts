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
import { UsersService } from '../users/users.service.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import {
  Property,
  PropertyDocument,
  PropertyImage,
} from './schemas/property.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

export interface ReportFence {
  reportId: string;
  propertyId: string;
  token: Types.ObjectId;
}

const AMENITY_FILTER_FIELDS = [
  'hasSolarPower',
  'nearUniversity',
  'nearTransportation',
] as const;

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
    private readonly usersService: UsersService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly assetCleanupService: AssetCleanupService,
  ) {}

  async create(
    createPropertyDto: CreatePropertyDto,
    ownerId: string,
    files: Express.Multer.File[] = [],
  ) {
    this.assertValidId(ownerId);
    await this.usersService.findOne(ownerId);
    const images = await this.uploadImages(files);
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(createPropertyDto)) {
      if (value !== undefined) {
        data[key] = value;
      }
    }
    delete data.owner;
    delete data.status;
    delete data.lastConfirmedAt;
    delete data.verificationStatus;
    delete data.verificationDocuments;
    delete data.verificationSubmittedAt;
    delete data.verificationRejectionReason;
    delete data.verificationReviewedBy;
    delete data.verificationReviewedAt;
    delete data.hiddenByVerificationRejection;
    delete data.hiddenByReport;
    delete data.deletedAt;
    data.owner = new Types.ObjectId(ownerId);
    data.images = images;
    try {
      const property = await this.propertyModel.create(data);
      return property.toObject();
    } catch (error) {
      await this.deleteAssetsQuietly(images);
      throw error;
    }
  }

  async findAll(query: PropertyQueryDto) {
    const { filter, sort, skip, limit } = this.buildListQuery(query);
    filter.status = 'active';
    const result = await this.queryProperties(
      filter,
      sort,
      skip,
      limit,
      query,
    );
    result.data = result.data.map((property) =>
      this.toPublicProperty(property),
    );
    return result;
  }

  async findMyProperties(query: PropertyQueryDto, ownerId: string) {
    this.assertValidId(ownerId);
    const { filter, sort, skip, limit } = this.buildListQuery(query);
    filter.owner = new Types.ObjectId(ownerId);
    const effectiveSort =
      Object.keys(sort).length > 0 ? sort : { createdAt: -1 as const };
    return this.queryProperties(
      filter,
      effectiveSort,
      skip,
      limit,
      query,
    );
  }

  private buildListQuery(query: PropertyQueryDto) {
    const built = buildQuery(query, {
      searchableFields: ['title', 'description'],
      filterableFields: ['propertyType', 'neighborhood'],
      sortableFields: ['price', 'createdAt', 'title'],
    });
    const { filter } = built;
    filter.deletedAt = null;

    if (query.propertyType !== undefined) {
      filter.propertyType = query.propertyType;
    }
    if (query.neighborhood !== undefined) {
      filter.neighborhood = query.neighborhood;
    }

    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      filter.price = {};
      if (query.minPrice !== undefined) {
        (filter.price as Record<string, number>).$gte = query.minPrice;
      }
      if (query.maxPrice !== undefined) {
        (filter.price as Record<string, number>).$lte = query.maxPrice;
      }
    }

    // Advertiser-declared amenity filters. `false` must match explicit false
    // AND legacy listings missing the field, but NOT null or non-boolean
    // values — hence $or instead of $ne:true. Multiple false filters need
    // $and because a filter document can only have one $or key.
    const amenityAnd: Record<string, unknown>[] = [];
    for (const field of AMENITY_FILTER_FIELDS) {
      const value = query[field];
      if (value === true) {
        filter[field] = true;
      } else if (value === false) {
        amenityAnd.push({
          $or: [{ [field]: false }, { [field]: { $exists: false } }],
        });
      }
    }
    if (amenityAnd.length > 0) {
      filter.$and = amenityAnd;
    }

    return built;
  }

  private async queryProperties(
    filter: Record<string, unknown>,
    sort: Record<string, 1 | -1>,
    skip: number,
    limit: number,
    query: PropertyQueryDto,
  ) {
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

  async findOne(id: string) {
    this.assertValidId(id);
    const property = await this.propertyModel
      .findById(id)
      .populate('owner', 'name')
      .lean();
    if (!property || property.status !== 'active' || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return this.toPublicProperty(property);
  }

  async findExisting(id: string) {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id).lean();
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return this.toPublicProperty(property);
  }

  private toPublicProperty<T>(property: T): T {
    const copy = { ...(property as Record<string, unknown>) };
    delete copy.verificationDocuments;
    delete copy.verificationRejectionReason;
    delete copy.verificationReviewedBy;
    delete copy.verificationReviewedAt;
    delete copy.hiddenByVerificationRejection;
    delete copy.hiddenByReport;
    return copy as T;
  }

  async update(
    id: string,
    updatePropertyDto: UpdatePropertyDto,
    user: RequestUser,
    files: Express.Multer.File[] = [],
  ) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    for (const [key, value] of Object.entries(updatePropertyDto)) {
      if (
        value === undefined ||
        key === 'owner' ||
        key === 'status' ||
        key === 'lastConfirmedAt' ||
        key === 'verificationStatus' ||
        key === 'verificationDocuments' ||
        key === 'verificationSubmittedAt' ||
        key === 'verificationRejectionReason' ||
        key === 'verificationReviewedBy' ||
        key === 'verificationReviewedAt' ||
        key === 'hiddenByVerificationRejection' ||
        key === 'hiddenByReport' ||
        key === 'deletedAt' ||
        key === '_id' ||
        key === 'createdAt' ||
        key === 'updatedAt' ||
        key === 'clearImages'
      ) {
        continue;
      }
      property.set(key, value);
    }

    let newImages: PropertyImage[] | null = null;
    let previousImages: PropertyImage[] = [];
    if (files.length > 0) {
      newImages = await this.uploadImages(files);
      previousImages = property.images ?? [];
      property.set('images', newImages);
    } else if (updatePropertyDto.clearImages === true) {
      newImages = [];
      previousImages = property.images ?? [];
      property.set('images', []);
    }

    try {
      await property.save();
    } catch (error) {
      if (newImages) {
        await this.deleteAssetsQuietly(newImages);
      }
      throw error;
    }

    if (newImages) {
      await this.deleteAssetsQuietly(previousImages);
    }
    return property.toObject();
  }

  async confirm(id: string, user: RequestUser) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (property.status === 'rented') {
      throw new ConflictException('Cannot confirm a rented property');
    }
    if (property.hiddenByReport) {
      throw new ConflictException(
        'Property is hidden by an admin report decision',
      );
    }
    if (property.hiddenByVerificationRejection) {
      throw new ConflictException(
        'Property ownership verification was rejected; it cannot be confirmed',
      );
    }
    property.lastConfirmedAt = new Date();
    property.status = 'active';
    await property.save();
    return property.toObject();
  }

  async markAsRented(id: string, user: RequestUser) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (property.status === 'rented') {
      throw new ConflictException('Property is already rented');
    }
    if (property.status === 'hidden') {
      throw new ConflictException(
        'Hidden properties must be confirmed before marking as rented',
      );
    }
    property.status = 'rented';
    await property.save();
    return property.toObject();
  }

  async hideAsAdmin(
    id: string,
    markAsReportHidden = false,
    fence?: ReportFence,
  ) {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id);
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (property.status !== 'active') {
      return property.toObject();
    }
    const updated = await this.propertyModel.findOneAndUpdate(
      this.fencedFilter(property._id, 'active', fence),
      {
        $set: {
          status: 'hidden',
          ...(markAsReportHidden ? { hiddenByReport: true } : {}),
        },
      },
      { new: true },
    );
    if (!updated) {
      throw new ConflictException(
        'Report claim was lost before the property could be updated',
      );
    }
    return updated.toObject();
  }

  async syncReportClaim(
    propertyId: string,
    reportId: string,
    token: Types.ObjectId,
    until: Date,
  ): Promise<boolean> {
    const key = `reportClaims.${reportId}`;
    const result = await this.propertyModel.updateOne(
      {
        _id: propertyId,
        $or: [
          { [key]: { $exists: false } },
          { [`${key}.token`]: token },
          { [`${key}.until`]: { $lt: new Date() } },
        ],
      },
      { $set: { [key]: { token, until } } },
    );
    return result.matchedCount > 0;
  }

  async clearReportClaim(
    propertyId: string,
    reportId: string,
    token: Types.ObjectId,
  ) {
    const key = `reportClaims.${reportId}`;
    await this.propertyModel.updateOne(
      { _id: propertyId, [`${key}.token`]: token },
      { $unset: { [key]: 1 } },
    );
  }

  async unhide(id: string, user: RequestUser) {
    this.assertValidId(id);
    if (user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Only admins can unhide properties');
    }
    const property = await this.propertyModel.findById(id);
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (property.status !== 'hidden' || property.hiddenByReport !== true) {
      throw new ConflictException('Property was not hidden by a report');
    }
    property.status = 'active';
    property.hiddenByReport = false;
    await property.save();
    return property.toObject();
  }

  async remove(id: string, user: RequestUser, fence?: ReportFence) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      return { deleted: true };
    }
    const updated = await this.propertyModel.findOneAndUpdate(
      this.fencedFilter(property._id, null, fence),
      { $set: { deletedAt: new Date() } },
    );
    if (!updated && fence) {
      const fresh = await this.propertyModel.findById(property._id);
      if (fresh?.deletedAt) {
        return { deleted: true };
      }
      throw new ConflictException(
        'Report claim was lost before the property could be deleted',
      );
    }
    await this.cleanupDeletedPropertyAssets(property);
    return { deleted: true };
  }

  private collectCloudinaryAssets(
    property: PropertyDocument,
  ): { publicId: string; resourceType: string }[] {
    const assets: { publicId: string; resourceType: string }[] = [];
    for (const image of property.images ?? []) {
      assets.push({ publicId: image.publicId, resourceType: 'image' });
    }
    for (const doc of property.verificationDocuments ?? []) {
      assets.push({
        publicId: doc.publicId,
        resourceType: doc.resourceType,
      });
    }
    return assets;
  }

  /**
   * Removes a soft-deleted property's Cloudinary assets. Pending records are
   * persisted BEFORE attempting deletion so a crash mid-way never loses track
   * of them; per-asset failures stay pending for the retry cron. Cleanup
   * problems never undo or fail the soft delete itself.
   */
  private async cleanupDeletedPropertyAssets(property: PropertyDocument) {
    const assets = this.collectCloudinaryAssets(property);
    if (assets.length === 0) {
      return;
    }
    try {
      await this.assetCleanupService.recordPendingAssets(assets);
      const failed = await this.assetCleanupService.deleteAssetsNow(assets);
      if (failed.length > 0) {
        this.logger.warn(
          `Property ${String(property._id)}: ${failed.length} Cloudinary asset(s) left pending for retry`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Asset cleanup after deleting property ${String(property._id)} failed: ${(error as Error).message}`,
      );
    }
  }

  private fencedFilter(
    propertyId: Types.ObjectId,
    status: 'active' | null,
    fence?: ReportFence,
  ): Record<string, unknown> {
    const filter: Record<string, unknown> = {
      _id: propertyId,
      deletedAt: null,
    };
    if (status === 'active') {
      filter.status = 'active';
    }
    if (fence) {
      const key = `reportClaims.${fence.reportId}`;
      filter[`${key}.token`] = fence.token;
      filter[`${key}.until`] = { $gt: new Date() };
    }
    return filter;
  }

  private async uploadImages(
    files: Express.Multer.File[],
  ): Promise<PropertyImage[]> {
    const images: PropertyImage[] = [];
    try {
      for (const file of files) {
        if (!this.isValidImageBuffer(file.buffer)) {
          throw new BadRequestException('Invalid image file content');
        }
        const { secureUrl, publicId } =
          await this.cloudinaryService.uploadImage(file.buffer);
        images.push({ url: secureUrl, publicId });
      }
      return images;
    } catch (error) {
      await this.deleteAssetsQuietly(images);
      throw error;
    }
  }

  private isValidImageBuffer(buffer: Buffer | undefined): boolean {
    if (!buffer?.length) {
      return false;
    }
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return true;
    }
    // PNG: 89 50 4E 47
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    ) {
      return true;
    }
    // GIF: "GIF8"
    if (buffer.toString('ascii', 0, 4) === 'GIF8') {
      return true;
    }
    // WEBP: "RIFF"...."WEBP"
    if (
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP'
    ) {
      return true;
    }
    // BMP: "BM"
    if (buffer.toString('ascii', 0, 2) === 'BM') {
      return true;
    }
    return false;
  }

  private async deleteAssetsQuietly(images: PropertyImage[]) {
    for (const image of images) {
      try {
        await this.cloudinaryService.deleteImage(image.publicId);
      } catch (error) {
        this.logger.warn(
          `Failed to delete Cloudinary image ${image.publicId}: ${(error as Error).message}`,
        );
        await this.recordFailedAsset(image.publicId, 'image');
      }
    }
  }

  private async recordFailedAsset(publicId: string, resourceType: string) {
    try {
      await this.assetCleanupService.recordPendingAssets([
        { publicId, resourceType },
      ]);
    } catch (error) {
      this.logger.error(
        `Failed to record pending cleanup for ${publicId}: ${(error as Error).message}`,
      );
    }
  }

  private async findOwnedOrAdmin(
    id: string,
    user: RequestUser,
  ): Promise<PropertyDocument> {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id);
    if (!property) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (user.role !== ROLES.ADMIN && String(property.owner) !== user.id) {
      throw new ForbiddenException(
        'You can only manage your own properties',
      );
    }
    return property;
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid property ID');
    }
  }
}
