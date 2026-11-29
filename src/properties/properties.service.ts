import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { ROLES } from '../common/constants/roles.constants.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { UsersService } from '../users/users.service.js';
import { CreatePropertyDto } from './dto/create-property.dto.js';
import { PropertyQueryDto } from './dto/property-query.dto.js';
import { UpdatePropertyDto } from './dto/update-property.dto.js';
import { Property, PropertyDocument } from './schemas/property.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

@Injectable()
export class PropertiesService {
  constructor(
    @InjectModel(Property.name)
    private propertyModel: Model<Property>,
    private readonly usersService: UsersService,
  ) {}

  async create(createPropertyDto: CreatePropertyDto, ownerId: string) {
    this.assertValidId(ownerId);
    await this.usersService.findOne(ownerId);
    const data: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(createPropertyDto)) {
      if (value !== undefined) {
        data[key] = value;
      }
    }
    delete data.owner;
    delete data.status;
    delete data.lastConfirmedAt;
    delete data.deletedAt;
    data.owner = new Types.ObjectId(ownerId);
    const property = await this.propertyModel.create(data);
    return property.toObject();
  }

  async findAll(query: PropertyQueryDto) {
    const { filter, sort, skip, limit } = buildQuery(query, {
      searchableFields: ['title', 'description'],
      filterableFields: ['propertyType', 'neighborhood'],
      sortableFields: ['price', 'createdAt', 'title'],
    });
    filter.status = 'active';
    filter.deletedAt = null;

    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      filter.price = {};
      if (query.minPrice !== undefined) {
        (filter.price as Record<string, number>).$gte = query.minPrice;
      }
      if (query.maxPrice !== undefined) {
        (filter.price as Record<string, number>).$lte = query.maxPrice;
      }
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

  async findOne(id: string) {
    this.assertValidId(id);
    const property = await this.propertyModel
      .findById(id)
      .populate('owner', 'name')
      .lean();
    if (!property || property.status !== 'active' || property.deletedAt) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return property;
  }

  async findExisting(id: string) {
    this.assertValidId(id);
    const property = await this.propertyModel.findById(id).lean();
    if (!property) {
      throw new NotFoundException(`Property ${id} not found`);
    }
    return property;
  }

  async update(id: string, updatePropertyDto: UpdatePropertyDto, user: RequestUser) {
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
        key === 'deletedAt' ||
        key === '_id' ||
        key === 'createdAt' ||
        key === 'updatedAt'
      ) {
        continue;
      }
      property.set(key, value);
    }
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
