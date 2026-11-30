import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import helmet from 'helmet';
import request from 'supertest';
import { AppModule } from './../src/app.module.js';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
import { setupSwagger } from './../src/swagger.js';

describe('Swagger & security headers (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.getHttpAdapter().getInstance().set('query parser', 'extended');
    app.use(helmet());
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    setupSwagger(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('serves Swagger UI at /api/docs', () => {
    return request(app.getHttpServer()).get('/api/docs').expect(200);
  });

  it('serves the OpenAPI document with all routes', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const { paths, components } = res.body;
    for (const path of [
      '/auth/register',
      '/auth/login',
      '/auth/profile',
      '/auth/admin',
      '/users',
      '/users/{id}',
      '/health',
    ]) {
      expect(paths).toHaveProperty(path);
    }
    expect(components.schemas).toHaveProperty('UpdateUserDto');
    expect(components.schemas).toHaveProperty('LoginDto');
    expect(components.schemas).toHaveProperty('RegisterDto');
    expect(components.securitySchemes).toHaveProperty('access-token');
  });

  it('marks protected endpoints as requiring a bearer token', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    expect(res.body.paths['/auth/profile'].get.security).toEqual([
      { 'access-token': [] },
    ]);
    expect(res.body.paths['/auth/admin'].get.security).toEqual([
      { 'access-token': [] },
    ]);
    expect(res.body.paths['/users'].get.security).toEqual([
      { 'access-token': [] },
    ]);
    expect(res.body.paths['/auth/login'].post.security).toBeUndefined();
  });

  it('sets Helmet security headers', async () => {
    const res = await request(app.getHttpServer()).get('/health');

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});
