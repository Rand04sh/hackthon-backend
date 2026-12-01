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
import { OwnershipVerificationService } from './ownership-verification.service.js';
import {
  FEATURE_KEYS,
  LATAKIA_BBOX,
  PROPERTY_CITY,
  Property,
  PropertyDocument,
  PropertyImage,
  type FeatureKey,
} from './schemas/property.schema.js';
import { toApiProperty } from './property.serializer.js';

interface RequestUser {
  id: string;
  role: string;
}

export interface ReportFence {
  reportId: string;
  propertyId: string;
  token: Types.ObjectId;
}

// Query-param names that map onto feature keys for filtering.
const LEGACY_FEATURE_PARAMS: Record<string, FeatureKey> = {
  hasSolarPower: 'solarPower',
  nearUniversity: 'nearUniversity',
  nearTransportation: 'nearTransportation',
};

// Feature keys that also exist as flat legacy booleans on old documents.
const LEGACY_FEATURE_FIELDS: Partial<Record<FeatureKey, string>> = {
  solarPower: 'hasSolarPower',
  nearUniversity: 'nearUniversity',
  nearTransportation: 'nearTransportation',
};

const FEATURE_DTO_KEYS = [
  ...FEATURE_KEYS,
  'hasSolarPower',
] as const;

const SORT_PRESETS: Record<string, Record<string, 1 | -1>> = {
  newest: { createdAt: -1 },
  'price-asc': { price: 1 },
  'price-desc': { price: -1 },
  'area-desc': { area: -1 },
};

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
    private readonly usersService: UsersService,
    private readonly cloudinaryService: CloudinaryService,
    private readonly assetCleanupService: AssetCleanupService,
    private readonly ownershipVerification: OwnershipVerificationService,
  ) {}

  async create(
    createPropertyDto: CreatePropertyDto,
    ownerId: string,
    user: RequestUser,
    files: Express.Multer.File[] = [],
    documents: Express.Multer.File[] = [],
  ) {
    this.assertValidId(ownerId);
    if (user.role !== ROLES.OWNER && user.role !== ROLES.ADMIN) {
      throw new ForbiddenException('Only owners can create listings');
    }
    await this.usersService.findOne(ownerId);
    const images = await this.uploadImages(files);
    const location = this.resolveLocation(
      createPropertyDto.latitude,
      createPropertyDto.longitude,
    );

    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(createPropertyDto)) {
      if (
        value === undefined ||
        key === 'owner' ||
        key === 'status' ||
        key === 'city' ||
        key === 'latitude' ||
        key === 'longitude' ||
        key === 'availableFrom' ||
        (FEATURE_DTO_KEYS as readonly string[]).includes(key)
      ) {
        continue;
      }
      data[key] = value;
    }
    delete data.owner;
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

    data.city = PROPERTY_CITY;
    data.owner = new Types.ObjectId(ownerId);
    data.images = images;
    // Listings publish immediately; ownership verification is a separate
    // track and never gates publication.
    data.status = 'active';
    if (location) {
      data.location = location;
    }
    if (createPropertyDto.availableFrom !== undefined) {
      data.availableFrom = new Date(createPropertyDto.availableFrom);
    }
    const features = this.buildFeatures(createPropertyDto);
    data.features = features;
    // Keep the legacy flat amenity booleans in sync for older consumers.
    data.hasSolarPower = features.solarPower;
    data.nearUniversity = features.nearUniversity;
    data.nearTransportation = features.nearTransportation;

    let verificationDocuments: {
      publicId: string;
      resourceType: string;
      format?: string;
      fileName?: string;
      mimeType?: string;
      uploadedAt: Date;
    }[] = [];
    if (documents.length > 0) {
      verificationDocuments = await this.ownershipVerification.uploadDocuments(
        documents,
      );
      data.verificationDocuments = verificationDocuments;
      data.verificationStatus = 'pending';
      data.verificationSubmittedAt = new Date();
    }

    try {
      const property = await this.propertyModel.create(data);
      return toApiProperty(property.toObject());
    } catch (error) {
      await this.deleteAssetsQuietly(images);
      await this.deleteVerificationDocsQuietly(verificationDocuments);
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
    return {
      ...result,
      data: result.data.map((property) => toApiProperty(property)),
    };
  }

  async findMyProperties(query: PropertyQueryDto, user: RequestUser) {
    this.assertValidId(user.id);
    const { filter, sort, skip, limit } = this.buildListQuery(query);
    // Admins see every listing; everyone else sees only their own.
    if (user.role !== ROLES.ADMIN) {
      filter.owner = new Types.ObjectId(user.id);
    }
    const effectiveSort =
      Object.keys(sort).length > 0 ? sort : { createdAt: -1 as const };
    const result = await this.queryProperties(
      filter,
      effectiveSort,
      skip,
      limit,
      query,
    );
    return {
      ...result,
      data: result.data.map((property) => toApiProperty(property)),
    };
  }

  private buildListQuery(query: PropertyQueryDto) {
    const built = buildQuery(
      { ...query, search: query.q ?? query.search },
      {
        searchableFields: ['title', 'description', 'neighborhood', 'city'],
        filterableFields: ['propertyType', 'neighborhood'],
        sortableFields: ['price', 'createdAt', 'title', 'area'],
      },
    );
    const { filter } = built;
    filter.deletedAt = null;

    if (query.propertyType !== undefined) {
      filter.propertyType = query.propertyType;
    }
    if (query.listingType !== undefined) {
      filter.listingType = query.listingType;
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
    if (query.minArea !== undefined || query.minBedrooms !== undefined) {
      if (query.minArea !== undefined) {
        filter.area = { $gte: query.minArea };
      }
      if (query.minBedrooms !== undefined) {
        filter.bedrooms = { $gte: query.minBedrooms };
      }
    }

    // Frontend sort presets take precedence over sortBy/sortOrder.
    if (query.sort !== undefined) {
      built.sort = { ...SORT_PRESETS[query.sort] };
    }

    this.applyFeatureFilters(query, filter);

    return built;
  }

  /**
   * Feature filters come from the `features` param (frontend) plus the
   * legacy amenity params. New documents store flags under `features.*`;
   * legacy documents only have the three flat booleans, so each required
   * feature becomes an $or across both shapes.
   */
  private applyFeatureFilters(
    query: PropertyQueryDto,
    filter: Record<string, unknown>,
  ) {
    const required = new Map<FeatureKey, boolean>();
    for (const key of query.features ?? []) {
      required.set(key, true);
    }
    for (const [param, key] of Object.entries(LEGACY_FEATURE_PARAMS)) {
      const value = query[param as keyof PropertyQueryDto];
      if (typeof value === 'boolean') {
        required.set(key, value);
      }
    }
    if (required.size === 0) {
      return;
    }

    const and: Record<string, unknown>[] = [];
    for (const [key, wanted] of required) {
      const featurePath = `features.${key}`;
      const legacyPath = LEGACY_FEATURE_FIELDS[key];
      if (wanted) {
        const or: Record<string, unknown>[] = [{ [featurePath]: true }];
        if (legacyPath) {
          or.push({ [legacyPath]: true });
        }
        and.push(or.length > 1 ? { $or: or } : or[0]);
      } else {
        // "Does not have feature X": false or missing on either shape.
        const or: Record<string, unknown>[] = [
          { [featurePath]: false },
          { [featurePath]: { $exists: false } },
        ];
        if (legacyPath) {
          or.push({ [legacyPath]: false }, { [legacyPath]: { $exists: false } });
        }
        and.push({ $or: or });
      }
    }
    const existing = filter.$and as Record<string, unknown>[] | undefined;
    filter.$and = [...(existing ?? []), ...and];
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

  async findOne(id: string, user?: RequestUser) {
    this.assertValidId(id);
    const property = await this.propertyModel
      .findById(id)
      .populate('owner', 'name')
      .lean();
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    const ownerRef = property.owner as { _id?: unknown } | undefined;
    const ownerId = ownerRef?._id ? String(ownerRef._id) : String(property.owner);
    const isOwnerOrAdmin =
      user != null &&
      (user.role === ROLES.ADMIN || ownerId === user.id);
    // Public visitors only see live listings; owners and admins can open
    // their own listings in any status (matches the frontend detail page).
    if (property.status !== 'active' && !isOwnerOrAdmin) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return toApiProperty(property);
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
    documents: Express.Multer.File[] = [],
  ) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }

    const HANDLED_KEYS = new Set([
      'owner',
      'status',
      'lastConfirmedAt',
      'verificationStatus',
      'verificationDocuments',
      'verificationSubmittedAt',
      'verificationRejectionReason',
      'verificationReviewedBy',
      'verificationReviewedAt',
      'hiddenByVerificationRejection',
      'hiddenByReport',
      'deletedAt',
      '_id',
      'createdAt',
      'updatedAt',
      'clearImages',
      'city',
      'latitude',
      'longitude',
      'availableFrom',
      ...FEATURE_DTO_KEYS,
    ]);
    for (const [key, value] of Object.entries(updatePropertyDto)) {
      if (value === undefined || HANDLED_KEYS.has(key)) {
        continue;
      }
      property.set(key, value);
    }

    // City is always server-controlled.
    property.set('city', PROPERTY_CITY);

    if (updatePropertyDto.availableFrom !== undefined) {
      property.set('availableFrom', new Date(updatePropertyDto.availableFrom));
    }

    // Location: both coordinates must be provided together and fall inside
    // the approximate Latakia bounding box (city-level plausibility only).
    if (
      updatePropertyDto.latitude !== undefined ||
      updatePropertyDto.longitude !== undefined
    ) {
      const location = this.resolveLocation(
        updatePropertyDto.latitude,
        updatePropertyDto.longitude,
      );
      if (location) {
        property.set('location', location);
      }
    }

    // Feature flags merge into the features subdocument; unspecified keys
    // keep their previous values.
    const featureUpdate = this.buildFeatures(updatePropertyDto, true);
    if (Object.keys(featureUpdate).length > 0) {
      const current = {
        ...((property.features as Record<string, boolean> | undefined) ?? {}),
      };
      property.set('features', { ...current, ...featureUpdate });
      property.set(
        'hasSolarPower',
        featureUpdate.solarPower ?? current.solarPower ?? false,
      );
      property.set(
        'nearUniversity',
        featureUpdate.nearUniversity ?? current.nearUniversity ?? false,
      );
      property.set(
        'nearTransportation',
        featureUpdate.nearTransportation ??
          current.nearTransportation ??
          false,
      );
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

    // A new ownership document is a material ownership change: it resets
    // verification to 'pending'. Ordinary field edits never touch it.
    let previousDocuments:
      | { publicId: string; resourceType: string }[]
      | undefined;
    if (documents.length > 0) {
      const uploaded = await this.ownershipVerification.uploadDocuments(
        documents,
      );
      previousDocuments = property.verificationDocuments ?? [];
      property.set('verificationDocuments', uploaded);
      property.set('verificationStatus', 'pending');
      property.set('verificationSubmittedAt', new Date());
      property.verificationRejectionReason = undefined;
      property.verificationReviewedBy = undefined;
      property.verificationReviewedAt = undefined;
      // hiddenByVerificationRejection is intentionally preserved: only an
      // admin approval may lift a rejection hide.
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
    if (previousDocuments && previousDocuments.length > 0) {
      await this.ownershipVerification.deleteDocumentsQuietlyPublic(
        previousDocuments,
      );
    }
    return toApiProperty(property.toObject());
  }

  /**
   * Owner publish/pause toggle used by the owner dashboard.
   *  - 'unavailable' pauses the listing immediately.
   *  - 'active' republishes it immediately — publication never waits for
   *    admin review. A listing hidden by a verification rejection, a
   *    report decision, or marked as rented cannot be republished here.
   */
  async setAvailability(
    id: string,
    user: RequestUser,
    status: 'active' | 'unavailable',
  ) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (status === 'unavailable') {
      if (property.status !== 'unavailable') {
        property.status = 'unavailable';
        await property.save();
      }
      return toApiProperty(property.toObject());
    }

    if (
      property.verificationStatus === 'rejected' ||
      property.hiddenByVerificationRejection
    ) {
      throw new ConflictException(
        'Ownership verification was rejected; resubmit documents and wait for review',
      );
    }
    if (property.hiddenByReport) {
      throw new ConflictException(
        'Property is hidden by an admin report decision',
      );
    }
    if (property.status === 'rented') {
      throw new ConflictException('Rented properties cannot be republished');
    }
    if (property.status !== 'active') {
      property.status = 'active';
      await property.save();
    }
    return toApiProperty(property.toObject());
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
    if (property.verificationStatus === 'rejected') {
      throw new ConflictException(
        'Ownership verification was rejected; resubmit documents and wait for review',
      );
    }
    property.lastConfirmedAt = new Date();
    property.status = 'active';
    await property.save();
    return toApiProperty(property.toObject());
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
    return toApiProperty(property.toObject());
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
    return toApiProperty(property.toObject());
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

  /**
   * Resolves optional latitude/longitude form fields into a location
   * subdocument. Both must be present together and fall inside the
   * approximate Latakia bounding box — a city-level plausibility check
   * only, NOT exact neighborhood geofencing.
   */
  private resolveLocation(
    latitude: number | undefined,
    longitude: number | undefined,
  ): { lat: number; lng: number } | undefined {
    if (latitude === undefined && longitude === undefined) {
      return undefined;
    }
    if (latitude === undefined || longitude === undefined) {
      throw new BadRequestException(
        'latitude and longitude must be provided together',
      );
    }
    const lat = Number(latitude);
    const lng = Number(longitude);
    const inside =
      lat >= LATAKIA_BBOX.minLat &&
      lat <= LATAKIA_BBOX.maxLat &&
      lng >= LATAKIA_BBOX.minLng &&
      lng <= LATAKIA_BBOX.maxLng;
    if (!inside) {
      throw new BadRequestException(
        'Coordinates are outside the supported Latakia area',
      );
    }
    return { lat, lng };
  }

  /**
   * Collects feature flags from a create/update DTO. With `partial`, only
   * explicitly provided keys are returned (for merging); otherwise all
   * eight keys are returned with false defaults.
   */
  private buildFeatures(
    dto: CreatePropertyDto | UpdatePropertyDto,
    partial = false,
  ): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    const raw = dto as unknown as Record<string, unknown>;
    for (const key of FEATURE_KEYS) {
      const value = raw[key];
      if (typeof value === 'boolean') {
        result[key] = value;
      } else if (!partial) {
        result[key] = false;
      }
    }
    // Legacy alias: hasSolarPower feeds features.solarPower when the new
    // field was not explicitly provided. The check must look at the raw DTO
    // value — in non-partial mode result.solarPower already holds the `false`
    // default, which would otherwise mask the alias on create.
    if (
      typeof raw.solarPower !== 'boolean' &&
      typeof raw.hasSolarPower === 'boolean'
    ) {
      result.solarPower = raw.hasSolarPower;
    }
    if (!partial) {
      for (const key of FEATURE_KEYS) {
        result[key] = result[key] === true;
      }
    }
    return result;
  }

  private async deleteVerificationDocsQuietly(
    documents: { publicId: string; resourceType: string }[],
  ) {
    for (const doc of documents) {
      try {
        await this.cloudinaryService.deleteImage(
          doc.publicId,
          doc.resourceType,
        );
      } catch {
        // Best-effort cleanup on a failed create; the asset-cleanup cron
        // is not involved for never-persisted documents.
      }
    }
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid property ID');
    }
  }
}
