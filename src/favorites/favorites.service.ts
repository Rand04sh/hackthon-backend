import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Property } from '../properties/schemas/property.schema.js';
import { toApiProperty } from '../properties/property.serializer.js';
import { Favorite } from './schemas/favorite.schema.js';

@Injectable()
export class FavoritesService {
  constructor(
    @InjectModel(Favorite.name) private favoriteModel: Model<Favorite>,
    @InjectModel(Property.name) private propertyModel: Model<Property>,
  ) {}

  /** Returns the caller's favorited properties (active listings only). */
  async list(userId: string) {
    this.assertValidId(userId);
    const favorites = await this.favoriteModel
      .find({ user: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .lean();
    const propertyIds = favorites.map((fav) => fav.property);
    if (propertyIds.length === 0) {
      return { data: [] };
    }
    const properties = await this.propertyModel
      .find({
        _id: { $in: propertyIds },
        status: 'active',
        deletedAt: null,
      })
      .populate('owner', 'name')
      .lean();
    const byId = new Map(
      properties.map((property) => [String(property._id), property]),
    );
    const data = favorites
      .map((fav) => byId.get(String(fav.property)))
      .filter((property) => property !== undefined)
      .map((property) => toApiProperty(property));
    return { data };
  }

  async add(userId: string, propertyId: string) {
    this.assertValidId(userId);
    this.assertValidId(propertyId);
    const property = await this.propertyModel.findById(propertyId).lean();
    if (!property || property.deletedAt) {
      throw new NotFoundException(`Property ${propertyId} not found`);
    }
    await this.favoriteModel.updateOne(
      {
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(propertyId),
      },
      { $setOnInsert: { user: new Types.ObjectId(userId), property: new Types.ObjectId(propertyId) } },
      { upsert: true },
    );
    return { favorited: true };
  }

  async remove(userId: string, propertyId: string) {
    this.assertValidId(userId);
    this.assertValidId(propertyId);
    await this.favoriteModel.deleteOne({
      user: new Types.ObjectId(userId),
      property: new Types.ObjectId(propertyId),
    });
    return { favorited: false };
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
