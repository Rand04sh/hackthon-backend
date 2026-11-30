import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssetCleanupService } from '../cloudinary/asset-cleanup.service.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { comparePassword } from '../common/utils/password.util.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { normalizeRole, ROLES } from '../common/constants/roles.constants.js';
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
    // Public registration may only pick seeker or owner — 'admin' (and any
    // other value) is stripped defensively so a smuggled role cannot
    // survive even if validation is bypassed. Admin accounts are created
    // only through the bootstrap CLI.
    const { role: _role, ...safeDto } = createUserDto as CreateUserDto & {
      role?: string;
    };
    // Every self-service registration starts as a seeker. Owner access is
    // granted only afterwards through the dedicated become-owner endpoint,
    // and 'admin' remains CLI-only.
    const normalizedRole = ROLES.SEEKER;
    try {
      const user = await this.userModel.create({
        ...safeDto,
        role: normalizedRole,
      });
      return this.toResponse(user);
    } catch (error) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  
async findAll(query: PaginationQueryDto = {} as PaginationQueryDto) {
  const { filter, sort, skip, limit } = buildQuery(query, {
    searchableFields: ['name', 'email'],
    filterableFields: ['role', 'status'],
    sortableFields: ['name', 'email', 'createdAt'],
  });
  filter.deletedAt = null;

  const [data, total] = await Promise.all([
    this.userModel
      .find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .select('-password')
      .lean(),
    this.userModel.countDocuments(filter),
  ]);

  return {
    data: data.map((user) => this.normalizeLean(user)),
    meta: paginationMeta(total, query),
  };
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
    if (!user || user.deletedAt) {
      throw new NotFoundException(`User ${id} not found`);
    }
    return this.normalizeLean(user);
  }

  /**
   * Admin-only account suspension/reactivation. The controller enforces
   * the admin role and blocks self/admin targets; this method only writes.
   */
  /**
   * Self-service upgrade from seeker to owner. Idempotent for owners and
   * rejected for admins — 'admin' can never be reached through this path.
   */
  async becomeOwner(id: string) {
    this.assertValidId(id);
    const user = await this.userModel.findById(id);
    if (!user || user.deletedAt) {
      throw new NotFoundException(`User ${id} not found`);
    }
    if (user.status === 'suspended') {
      throw new UnauthorizedException('This account has been suspended');
    }
    const currentRole = normalizeRole(user.role);
    if (currentRole === ROLES.ADMIN) {
      throw new ForbiddenException('Admin accounts cannot use this endpoint');
    }
    if (currentRole !== ROLES.OWNER) {
      user.role = ROLES.OWNER;
      await user.save();
    }
    return {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: ROLES.OWNER,
      status: user.status ?? 'active',
    };
  }

  async updateStatus(id: string, status: 'active' | 'suspended') {
    this.assertValidId(id);
    const user = await this.userModel.findById(id);
    if (!user || user.deletedAt) {
      throw new NotFoundException(`User ${id} not found`);
    }
    user.status = status;
    // A legacy 'user' role would fail the new enum on save — normalize it.
    user.role = normalizeRole(user.role);
    await user.save();
    return this.toResponse(user);
  }

  async update(id: string, updateUserDto: UpdateUserDto) {
    this.assertValidId(id);
    const wantsPasswordChange = updateUserDto.password !== undefined;
    const query = this.userModel.findById(id);
    if (wantsPasswordChange) {
      query.select('+password');
    }
    const user = await query;
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }
    if (user.deletedAt) {
      throw new NotFoundException(`User ${id} not found`);
    }
    // Normalize a legacy 'user' role so the enum-validated save below
    // cannot fail on pre-migration documents.
    user.role = normalizeRole(user.role);

    if (wantsPasswordChange) {
      if (!updateUserDto.currentPassword) {
        throw new BadRequestException(
          'Current password is required to change your password',
        );
      }
      const matches =
        user.password &&
        (await comparePassword(
          updateUserDto.currentPassword,
          user.password,
        ));
      if (!matches) {
        throw new UnauthorizedException('Current password is incorrect');
      }
    }

    try {
      for (const [key, value] of Object.entries(updateUserDto)) {
        if (
          value !== undefined &&
          key !== 'currentPassword' &&
          key !== 'role'
        ) {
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
    const user = await this.userModel.findById(id);
    if (!user) {
      throw new NotFoundException(`User ${id} not found`);
    }
    if (user.deletedAt) {
      return { deleted: true, failedAssetDeletions: [] };
    }

    const ownerId = new Types.ObjectId(id);
    const properties = await this.propertyModel
      .find({ owner: ownerId })
      .lean();

    const assets = this.collectCloudinaryAssets(properties);

    await this.assetCleanup.recordPendingAssets(assets);
    await this.propertyModel.updateMany(
      { owner: ownerId, deletedAt: null },
      { $set: { deletedAt: new Date() } },
    );

    user.name = 'Deleted user';
    user.email = `deleted-${id}@deleted.local`;
    user.password = randomBytes(32).toString('hex');
    user.deletedAt = new Date();
    await user.save();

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

  private normalizeLean<T extends { role?: string }>(doc: T): T {
    if (doc.role !== undefined) {
      doc.role = normalizeRole(doc.role);
    }
    return doc;
  }

  private toResponse(user: UserDocument) {
    const { password: _password, ...plain } = user.toObject();
    plain.role = normalizeRole(plain.role);
    return plain;
  }
}
