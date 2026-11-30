import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import {
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { AdminBootstrapService } from './admin-bootstrap.service.js';
import { User, UserSchema } from '../users/schemas/user.schema.js';
import { Types } from 'mongoose';

const VALID_INPUT = {
  name: 'Root Admin',
  email: 'Admin@Example.com',
  password: 'super-secret-password',
};

describe('AdminBootstrapService', () => {
  let service: AdminBootstrapService;

  const userModel = {
    init: vi.fn(),
    countDocuments: vi.fn(),
    create: vi.fn(),
  };

  const lockCollection = {
    insertOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    deleteOne: vi.fn(),
  };

  const connection = {
    getClient: vi.fn().mockReturnValue({
      db: vi.fn().mockReturnValue({
        collection: vi.fn().mockReturnValue(lockCollection),
      }),
    }),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    connection.getClient().db().collection.mockReturnValue(lockCollection);
    userModel.init.mockResolvedValue(undefined);
    userModel.countDocuments.mockResolvedValue(0);
    userModel.create.mockResolvedValue({ _id: 'admin-id' });
    lockCollection.insertOne.mockResolvedValue({ insertedId: 'first-admin' });
    lockCollection.findOneAndUpdate.mockResolvedValue(null);
    lockCollection.deleteOne.mockResolvedValue({ deletedCount: 1 });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminBootstrapService,
        { provide: getModelToken(User.name), useValue: userModel },
        { provide: getConnectionToken(), useValue: connection },
      ],
    }).compile();

    service = module.get<AdminBootstrapService>(AdminBootstrapService);
  });

  it('creates the first admin with role admin', async () => {
    const result = await service.bootstrapAdmin(VALID_INPUT);

    expect(result).toEqual({ created: true, email: 'admin@example.com' });
    expect(userModel.create).toHaveBeenCalledWith({
      name: 'Root Admin',
      email: 'admin@example.com',
      password: VALID_INPUT.password,
      role: 'admin',
      bootstrapped: 'first-admin',
    });
    expect(lockCollection.insertOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: 'first-admin',
        token: expect.any(Types.ObjectId),
      }),
    );
  });

  it('refuses to create an admin when one already exists', async () => {
    userModel.countDocuments.mockResolvedValue(1);

    await expect(service.bootstrapAdmin(VALID_INPUT)).rejects.toThrow(
      ConflictException,
    );
    expect(lockCollection.insertOne).not.toHaveBeenCalled();
    expect(userModel.create).not.toHaveBeenCalled();
  });

  it('rejects when another bootstrap holds a fresh lock (concurrency)', async () => {
    lockCollection.insertOne.mockRejectedValue({ code: 11000 });
    lockCollection.findOneAndUpdate.mockResolvedValue(null);

    await expect(service.bootstrapAdmin(VALID_INPUT)).rejects.toThrow(
      ConflictException,
    );
    expect(userModel.create).not.toHaveBeenCalled();
  });

  it('reclaims a stale lock left by a crashed run', async () => {
    lockCollection.insertOne.mockRejectedValue({ code: 11000 });
    lockCollection.findOneAndUpdate.mockResolvedValue({
      _id: 'first-admin',
      lockedAt: new Date(),
    });

    await service.bootstrapAdmin(VALID_INPUT);
    expect(userModel.create).toHaveBeenCalled();
  });

  it('lets only one of two concurrent bootstraps win the lock', async () => {
    let inserted = false;
    lockCollection.insertOne.mockImplementation(async () => {
      if (inserted) {
        throw { code: 11000 };
      }
      inserted = true;
      return { insertedId: 'first-admin' };
    });
    lockCollection.findOneAndUpdate.mockResolvedValue(null);

    const results = await Promise.allSettled([
      service.bootstrapAdmin(VALID_INPUT),
      service.bootstrapAdmin({
        ...VALID_INPUT,
        email: 'second@example.com',
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(userModel.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['missing name', { ...VALID_INPUT, name: undefined }],
    ['missing email', { ...VALID_INPUT, email: undefined }],
    ['invalid email', { ...VALID_INPUT, email: 'not-an-email' }],
    ['missing password', { ...VALID_INPUT, password: undefined }],
    ['short password', { ...VALID_INPUT, password: 'short' }],
    ['too-long password', { ...VALID_INPUT, password: 'x'.repeat(73) }],
  ])('rejects invalid input: %s', async (_label, input) => {
    await expect(service.bootstrapAdmin(input)).rejects.toThrow(
      BadRequestException,
    );
    expect(userModel.countDocuments).not.toHaveBeenCalled();
    expect(lockCollection.insertOne).not.toHaveBeenCalled();
  });

  it('never logs the password', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log');
    const errorSpy = vi.spyOn(Logger.prototype, 'error');
    const warnSpy = vi.spyOn(Logger.prototype, 'warn');

    await service.bootstrapAdmin(VALID_INPUT);

    const logged = [
      ...logSpy.mock.calls,
      ...errorSpy.mock.calls,
      ...warnSpy.mock.calls,
    ].flat();
    expect(logged.some((arg) => String(arg).includes(VALID_INPUT.password))).toBe(
      false,
    );
    logSpy.mockRestore();
    errorSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it('releases the lock and maps duplicate email to ConflictException', async () => {
    userModel.create.mockRejectedValue({ code: 11000 });

    await expect(service.bootstrapAdmin(VALID_INPUT)).rejects.toThrow(
      ConflictException,
    );
    expect(lockCollection.deleteOne).toHaveBeenCalledWith({
      _id: 'first-admin',
      token: expect.any(Types.ObjectId),
    });
  });

  it('releases the lock on unexpected creation failure', async () => {
    userModel.create.mockRejectedValue(new Error('mongo down'));

    await expect(service.bootstrapAdmin(VALID_INPUT)).rejects.toThrow(
      'mongo down',
    );
    expect(lockCollection.deleteOne).toHaveBeenCalledWith({
      _id: 'first-admin',
      token: expect.any(Types.ObjectId),
    });
  });

  it('a stale worker cannot create a second admin after losing the lock', async () => {
    // Audit scenario: worker A held the lock, stalled past the TTL, and
    // worker B reclaimed it and created the admin. When A resumes, its
    // insert hits the unique bootstrap index — the service surfaces a
    // Conflict instead of a second admin, and A's cleanup cannot remove
    // B's lock because the delete is scoped to A's own token.
    lockCollection.insertOne.mockRejectedValue({ code: 11000 });
    lockCollection.findOneAndUpdate.mockResolvedValue({
      _id: 'first-admin',
      lockedAt: new Date(),
    });
    userModel.create.mockRejectedValue({
      code: 11000,
      keyPattern: { bootstrapped: 1 },
    });

    await expect(service.bootstrapAdmin(VALID_INPUT)).rejects.toThrow(
      'An admin account already exists',
    );
    // The lock release is fenced by A's unique token — it cannot delete
    // the lock document now owned by B.
    const [filter] = lockCollection.deleteOne.mock.calls[0];
    expect(filter).toEqual({
      _id: 'first-admin',
      token: expect.any(Types.ObjectId),
    });
  });

  it('waits for index readiness before counting or creating the admin', async () => {
    await service.bootstrapAdmin(VALID_INPUT);

    expect(userModel.init).toHaveBeenCalledTimes(1);
    const initOrder = userModel.init.mock.invocationCallOrder[0];
    const countOrder = userModel.countDocuments.mock.invocationCallOrder[0];
    const createOrder = userModel.create.mock.invocationCallOrder[0];
    expect(initOrder).toBeLessThan(countOrder);
    expect(initOrder).toBeLessThan(createOrder);
  });

  it('enforces at most one bootstrap admin via a unique partial index', () => {
    const indexes = UserSchema.indexes() as [
      Record<string, unknown>,
      Record<string, unknown>,
    ][];
    const bootstrapIndex = indexes.find(
      ([fields]) => fields.bootstrapped === 1,
    );
    expect(bootstrapIndex).toBeDefined();
    const [, options] = bootstrapIndex!;
    expect(options.unique).toBe(true);
    expect(options.partialFilterExpression).toEqual({
      bootstrapped: 'first-admin',
      deletedAt: null,
    });
  });
});
