import { getModelToken } from '@nestjs/mongoose';
import {
  INestApplication,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { vi } from 'vitest';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
import { User } from './../src/users/schemas/user.schema.js';
import { UsersController } from './../src/users/users.controller.js';
import { UsersService } from './../src/users/users.service.js';

const VALID_ID = '64b64c5f2f1a2b3c4d5e6f70';

const userModelMock = {
  create: vi.fn(),
  find: vi.fn(),
  findById: vi.fn(),
  findByIdAndDelete: vi.fn(),
};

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

  beforeEach(async () => {
    vi.clearAllMocks();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [UsersTestModule],
    }).compile();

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

  it('creates a user and never returns the password', async () => {
    userModelMock.create.mockResolvedValue({
      toObject: () => ({
        _id: VALID_ID,
        name: 'Awa',
        email: 'awa@example.com',
        role: 'user',
        password: 'hashed',
      }),
    });

    const res = await request(app.getHttpServer())
      .post('/users')
      .send({ name: 'Awa', email: 'awa@example.com', password: 'password123' })
      .expect(201);

    expect(res.body).not.toHaveProperty('password');
    expect(res.body.email).toBe('awa@example.com');
  });

  it('rejects an invalid email with 400', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({ name: 'Awa', email: 'not-an-email', password: 'password123' })
      .expect(400);
    expect(userModelMock.create).not.toHaveBeenCalled();
  });

  it('rejects a weak password with 400', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({ name: 'Awa', email: 'awa@example.com', password: 'short' })
      .expect(400);
  });

  it('returns 409 on duplicate email', async () => {
    userModelMock.create.mockRejectedValue({ code: 11000 });

    await request(app.getHttpServer())
      .post('/users')
      .send({ name: 'Awa', email: 'awa@example.com', password: 'password123' })
      .expect(409)
      .expect((res) => {
        expect(res.body.message).toBe('Email already in use');
      });
  });

  it('lists users', async () => {
    userModelMock.find.mockReturnValue({
      lean: () =>
        Promise.resolve([{ _id: VALID_ID, email: 'awa@example.com' }]),
    });

    const res = await request(app.getHttpServer()).get('/users').expect(200);

    expect(res.body).toHaveLength(1);
    expect(res.body[0]).not.toHaveProperty('password');
  });

  it('rejects a malformed id with 400', async () => {
    await request(app.getHttpServer()).get('/users/not-an-id').expect(400);
    expect(userModelMock.findById).not.toHaveBeenCalled();
  });

  it('returns 404 for a missing user', async () => {
    userModelMock.findById.mockReturnValue({
      lean: () => Promise.resolve(null),
    });

    await request(app.getHttpServer())
      .get(`/users/${VALID_ID}`)
      .expect(404);
  });

  it('updates a user', async () => {
    const doc = {
      set: vi.fn(),
      save: vi.fn().mockResolvedValue(undefined),
      toObject: () => ({ _id: VALID_ID, name: 'Awa New', role: 'user' }),
    };
    userModelMock.findById.mockResolvedValue(doc);

    const res = await request(app.getHttpServer())
      .patch(`/users/${VALID_ID}`)
      .send({ name: 'Awa New' })
      .expect(200);

    expect(doc.set).toHaveBeenCalledWith('name', 'Awa New');
    expect(res.body.name).toBe('Awa New');
  });

  it('deletes a user', async () => {
    userModelMock.findByIdAndDelete.mockReturnValue({
      lean: () => Promise.resolve({ _id: VALID_ID }),
    });

    const res = await request(app.getHttpServer())
      .delete(`/users/${VALID_ID}`)
      .expect(200);

    expect(res.body).toEqual({ deleted: true });
  });
});
