import { INestApplication, ValidationPipe } from '@nestjs/common';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { vi } from 'vitest';
import { ensureIsolatedTestMongoUri } from '../test-db-guard.js';
import { AppModule } from '../../src/app.module.js';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter.js';
import { CloudinaryService } from '../../src/cloudinary/cloudinary.service.js';
import { User, type UserDocument } from '../../src/users/schemas/user.schema.js';

export interface TestContext {
  app: INestApplication;
  cloudinary: ReturnType<typeof createCloudinaryMock>;
  module: TestingModule;
}

export function createCloudinaryMock() {
  let counter = 0;
  return {
    uploadImage: vi.fn(async () => ({
      secureUrl: `https://res.cloudinary.com/test/image/upload/v1/shafaf/properties/img-${++counter}.jpg`,
      publicId: `shafaf/properties/img-${counter}`,
    })),
    uploadPrivateDocument: vi.fn(async () => ({
      publicId: `shafaf/verifications/doc-${++counter}`,
      resourceType: 'raw',
      format: 'pdf',
    })),
    deleteImage: vi.fn(
      async (_publicId: string, _resourceType: string) => ({
        deleted: true,
      }),
    ),
    getSignedDocumentUrl: vi.fn(
      () =>
        'https://api.cloudinary.com/v1_1/test/raw/download?signature=test&expires_at=9999999999',
    ),
  };
}

export async function createTestApp(): Promise<TestContext> {
  // Spec files run in parallel workers against the same MongoDB server.
  // Give each worker its own database so clearDatabase() in one file can
  // never wipe data another file is using. The guard also rejects any
  // non-local or non-test URI before the app (and its Mongo connection)
  // is created. Idempotent: the Vitest setup file already applied it.
  ensureIsolatedTestMongoUri();

  const cloudinary = createCloudinaryMock();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(CloudinaryService)
    .useValue(cloudinary)
    .compile();

  const app = moduleRef.createNestApplication();
  // Mirror main.ts: nested query params like filters[status]=x need the
  // extended (qs) parser, which is not the Express default.
  app.getHttpAdapter().getInstance().set('query parser', 'extended');
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  await app.init();

  return { app, cloudinary, module: moduleRef };
}

export async function clearDatabase(app: INestApplication): Promise<void> {
  const connection = app.get<Connection>(getConnectionToken());
  const collections = await connection.db?.collections();
  for (const collection of collections ?? []) {
    await collection.deleteMany({});
  }
}

export async function closeTestApp(ctx: TestContext): Promise<void> {
  await ctx.app.close();
  await ctx.module.close();
}

export async function registerUser(
  app: INestApplication,
  email: string,
  password = 'password123',
) {
  const registerRes = await request(app.getHttpServer())
    .post('/auth/register')
    .send({ name: email.split('@')[0], email, password })
    .expect(201);
  return registerRes.body;
}

export async function loginUser(
  app: INestApplication,
  email: string,
  password = 'password123',
): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email, password })
    .expect(200);
  return res.body.accessToken as string;
}

export async function registerAndLogin(
  app: INestApplication,
  email: string,
  password = 'password123',
): Promise<{ token: string; user: Record<string, unknown> }> {
  const user = await registerUser(app, email, password);
  const token = await loginUser(app, email, password);
  return { token, user };
}

const jwtService = new JwtService();

/**
 * Seeds a user directly in MongoDB. /auth/register is rate-limited to
 * 3 req/min and /auth/login to 5 req/min, so most specs bypass the HTTP
 * auth endpoints and sign JWTs locally with the same payload shape.
 */
export async function seedUser(
  app: INestApplication,
  email: string,
  role: 'seeker' | 'owner' | 'admin' = 'seeker',
): Promise<UserDocument> {
  const userModel = app.get<Model<User>>(getModelToken(User.name));
  return userModel.create({
    name: email.split('@')[0],
    email,
    password: 'password123',
    role,
  });
}

export async function tokenFor(user: UserDocument): Promise<string> {
  return jwtService.signAsync(
    { sub: String(user._id), email: user.email, role: user.role },
    {
      secret: process.env.JWT_SECRET,
      expiresIn: '1h',
    },
  );
}

export async function seedAndToken(
  app: INestApplication,
  email: string,
  role: 'seeker' | 'owner' | 'admin' = 'seeker',
): Promise<{ token: string; user: UserDocument }> {
  const user = await seedUser(app, email, role);
  return { token: await tokenFor(user), user };
}

export async function makeAdmin(
  app: INestApplication,
  email: string,
): Promise<string> {
  const { token } = await seedAndToken(app, email, 'admin');
  return token;
}

export function authHeader(token: string) {
  return { Authorization: `Bearer ${token}` };
}

export const JPEG_BUFFER = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(64, 0x41),
]);

export const PDF_BUFFER = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF',
);

export function propertyFields(overrides: Record<string, string> = {}) {
  return {
    title: 'شقة للإيجار',
    propertyType: 'family',
    listingType: 'rent',
    neighborhood: 'الزقزقانية',
    price: '50000',
    currency: 'SYP',
    area: '120',
    floor: '2',
    ...overrides,
  };
}

export function attachProperty(
  req: request.Test,
  fields: Record<string, string>,
  images: { buffer: Buffer; filename: string; contentType: string }[] = [],
) {
  let r = req;
  for (const [key, value] of Object.entries(fields)) {
    r = r.field(key, value);
  }
  for (const image of images) {
    r = r.attach('images', image.buffer, {
      filename: image.filename,
      contentType: image.contentType,
    });
  }
  return r;
}
