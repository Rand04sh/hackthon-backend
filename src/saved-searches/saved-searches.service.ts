import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { SavedSearch } from './schemas/saved-search.schema.js';

interface RequestUser {
  id: string;
  email?: string;
}

@Injectable()
export class SavedSearchesService {
  constructor(
    @InjectModel(SavedSearch.name)
    private savedSearchModel: Model<SavedSearch>,
  ) {}

  async list(user: RequestUser) {
    this.assertValidId(user.id);
    const data = await this.savedSearchModel
      .find({ user: new Types.ObjectId(user.id) })
      .sort({ createdAt: -1 })
      .lean();
    return { data: data.map((doc) => this.toResponse(doc, user.email)) };
  }

  async create(dto: {
    name: string;
    query?: string;
    listingType?: string;
    propertyType?: string;
    filters?: Record<string, unknown>;
  }, user: RequestUser) {
    this.assertValidId(user.id);
    const doc = await this.savedSearchModel.create({
      user: new Types.ObjectId(user.id),
      name: dto.name,
      query: dto.query,
      listingType: dto.listingType,
      propertyType: dto.propertyType,
      filters: dto.filters,
    });
    return this.toResponse(doc.toObject(), user.email);
  }

  async remove(id: string, user: RequestUser) {
    this.assertValidId(id);
    this.assertValidId(user.id);
    const doc = await this.savedSearchModel.findOneAndDelete({
      _id: id,
      user: new Types.ObjectId(user.id),
    });
    if (!doc) {
      throw new NotFoundException(`Saved search ${id} not found`);
    }
    return { deleted: true };
  }

  private toResponse(doc: unknown, ownerEmail?: string): Record<string, unknown> {
    const d = doc as Record<string, unknown>;
    return {
      id: String(d._id),
      name: d.name,
      query: d.query ?? '',
      listingType: d.listingType ?? 'all',
      propertyType: d.propertyType ?? 'all',
      filters: d.filters ?? {},
      createdAt: d.createdAt,
      ownerEmail: ownerEmail ?? '',
    };
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
