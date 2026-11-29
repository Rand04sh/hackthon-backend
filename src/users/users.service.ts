import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { comparePassword } from '../common/utils/password.util.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { User, UserDocument } from './schemas/user.schema.js';

@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private userModel: Model<User>) {}

  async create(createUserDto: CreateUserDto) {
    try {
      const user = await this.userModel.create(createUserDto);
      return this.toResponse(user);
    } catch (error) {
      this.throwIfDuplicateEmail(error);
      throw error;
    }
  }

  
async findAll(query: PaginationQueryDto = {} as PaginationQueryDto) {
  const { filter, sort, skip, limit } = buildQuery(query, {
    searchableFields: ['name', 'email'],
    filterableFields: ['role'],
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

  return { data, meta: paginationMeta(total, query) };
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
    return user;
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
        if (value !== undefined && key !== 'currentPassword') {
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
      return { deleted: true };
    }
    user.name = 'Deleted user';
    user.email = `deleted-${id}@deleted.local`;
    user.password = randomBytes(32).toString('hex');
    user.deletedAt = new Date();
    await user.save();
    return { deleted: true };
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
