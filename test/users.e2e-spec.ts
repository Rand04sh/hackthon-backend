import { getModelToken } from '@nestjs/mongoose';
import {
  ExecutionContext,
  INestApplication,
  Module,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { JwtAuthGuard } from './../src/auth/guards/jwt-auth.guard.js';
import { AssetCleanupService } from './../src/cloudinary/asset-cleanup.service.js';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
import { Property } from './../src/properties/schemas/property.schema.js';
import { User } from './../src/users/schemas/user.schema.js';
import { UsersController } from './../src/users/users.controller.js';
import { UsersService } from './../src/users/users.service.js';

const USER_ID = '64b64c5f2f1a2b3c4d5e6f70';
const OTHER_ID = '64b64c5f2f1a2b3c4d5e6f71';

const userModelMock = {
  create: vi.fn(),
  find: vi.fn(),
  findById: vi.fn(),
  findByIdAndDelete: vi.fn(),
  countDocuments: vi.fn(),
};

const propertyModelMock = {
  find: vi.fn(),
  updateMany: vi.fn(),
};

const assetCleanupMock = {
  recordPendingAssets: vi.fn().mockResolvedValue(undefined),
  deleteAssetsNow: vi.fn().mockResolvedValue([]),
};

const leanQuery = (result: unknown) => ({
  select: () => ({ lean: () => Promise.resolve(result) }),
  lean: () => Promise.resolve(result),
});

const listQuery = (result: unknown) => ({
  sort: () => ({
    skip: () => ({
      limit: () => ({
        select: () => ({ lean: () => Promise.resolve(result) }),
      }),
    }),
  }),
});

@Module({
  controllers: [UsersController],
  providers: [
    UsersService,
    { provide: getModelToken(User.name), useValue: userModelMock },
    { provide: getModelToken(Property.name), useValue: propertyModelMock },
    { provide: AssetCleanupService, useValue: assetCleanupMock },
  ],
})
class UsersTestModule {}

describe('Users API (e2e)', () => {
  let app: INestApplication;

  const auth = (id: string, role = 'user') => ({
    'x-user-id': id,
    'x-user-role': role,
  });

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [UsersTestModule],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context.switchToHttp().getRequest();
          const id = req.headers['x-user-id'];
          if (!id) {
            throw new UnauthorizedException();
          }
          req.user = { id, role: req.headers['x-user-role'] ?? 'user' };
          return true;
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  describe('authentication & authorization', () => {
    it('rejects unauthenticated requests with 401', async () => {
      await request(app.getHttpServer()).get('/users').expect(401);
      await request(app.getHttpServer()).get(`/users/${USER_ID}`).expect(401);
    });

    it('restricts GET /users to admins', async () => {
      userModelMock.find.mockReturnValue(
        listQuery([{ _id: USER_ID, email: 'awa@example.com' }]),
      );
      userModelMock.countDocuments.mockResolvedValue(1);

      await request(app.getHttpServer())
        .get('/users')
        .set(auth(USER_ID, 'user'))
        .expect(403);

      const res = await request(app.getHttpServer())
        .get('/users')
        .set(auth('admin-1', 'admin'))
        .expect(200);

      expect(res.body.data).toHaveLength(1);
      expect(res.body.meta.total).toBe(1);
      expect(res.body.data[0]).not.toHaveProperty('password');
    });
  });

  describe('GET /users/:id', () => {
    it('allows a user to view their own account', async () => {
      userModelMock.findById.mockReturnValue(
        leanQuery({ _id: USER_ID, email: 'awa@example.com' }),
      );

      const res = await request(app.getHttpServer())
        .get(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .expect(200);

      expect(res.body.email).toBe('awa@example.com');
    });

    it('forbids a user from viewing another account', async () => {
      await request(app.getHttpServer())
        .get(`/users/${OTHER_ID}`)
        .set(auth(USER_ID))
        .expect(403);
    });

    it('allows an admin to view any account', async () => {
      userModelMock.findById.mockReturnValue(
        leanQuery({ _id: OTHER_ID, email: 'other@example.com' }),
      );

      await request(app.getHttpServer())
        .get(`/users/${OTHER_ID}`)
        .set(auth('admin-1', 'admin'))
        .expect(200);
    });

    it('rejects a malformed id with 400 for admins', async () => {
      await request(app.getHttpServer())
        .get('/users/not-an-id')
        .set(auth('admin-1', 'admin'))
        .expect(400);
      expect(userModelMock.findById).not.toHaveBeenCalled();
    });
  });

  describe('PATCH /users/:id', () => {
    it('allows a user to update their own account', async () => {
      const doc = {
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({ _id: USER_ID, name: 'Awa New' }),
      };
      userModelMock.findById.mockResolvedValue(doc);

      const res = await request(app.getHttpServer())
        .patch(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .send({ name: 'Awa New' })
        .expect(200);

      expect(doc.set).toHaveBeenCalledWith('name', 'Awa New');
      expect(res.body.name).toBe('Awa New');
    });

    it('rejects updating the role field', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .send({ role: 'admin' })
        .expect(400);
    });

    it('rejects updating with an invalid email', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .send({ email: 'not-an-email' })
        .expect(400);
    });

    it('rejects updating with an empty name', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .send({ name: '' })
        .expect(400);
    });

    it('rejects updating with a password exceeding 72 bytes', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .send({ password: 'ا'.repeat(37) })
        .expect(400);
    });

    it('forbids updating another account', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${OTHER_ID}`)
        .set(auth(USER_ID))
        .send({ name: 'Hacked' })
        .expect(403);
    });
    it('allows an admin to update another account', async () => {
      const doc = {
        set: vi.fn(),
        save: vi.fn().mockResolvedValue(undefined),
        toObject: () => ({ _id: OTHER_ID, name: 'Updated Name' }),
      };
      userModelMock.findById.mockResolvedValue(doc);

      const res = await request(app.getHttpServer())
        .patch(`/users/${OTHER_ID}`)
        .set(auth('admin-1', 'admin'))
        .send({ name: 'Updated Name' })
        .expect(200);

      expect(doc.set).toHaveBeenCalledWith('name', 'Updated Name');
      expect(res.body.name).toBe('Updated Name');
    });
  });

  describe('DELETE /users/:id', () => {
    const mockSuccessfulRemoval = (id: string) => {
      userModelMock.findById.mockResolvedValue({
        _id: id,
        name: 'Awa',
        email: 'awa@example.com',
        deletedAt: undefined,
        save: vi.fn().mockResolvedValue(undefined),
      });
      propertyModelMock.find.mockReturnValue(leanQuery([]));
      propertyModelMock.updateMany.mockResolvedValue({ modifiedCount: 0 });
      assetCleanupMock.deleteAssetsNow.mockResolvedValue([]);
    };

    it('allows a user to delete their own account', async () => {
      mockSuccessfulRemoval(USER_ID);

      const res = await request(app.getHttpServer())
        .delete(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .expect(200);

      expect(res.body).toEqual({ deleted: true, failedAssetDeletions: [] });
      expect(propertyModelMock.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ deletedAt: null }),
        expect.objectContaining({ $set: expect.objectContaining({ deletedAt: expect.any(Date) }) }),
      );
      expect(assetCleanupMock.recordPendingAssets).toHaveBeenCalled();
      expect(userModelMock.findByIdAndDelete).not.toHaveBeenCalled();
    });

    it('forbids deleting another account', async () => {
      await request(app.getHttpServer())
        .delete(`/users/${OTHER_ID}`)
        .set(auth(USER_ID))
        .expect(403);
    });
    it('allows an admin to delete another account', async () => {
      mockSuccessfulRemoval(OTHER_ID);

      const res = await request(app.getHttpServer())
        .delete(`/users/${OTHER_ID}`)
        .set(auth('admin-1', 'admin'))
        .expect(200);

      expect(res.body).toEqual({ deleted: true, failedAssetDeletions: [] });
    });
    it('rejects deleting with a malformed user ID', async () => {
      await request(app.getHttpServer())
        .delete('/users/not-an-id')
        .set(auth('admin-1', 'admin'))
        .expect(400);

      expect(userModelMock.findById).not.toHaveBeenCalled();
      expect(propertyModelMock.find).not.toHaveBeenCalled();
    });
    it('returns 404 when deleting a non-existing user', async () => {
      userModelMock.findById.mockResolvedValue(null);

      await request(app.getHttpServer())
        .delete(`/users/${OTHER_ID}`)
        .set(auth('admin-1', 'admin'))
        .expect(404);
    });
  });
});
