import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { PropertiesService } from '../properties/properties.service.js';
import { ContactRequest } from './schemas/contact-request.schema.js';
import { ContactRequestsService } from './contact-requests.service.js';

const USER_ID = '64b64c5f2f1a2b3c4d5e6f70';
const OWNER_ID = '64b64c5f2f1a2b3c4d5e6f71';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f99';
const PROPERTY_ID = '64b64c5f2f1a2b3c4d5e6f72';
const REQUEST_ID = '64b64c5f2f1a2b3c4d5e6f73';
const DEDUPE_KEY = `${USER_ID}:${PROPERTY_ID}`;

const populatedRequest = {
  _id: REQUEST_ID,
  user: { _id: USER_ID, name: 'Awa' },
  owner: { _id: OWNER_ID, name: 'Moussa' },
  property: { _id: PROPERTY_ID, title: 'Studio' },
  method: 'WHATSAPP',
  status: 'INITIATED',
};

function mockRequest(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(REQUEST_ID),
    user: new Types.ObjectId(USER_ID),
    owner: new Types.ObjectId(OWNER_ID),
    property: new Types.ObjectId(PROPERTY_ID),
    method: 'WHATSAPP',
    status: 'INITIATED',
    dedupeKey: DEDUPE_KEY,
    confirmedAt: undefined as Date | undefined,
    populate: vi.fn().mockResolvedValue(undefined),
    toObject: () => ({ ...populatedRequest, ...overrides }),
    ...overrides,
  };
}

const leanQuery = (result: unknown) => ({
  lean: vi.fn().mockResolvedValue(result),
});

const populatedQuery = (result: unknown) => ({
  populate: vi.fn().mockReturnThis(),
  lean: vi.fn().mockResolvedValue(result),
});

describe('ContactRequestsService', () => {
  let service: ContactRequestsService;

  const contactRequestModel = {
    create: vi.fn(),
    find: vi.fn(),
    findOne: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    countDocuments: vi.fn(),
  };

  const propertiesService = {
    findOne: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContactRequestsService,
        {
          provide: getModelToken(ContactRequest.name),
          useValue: contactRequestModel,
        },
        {
          provide: PropertiesService,
          useValue: propertiesService,
        },
      ],
    }).compile();

    service = module.get<ContactRequestsService>(ContactRequestsService);
  });

  describe('create', () => {
    const dto = { propertyId: PROPERTY_ID, method: 'WHATSAPP' as const };

    beforeEach(() => {
      propertiesService.findOne.mockResolvedValue({
        owner: { id: OWNER_ID, name: 'Moussa', phone: '' },
      });
      contactRequestModel.findOne.mockReturnValue(leanQuery(null));
      contactRequestModel.create.mockResolvedValue({ _id: REQUEST_ID });
      contactRequestModel.findById.mockReturnValue(
        populatedQuery(populatedRequest),
      );
    });

    it('creates a request with server-derived owner and INITIATED status', async () => {
      const result = await service.create(dto, USER_ID);

      const payload = contactRequestModel.create.mock.calls[0][0];
      expect(payload).toEqual(
        expect.objectContaining({
          user: expect.any(Types.ObjectId),
          property: expect.any(Types.ObjectId),
          owner: expect.any(Types.ObjectId),
          method: 'WHATSAPP',
          dedupeKey: DEDUPE_KEY,
        }),
      );
      expect(payload).not.toHaveProperty('contactedAt');
      expect(contactRequestModel.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          user: USER_ID,
          property: PROPERTY_ID,
          $or: expect.any(Array),
        }),
      );
      expect(result).toEqual(populatedRequest);
    });

    it('rejects contact requests for your own property', async () => {
      await expect(service.create(dto, OWNER_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(contactRequestModel.create).not.toHaveBeenCalled();
    });

    it('rejects when the property is missing or inactive', async () => {
      propertiesService.findOne.mockRejectedValue(
        new NotFoundException('Property not found'),
      );
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects a duplicate pending request for the same property', async () => {
      contactRequestModel.findOne.mockReturnValue(leanQuery({ _id: 'x' }));
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ConflictException,
      );
      expect(contactRequestModel.create).not.toHaveBeenCalled();
    });

    it('maps a duplicate-key race to ConflictException', async () => {
      contactRequestModel.create.mockRejectedValue({ code: 11000 });
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        ConflictException,
      );
    });

    it('rethrows non-duplicate create errors', async () => {
      contactRequestModel.create.mockRejectedValue(new Error('db down'));
      await expect(service.create(dto, USER_ID)).rejects.toThrow(
        'db down',
      );
    });

    it('allows a new request after the previous one was cancelled', async () => {
      contactRequestModel.findOne.mockReturnValue(leanQuery(null));
      await expect(service.create(dto, USER_ID)).resolves.toBeDefined();
      expect(contactRequestModel.create).toHaveBeenCalled();
    });

    it('scopes the duplicate check to open requests only', async () => {
      await service.create(dto, USER_ID);

      const query = contactRequestModel.findOne.mock.calls[0][0];
      expect(query.$or[0]).toEqual({ dedupeKey: DEDUPE_KEY });
      expect(query.$or[1].status.$in).toEqual(['INITIATED', 'CONTACTED']);
      expect(query.$or[1].dedupeKey).toEqual({ $exists: false });
    });

    it('rejects invalid IDs', async () => {
      await expect(service.create(dto, 'not-an-id')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('findMy', () => {
    it('returns only the current user requests with pagination meta', async () => {
      contactRequestModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedRequest]),
      });
      contactRequestModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMy(
        { id: USER_ID, role: 'user' },
        {
          page: 1,
          limit: 10,
          sortOrder: 'desc',
        },
      );

      expect(contactRequestModel.find).toHaveBeenCalledWith(
        expect.objectContaining({ user: new Types.ObjectId(USER_ID) }),
      );
      expect(result.data).toHaveLength(1);
      expect(result.meta.total).toBe(1);
    });

    it('returns all requests for admins, including historical ones', async () => {
      contactRequestModel.find.mockReturnValue({
        sort: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        populate: vi.fn().mockReturnThis(),
        lean: vi.fn().mockResolvedValue([populatedRequest]),
      });
      contactRequestModel.countDocuments.mockResolvedValue(1);

      const result = await service.findMy(
        { id: OTHER_ID, role: 'admin' },
        { page: 1, limit: 10, sortOrder: 'desc' },
      );

      const filter = contactRequestModel.find.mock.calls[0][0];
      expect(filter.user).toBeUndefined();
      expect(result.data).toHaveLength(1);
    });
  });

  describe('findOne', () => {
    const findByIdReturning = (plain: Record<string, unknown>) => {
      contactRequestModel.findById.mockReturnValue({
        populate: vi.fn().mockResolvedValue(undefined),
        toObject: () => plain,
      });
    };

    it('allows the requester, the owner and admins', async () => {
      findByIdReturning({
        ...populatedRequest,
        user: USER_ID,
        owner: OWNER_ID,
      });

      await expect(
        service.findOne(REQUEST_ID, { id: USER_ID, role: 'user' }),
      ).resolves.toBeDefined();
      await expect(
        service.findOne(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
      ).resolves.toBeDefined();
      await expect(
        service.findOne(REQUEST_ID, { id: OTHER_ID, role: 'admin' }),
      ).resolves.toBeDefined();
    });

    it('forbids unrelated users', async () => {
      findByIdReturning({
        ...populatedRequest,
        user: USER_ID,
        owner: OWNER_ID,
      });

      await expect(
        service.findOne(REQUEST_ID, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it('throws NotFoundException for missing requests', async () => {
      contactRequestModel.findById.mockResolvedValue(null);
      await expect(
        service.findOne(REQUEST_ID, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('findConfirmedForUser', () => {
    it('returns the request when it is CONFIRMED and belongs to the user', async () => {
      contactRequestModel.findById.mockResolvedValue(
        mockRequest({ status: 'CONFIRMED' }),
      );

      const result = await service.findConfirmedForUser(
        REQUEST_ID,
        USER_ID,
      );

      expect(result.status).toBe('CONFIRMED');
    });

    it('throws NotFoundException when the request does not exist', async () => {
      contactRequestModel.findById.mockResolvedValue(null);

      await expect(
        service.findConfirmedForUser(REQUEST_ID, USER_ID),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws ForbiddenException when the request belongs to another user', async () => {
      contactRequestModel.findById.mockResolvedValue(mockRequest());

      await expect(
        service.findConfirmedForUser(REQUEST_ID, OTHER_ID),
      ).rejects.toThrow(ForbiddenException);
    });

    it.each(['INITIATED', 'CONTACTED', 'CANCELLED'] as const)(
      'throws BadRequestException when status is %s',
      async (status) => {
        contactRequestModel.findById.mockResolvedValue(
          mockRequest({ status }),
        );

        await expect(
          service.findConfirmedForUser(REQUEST_ID, USER_ID),
        ).rejects.toThrow(BadRequestException);
      },
    );

    it('rejects invalid IDs', async () => {
      await expect(
        service.findConfirmedForUser('bad', USER_ID),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.findConfirmedForUser(REQUEST_ID, 'bad'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('markContacted', () => {
    beforeEach(() => {
      contactRequestModel.findById.mockResolvedValue(mockRequest());
    });

    it('transitions INITIATED to CONTACTED as the owner', async () => {
      contactRequestModel.findOneAndUpdate.mockResolvedValue({
        _id: REQUEST_ID,
      });
      contactRequestModel.findById
        .mockReset()
        .mockResolvedValueOnce(mockRequest())
        .mockReturnValue(populatedQuery(populatedRequest));

      await service.markContacted(REQUEST_ID, {
        id: OWNER_ID,
        role: 'user',
      });

      expect(contactRequestModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: REQUEST_ID,
          status: { $in: ['INITIATED'] },
        }),
        {
          $set: { status: 'CONTACTED', contactedAt: expect.any(Date) },
        },
        { new: true },
      );
    });

    it('sets contactedAt without touching confirmedAt', async () => {
      contactRequestModel.findOneAndUpdate.mockResolvedValue({
        _id: REQUEST_ID,
      });
      contactRequestModel.findById
        .mockReset()
        .mockResolvedValueOnce(mockRequest())
        .mockReturnValue(populatedQuery(populatedRequest));

      await service.markContacted(REQUEST_ID, {
        id: OWNER_ID,
        role: 'user',
      });

      const update = contactRequestModel.findOneAndUpdate.mock.calls[0][1];
      expect(update.$set.contactedAt).toBeInstanceOf(Date);
      expect(update.$set).not.toHaveProperty('confirmedAt');
    });

    it('cannot overwrite contactedAt once CONTACTED', async () => {
      contactRequestModel.findById.mockResolvedValue(
        mockRequest({ status: 'CONTACTED' }),
      );
      contactRequestModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(
        service.markContacted(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
      ).rejects.toThrow(BadRequestException);
      expect(contactRequestModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          status: { $in: ['INITIATED'] },
        }),
        expect.anything(),
        expect.anything(),
      );
    });

    it('rejects when the request is no longer INITIATED', async () => {
      contactRequestModel.findById.mockResolvedValue(
        mockRequest({ status: 'CONTACTED' }),
      );
      contactRequestModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(
        service.markContacted(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('forbids the requester from marking contacted', async () => {
      await expect(
        service.markContacted(REQUEST_ID, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('confirm', () => {
    beforeEach(() => {
      contactRequestModel.findById.mockResolvedValue(mockRequest());
    });

    it('confirms an initiated request as the owner and sets confirmedAt', async () => {
      contactRequestModel.findOneAndUpdate.mockResolvedValue({
        _id: REQUEST_ID,
      });
      contactRequestModel.findById
        .mockReset()
        .mockResolvedValueOnce(mockRequest())
        .mockReturnValue(populatedQuery(populatedRequest));

      const result = await service.confirm(REQUEST_ID, {
        id: OWNER_ID,
        role: 'user',
      });

      const [filter, update] =
        contactRequestModel.findOneAndUpdate.mock.calls[0];
      expect(filter).toEqual(
        expect.objectContaining({
          _id: REQUEST_ID,
          status: { $in: ['INITIATED', 'CONTACTED'] },
        }),
      );
      expect(update.$set.status).toBe('CONFIRMED');
      expect(update.$set.confirmedAt).toBeInstanceOf(Date);
      expect(update.$set).not.toHaveProperty('contactedAt');
      expect(update.$unset).toEqual({ dedupeKey: 1 });
      expect(result).toEqual(populatedRequest);
    });

    it('clears dedupeKey so a new request can be created after confirmation', async () => {
      contactRequestModel.findOneAndUpdate.mockResolvedValue({
        _id: REQUEST_ID,
      });
      contactRequestModel.findById
        .mockReset()
        .mockResolvedValueOnce(mockRequest())
        .mockReturnValue(populatedQuery(populatedRequest));

      await service.confirm(REQUEST_ID, { id: OWNER_ID, role: 'user' });

      const [, update] = contactRequestModel.findOneAndUpdate.mock.calls[0];
      expect(update.$unset).toEqual({ dedupeKey: 1 });
    });

    it('cannot reopen a confirmed request to restore dedupeKey', async () => {
      contactRequestModel.findById.mockResolvedValue(
        mockRequest({ status: 'CONFIRMED' }),
      );
      contactRequestModel.findOneAndUpdate.mockResolvedValue(null);

      await expect(
        service.confirm(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.markContacted(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
      ).rejects.toThrow(BadRequestException);
      await expect(
        service.cancel(REQUEST_ID, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('forbids the requester from confirming', async () => {
      await expect(
        service.confirm(REQUEST_ID, { id: USER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it.each(['CONFIRMED', 'CANCELLED'] as const)(
      'rejects confirming a request already %s',
      async (status) => {
        contactRequestModel.findById.mockResolvedValue(
          mockRequest({ status }),
        );
        contactRequestModel.findOneAndUpdate.mockResolvedValue(null);

        await expect(
          service.confirm(REQUEST_ID, { id: OWNER_ID, role: 'user' }),
        ).rejects.toThrow(BadRequestException);
      },
    );
  });

  describe('cancel', () => {
    beforeEach(() => {
      contactRequestModel.findById.mockResolvedValue(mockRequest());
    });

    it('lets the requester cancel and clears the dedupe key', async () => {
      contactRequestModel.findOneAndUpdate.mockResolvedValue({
        _id: REQUEST_ID,
      });
      contactRequestModel.findById
        .mockReset()
        .mockResolvedValueOnce(mockRequest())
        .mockReturnValue(populatedQuery(populatedRequest));

      await service.cancel(REQUEST_ID, { id: USER_ID, role: 'user' });

      expect(contactRequestModel.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          _id: REQUEST_ID,
          status: { $in: ['INITIATED', 'CONTACTED'] },
        }),
        {
          $set: { status: 'CANCELLED' },
          $unset: { dedupeKey: 1 },
        },
        { new: true },
      );
    });

    it('forbids unrelated users from cancelling', async () => {
      await expect(
        service.cancel(REQUEST_ID, { id: OTHER_ID, role: 'user' }),
      ).rejects.toThrow(ForbiddenException);
    });

    it.each(['CONFIRMED', 'CANCELLED'] as const)(
      'rejects cancelling a request already %s',
      async (status) => {
        contactRequestModel.findById.mockResolvedValue(
          mockRequest({ status }),
        );
        contactRequestModel.findOneAndUpdate.mockResolvedValue(null);

        await expect(
          service.cancel(REQUEST_ID, { id: USER_ID, role: 'user' }),
        ).rejects.toThrow(BadRequestException);
      },
    );
  });
});
