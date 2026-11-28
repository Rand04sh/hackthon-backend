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
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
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
};

const leanQuery = (result: unknown) => ({
  select: () => ({ lean: () => Promise.resolve(result) }),
  lean: () => Promise.resolve(result),
});

@Module({
  controllers: [UsersController],
  providers: [
    UsersService,
    { provide: getModelToken(User.name), useValue: userModelMock },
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
      await request(app.getHttpServer())
        .get(`/users/${USER_ID}`)
        .expect(401);
    });

    it('restricts GET /users to admins', async () => {
      userModelMock.find.mockReturnValue(
        leanQuery([{ _id: USER_ID, email: 'awa@example.com' }]),
      );

      await request(app.getHttpServer())
        .get('/users')
        .set(auth(USER_ID, 'user'))
        .expect(403);

      const res = await request(app.getHttpServer())
        .get('/users')
        .set(auth('admin-1', 'admin'))
        .expect(200);

      expect(res.body).toHaveLength(1);
      expect(res.body[0]).not.toHaveProperty('password');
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

    it('forbids updating another account', async () => {
      await request(app.getHttpServer())
        .patch(`/users/${OTHER_ID}`)
        .set(auth(USER_ID))
        .send({ name: 'Hacked' })
        .expect(403);
    });
  });

  describe('DELETE /users/:id', () => {
    it('allows a user to delete their own account', async () => {
      userModelMock.findByIdAndDelete.mockReturnValue(
        leanQuery({ _id: USER_ID }),
      );

      const res = await request(app.getHttpServer())
        .delete(`/users/${USER_ID}`)
        .set(auth(USER_ID))
        .expect(200);

      expect(res.body).toEqual({ deleted: true });
    });

    it('forbids deleting another account', async () => {
      await request(app.getHttpServer())
        .delete(`/users/${OTHER_ID}`)
        .set(auth(USER_ID))
        .expect(403);
    });
  });
});
