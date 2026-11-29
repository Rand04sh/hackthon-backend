import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssetCleanupService } from '../cloudinary/asset-cleanup.service.js';
import { Property } from '../properties/schemas/property.schema.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { User, UserDocument } from './schemas/user.schema.js';

@Injectable()
export class UsersService {
  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectModel(Property.name) private propertyModel: Model<Property>,
    private readonly assetCleanup: AssetCleanupService,
  ) {}

  async create(createUserDto: CreateUserDto) {
    try {
      const user = await this.userModel.create(createUserDto);
      return this.toResponse(user);
    } catch (error) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  
async findAll() {
  return this.userModel
    .find()
    .select('-password')
    .lean();
}


  async findByEmail(email: string) {
    return this.userModel
      .findOne({ email: email.toLowerCase().trim() })
      .select('+password');
  }

  async findOne(id: string) {
    this.assertValidId(id);
    const user = await this.userModel
  .findById(id)
  .select('-password')
  .lean();
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }
    return user;
  }

  async update(id: string, updateUserDto: UpdateUserDto) {
    this.assertValidId(id);
    const user = await this.userModel.findById(id);
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }
    try {
      for (const [key, value] of Object.entries(updateUserDto)) {
        if (value !== undefined) {
          user.set(key, value);
        }
      }
      await user.save();
      return this.toResponse(user);
    } catch (error) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  async remove(id: string) {
    this.assertValidId(id);
    const user = await this.userModel.findById(id).lean();
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }

    const ownerId = new Types.ObjectId(id);
    const properties = await this.propertyModel
      .find({ owner: ownerId })
      .lean();

    const assets = this.collectCloudinaryAssets(properties);

    await this.assetCleanup.recordPendingAssets(assets);
    await this.propertyModel.deleteMany({ owner: ownerId });
    const deleted = await this.userModel.findByIdAndDelete(id).lean();
    if (!deleted) {
      throw new NotFoundException(`User ${id} not found`);
    }

    const failedAssetDeletions = await this.assetCleanup.deleteAssetsNow(
      assets,
    );
    return { deleted: true, failedAssetDeletions };
  }

  private collectCloudinaryAssets(
    properties: Pick<Property, 'images' | 'verificationDocuments'>[],
  ): { publicId: string; resourceType: string }[] {
    const assets: { publicId: string; resourceType: string }[] = [];
    for (const property of properties) {
      for (const image of property.images ?? []) {
        assets.push({ publicId: image.publicId, resourceType: 'image' });
      }
      for (const doc of property.verificationDocuments ?? []) {
        assets.push({
          publicId: doc.publicId,
          resourceType: doc.resourceType,
        });
      }
    }
    return assets;
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid user ID');
    }
  }

  private throwIfDuplicateEmail(error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ConflictException('Email already in use');
    }
  }

  private toResponse(user: UserDocument) {
    const { password: _password, ...plain } = user.toObject();
    return plain;
  }
}
