import {
  INestApplication,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test, TestingModule } from '@nestjs/testing';
import { hashPassword } from './../src/common/utils/password.util.js';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
import { AuthController } from './../src/auth/auth.controller.js';
import { AuthService } from './../src/auth/auth.service.js';
import { JwtStrategy } from './../src/auth/strategies/jwt.strategy.js';
import { UsersService } from './../src/users/users.service.js';
import { vi } from 'vitest';
import request from 'supertest';

const TEST_SECRET = 'test-jwt-secret';
const USER_ID = '64b64c5f2f1a2b3c4d5e6f70';
const ADMIN_ID = '64b64c5f2f1a2b3c4d5e6f71';

const usersServiceMock = {
  create: vi.fn(),
  findByEmail: vi.fn(),
  findOne: vi.fn(),
};

@Module({
  imports: [
    PassportModule,
    JwtModule.register({
      secret: TEST_SECRET,
      signOptions: { expiresIn: '1h' },
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    JwtStrategy,
    { provide: UsersService, useValue: usersServiceMock },
    {
      provide: ConfigService,
      useValue: {
        get: (key: string) => (key === 'jwt.secret' ? TEST_SECRET : undefined),
        getOrThrow: (key: string) => {
          if (key !== 'jwt.secret') {
            throw new Error(`Missing config: ${key}`);
          }
          return TEST_SECRET;
        },
      },
    },
  ],
})
class AuthTestModule {}

describe('Auth (e2e)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let hashedPassword: string;

  beforeAll(async () => {
    hashedPassword = await hashPassword('password123');
  });

  beforeEach(async () => {
    vi.clearAllMocks();

    usersServiceMock.create.mockImplementation(async (dto) => ({
      _id: USER_ID,
      name: dto.name,
      email: dto.email,
      role: 'seeker',
    }));
    usersServiceMock.findByEmail.mockImplementation(async (email: string) =>
      email === 'awa@example.com'
        ? {
            _id: USER_ID,
            email: 'awa@example.com',
            role: 'seeker',
            password: hashedPassword,
          }
        : null,
    );
    usersServiceMock.findOne.mockImplementation(async (id: string) => {
      const users: Record<string, object> = {
        [USER_ID]: {
          _id: USER_ID,
          email: 'awa@example.com',
          role: 'seeker',
        },
        [ADMIN_ID]: {
          _id: ADMIN_ID,
          email: 'boss@example.com',
          role: 'admin',
        },
      };
      return users[id] ?? null;
    });

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AuthTestModule],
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
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('registers a new user without a password in the response', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'Awa', email: 'awa@example.com', password: 'password123' })
      .expect(201)
      .expect((res) => {
        expect(res.body.user.email).toBe('awa@example.com');
        expect(res.body.user).not.toHaveProperty('password');
      });
  });

  it('rejects registration with a weak password', () => {
    return request(app.getHttpServer())
      .post('/auth/register')
      .send({ name: 'Awa', email: 'awa@example.com', password: 'short' })
      .expect(400);
  });
  it('rejects registration with an unauthorized role field', () => {
  return request(app.getHttpServer())
    .post('/auth/register')
    .send({
      name: 'Awa',
      email: 'awa@example.com',
      password: 'password123',
      role: 'admin',
    })
    .expect(400);
});
it('rejects registration with an invalid email', () => {
  return request(app.getHttpServer())
    .post('/auth/register')
    .send({
      name: 'Awa',
      email: 'not-an-email',
      password: 'password123',
    })
    .expect(400);
});
it('rejects registration with an empty name', () => {
  return request(app.getHttpServer())
    .post('/auth/register')
    .send({
      name: '',
      email: 'awa@example.com',
      password: 'password123',
    })
    .expect(400);
});

 it('logs in with valid credentials and returns an access token', () => {
  return request(app.getHttpServer())
    .post('/auth/login')
    .send({ email: 'awa@example.com', password: 'password123' })
    .expect(200)
    .expect((res) => {
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body).not.toHaveProperty('password');
    });
});

  it('rejects login with a wrong password', () => {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'awa@example.com', password: 'wrong-password' })
      .expect(401)
      .expect((res) => {
        expect(res.body.statusCode).toBe(401);
        expect(res.body.message).toBe('Invalid credentials');
      });
  });

  it('rejects login for an unknown email', () => {
    return request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'password123' })
      .expect(401);
  });

  it('rejects the protected route without a token', () => {
    return request(app.getHttpServer()).get('/auth/profile').expect(401);
  });

  it('returns the user profile with a valid token', async () => {
    const token = await jwtService.signAsync({
      sub: USER_ID,
      email: 'awa@example.com',
      role: 'seeker',
    });

    return request(app.getHttpServer())
      .get('/auth/profile')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body).toMatchObject({
          id: USER_ID,
          email: 'awa@example.com',
          role: 'seeker',
        });
      });
  });

  it('rejects the admin endpoint without a token', () => {
    return request(app.getHttpServer()).get('/auth/admin').expect(401);
  });

  it('rejects the admin endpoint for a regular user', async () => {
    const token = await jwtService.signAsync({
      sub: USER_ID,
      email: 'awa@example.com',
      role: 'seeker',
    });

    return request(app.getHttpServer())
      .get('/auth/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(403);
  });

  it('allows the admin endpoint for an admin', async () => {
    const token = await jwtService.signAsync({
      sub: ADMIN_ID,
      email: 'boss@example.com',
      role: 'admin',
    });

    return request(app.getHttpServer())
      .get('/auth/admin')
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
      .expect((res) => {
        expect(res.body.message).toBe('Welcome, admin');
      });
  });
  it('rejects registration with a password exceeding 72 bytes', () => {
  return request(app.getHttpServer())
    .post('/auth/register')
    .send({
      name: 'Awa',
      email: 'awa@example.com',
      password: 'ا'.repeat(37),
    })
    .expect(400);
});

it('rejects login with a password exceeding 72 bytes', () => {
  return request(app.getHttpServer())
    .post('/auth/login')
    .send({
      email: 'awa@example.com',
      password: 'ا'.repeat(37),
    })
    .expect(400);
});
});
