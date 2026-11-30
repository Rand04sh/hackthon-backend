import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Types, type Connection, type Model } from 'mongoose';
import { User } from '../users/schemas/user.schema.js';

const BOOTSTRAP_LOCK_ID = 'first-admin';
const BOOTSTRAP_LOCK_TTL_MS = 5 * 60 * 1000;
const BOOTSTRAPPED_MARKER = 'first-admin';
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

export interface BootstrapAdminInput {
  name?: string;
  email?: string;
  password?: string;
}

interface BootstrapLockDoc {
  _id: string;
  lockedAt: Date;
  token: Types.ObjectId;
}

@Injectable()
export class AdminBootstrapService {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    @InjectModel(User.name) private userModel: Model<User>,
    @InjectConnection() private connection: Connection,
  ) {}

  async bootstrapAdmin(input: BootstrapAdminInput) {
    const { name, email, password } = this.validate(input);

    // Wait until Mongoose has finished building indexes (including the
    // unique_bootstrap_admin partial index) before touching any document —
    // autoIndex alone does not guarantee the index exists before create().
    await this.userModel.init();

    const adminCount = await this.userModel.countDocuments({
      role: 'admin',
      deletedAt: null,
    });
    if (adminCount > 0) {
      throw new ConflictException('An admin account already exists');
    }

    const lock = this.bootstrapLock();
    const token = await this.acquireLock(lock);

    try {
      // The User schema pre-save hook hashes the password with the same
      // bcrypt mechanism used by regular registration. The `bootstrapped`
      // marker is guarded by a unique partial index — even a stale worker
      // that lost the lock cannot insert a second bootstrap admin.
      await this.userModel.create({
        name,
        email,
        password,
        role: 'admin',
        bootstrapped: BOOTSTRAPPED_MARKER,
      });
    } catch (error) {
      // Release only OUR lock — a newer owner's lock must survive.
      await lock
        .deleteOne({ _id: BOOTSTRAP_LOCK_ID, token })
        .catch(() => undefined);
      this.throwIfDuplicateKey(error);
      throw error;
    }

    this.logger.log(`First admin account created for ${email}`);
    return { created: true, email };
  }

  private bootstrapLock() {
    return this.connection
      .getClient()
      .db()
      .collection<BootstrapLockDoc>('admin_bootstraps');
  }

  private async acquireLock(
    lock: ReturnType<AdminBootstrapService['bootstrapLock']>,
  ): Promise<Types.ObjectId> {
    const now = new Date();
    const token = new Types.ObjectId();
    try {
      await lock.insertOne({ _id: BOOTSTRAP_LOCK_ID, lockedAt: now, token });
      return token;
    } catch (error) {
      if (!this.isDuplicateKey(error)) {
        throw error;
      }
    }
    // The lock exists: only a stale lock (crashed previous run) may be
    // reclaimed — the conditional update is atomic, so two runners cannot
    // both win it.
    const staleBefore = new Date(Date.now() - BOOTSTRAP_LOCK_TTL_MS);
    const reclaimed = await lock.findOneAndUpdate(
      { _id: BOOTSTRAP_LOCK_ID, lockedAt: { $lt: staleBefore } },
      { $set: { lockedAt: now, token } },
    );
    if (!reclaimed) {
      throw new ConflictException('Admin bootstrap is already in progress');
    }
    return token;
  }

  private validate(input: BootstrapAdminInput) {
    const name = input.name?.trim();
    const email = input.email?.trim().toLowerCase();
    const password = input.password;

    if (!name) {
      throw new BadRequestException('ADMIN_NAME is required');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('ADMIN_EMAIL must be a valid email');
    }
    if (!password || password.length < MIN_PASSWORD_LENGTH) {
      throw new BadRequestException(
        `ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`,
      );
    }
    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
      throw new BadRequestException('ADMIN_PASSWORD is too long');
    }
    return { name, email, password };
  }

  private isDuplicateKey(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code: number }).code === 11000
    );
  }

  private throwIfDuplicateKey(error: unknown) {
    if (!this.isDuplicateKey(error)) {
      return;
    }
    const keyPattern =
      (error as { keyPattern?: Record<string, unknown> }).keyPattern ?? {};
    if ('bootstrapped' in keyPattern) {
      // A newer bootstrap already created the admin — this stale attempt
      // must not produce a second one.
      throw new ConflictException('An admin account already exists');
    }
    throw new ConflictException('Email already in use');
  }
}
