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

@Injectable()
export class PropertiesService {
  private readonly logger = new Logger(PropertiesService.name);

  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
    private readonly usersService: UsersService,
    private readonly cloudinaryService: CloudinaryService,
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

  async hideAsAdmin(id: string, markAsReportHidden = false) {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id);
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    if (property.status === 'active') {
      property.status = 'hidden';
      if (markAsReportHidden) {
        property.hiddenByReport = true;
      }
      await property.save();
    }
    return property.toObject();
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

  async remove(id: string, user: RequestUser) {
    const property = await this.findOwnedOrAdmin(id, user);
    if (property.deletedAt) {
      return { deleted: true };
    }
    await this.propertyModel.findOneAndUpdate(
      { _id: property._id, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );
    return { deleted: true };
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
      }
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
