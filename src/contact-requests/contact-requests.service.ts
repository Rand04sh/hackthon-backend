import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types, type UpdateQuery } from 'mongoose';
import { ROLES } from '../common/constants/roles.constants.js';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto.js';
import {
  buildQuery,
  paginationMeta,
} from '../common/utils/query.util.js';
import { PropertiesService } from '../properties/properties.service.js';
import { CreateContactRequestDto } from './dto/create-contact-request.dto.js';
import {
  ContactRequest,
  ContactRequestDocument,
  type ContactStatus,
} from './schemas/contact-request.schema.js';

interface RequestUser {
  id: string;
  role: string;
}

const POPULATE = [
  { path: 'user', select: 'name' },
  { path: 'owner', select: 'name' },
  {
    path: 'property',
    select: 'title neighborhood price currency images propertyType',
  },
];

@Injectable()
export class ContactRequestsService {
  constructor(
    @InjectModel(ContactRequest.name)
    private contactRequestModel: Model<ContactRequest>,
    private readonly propertiesService: PropertiesService,
  ) {}

  async create(
    createContactRequestDto: CreateContactRequestDto,
    userId: string,
  ) {
    this.assertValidId(userId);
    this.assertValidId(createContactRequestDto.propertyId);

    const property = await this.propertiesService.findOne(
      createContactRequestDto.propertyId,
    );
    const ownerId = this.refId(property.owner);
    if (!ownerId) {
      throw new BadRequestException('Property owner not found');
    }
    if (ownerId === userId) {
      throw new ForbiddenException(
        'You cannot request contact for your own property',
      );
    }

    const dedupeKey = `${userId}:${createContactRequestDto.propertyId}`;
    const existing = await this.contactRequestModel
      .findOne({
        user: userId,
        property: createContactRequestDto.propertyId,
        $or: [
          { dedupeKey },
          {
            status: { $in: ['INITIATED', 'CONTACTED'] },
            dedupeKey: { $exists: false },
          },
        ],
      })
      .lean();
    if (existing) {
      throw new ConflictException(
        'A contact request already exists for this property',
      );
    }

    let created;
    try {
      created = await this.contactRequestModel.create({
        user: new Types.ObjectId(userId),
        property: new Types.ObjectId(createContactRequestDto.propertyId),
        owner: new Types.ObjectId(ownerId),
        method: createContactRequestDto.method,
        dedupeKey,
      });
    } catch (error) {
      this.throwIfDuplicateDedupeKey(error);
      throw error;
    }
    return this.toPopulated(created._id);
  }

  async findMy(user: RequestUser, query: PaginationQueryDto) {
    this.assertValidId(user.id);
    const { filter, sort, skip, limit } = buildQuery(query, {
      sortableFields: ['createdAt', 'contactedAt', 'status'],
      filterableFields: ['status', 'method'],
    });
    // Admins review all requests (including historical ones on deleted
    // properties); everyone else only sees their own.
    if (user.role !== ROLES.ADMIN) {
      filter.user = new Types.ObjectId(user.id);
    }

    const [data, total] = await Promise.all([
      this.contactRequestModel
        .find(filter)
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .populate(POPULATE)
        .lean(),
      this.contactRequestModel.countDocuments(filter),
    ]);

    return { data, meta: paginationMeta(total, query) };
  }

  async findOne(id: string, user: RequestUser) {
    const request = await this.findByIdOrThrow(id);
    await request.populate(POPULATE);
    const plain = request.toObject();
    if (
      user.role !== ROLES.ADMIN &&
      this.refId(plain.user) !== user.id &&
      this.refId(plain.owner) !== user.id
    ) {
      throw new ForbiddenException(
        'You do not have access to this contact request',
      );
    }
    return plain;
  }

  async findConfirmedForUser(
    contactRequestId: string,
    userId: string,
  ): Promise<ContactRequestDocument> {
    this.assertValidId(contactRequestId);
    this.assertValidId(userId);
    const request = await this.contactRequestModel.findById(contactRequestId);
    if (!request) {
      throw new NotFoundException(
        `Contact request ${contactRequestId} not found`,
      );
    }
    if (this.refId(request.user) !== userId) {
      throw new ForbiddenException(
        'This contact request does not belong to you',
      );
    }
    if (request.status !== 'CONFIRMED') {
      throw new BadRequestException(
        'Only confirmed contact requests can be reviewed',
      );
    }
    return request;
  }

  async markContacted(id: string, user: RequestUser) {
    const request = await this.findModeratable(id, user);
    const updated = await this.transition(id, 'INITIATED', {
      $set: { status: 'CONTACTED', contactedAt: new Date() },
    });
    if (!updated) {
      throw new BadRequestException(
        `Contact request is already ${request.status.toLowerCase()}`,
      );
    }
    return this.toPopulated(updated._id);
  }

  async confirm(id: string, user: RequestUser) {
    const request = await this.findModeratable(id, user);
    const updated = await this.transition(
      id,
      ['INITIATED', 'CONTACTED'],
      {
        $set: { status: 'CONFIRMED', confirmedAt: new Date() },
        $unset: { dedupeKey: 1 },
      },
    );
    if (!updated) {
      throw new BadRequestException(
        `Contact request is already ${request.status.toLowerCase()}`,
      );
    }
    return this.toPopulated(updated._id);
  }

  async cancel(id: string, user: RequestUser) {
    const request = await this.findByIdOrThrow(id);
    if (
      user.role !== ROLES.ADMIN &&
      this.refId(request.user) !== user.id
    ) {
      throw new ForbiddenException(
        'You can only cancel your own contact requests',
      );
    }
    const updated = await this.transition(
      id,
      ['INITIATED', 'CONTACTED'],
      {
        $set: { status: 'CANCELLED' },
        $unset: { dedupeKey: 1 },
      },
    );
    if (!updated) {
      throw new BadRequestException(
        `Contact request is already ${request.status.toLowerCase()}`,
      );
    }
    return this.toPopulated(updated._id);
  }

  private async findModeratable(
    id: string,
    user: RequestUser,
  ): Promise<ContactRequestDocument> {
    const request = await this.findByIdOrThrow(id);
    if (
      user.role !== ROLES.ADMIN &&
      this.refId(request.owner) !== user.id
    ) {
      throw new ForbiddenException(
        'Only the property owner can update this contact request',
      );
    }
    return request;
  }

  private async findByIdOrThrow(id: string): Promise<ContactRequestDocument> {
    this.assertValidId(id);
    const request = await this.contactRequestModel.findById(id);
    if (!request) {
      throw new NotFoundException(`Contact request ${id} not found`);
    }
    return request;
  }

  private async toPopulated(id: Types.ObjectId) {
    return this.contactRequestModel
      .findById(id)
      .populate(POPULATE)
      .lean();
  }

  private transition(
    id: string,
    from: ContactStatus | ContactStatus[],
    update: UpdateQuery<ContactRequest>,
  ) {
    return this.contactRequestModel.findOneAndUpdate(
      {
        _id: id,
        status: { $in: Array.isArray(from) ? from : [from] },
      },
      update,
      { new: true },
    );
  }

  private throwIfDuplicateDedupeKey(error: unknown) {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new ConflictException(
        'A contact request already exists for this property',
      );
    }
  }

  private refId(value: unknown): string {
    if (value && typeof value === 'object') {
      if ('_id' in value) {
        return String((value as { _id: unknown })._id);
      }
      if ('id' in value) {
        return String((value as { id: unknown }).id);
      }
    }
    return String(value);
  }

  private assertValidId(id: string) {
    if (!Types.ObjectId.isValid(id)) {
      throw new BadRequestException('Invalid ID');
    }
  }
}
