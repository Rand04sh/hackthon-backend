import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  seedAndToken,
  seedUser,
  TestContext,
} from './test-app.js';

// NOTE: /auth/register is rate-limited to 3 req/min and /auth/login to
// 5 req/min. This file stays within those budgets; other specs seed users
// directly via seedUser/seedAndToken instead of the HTTP endpoints.
describe('Auth & Health (integration)', () => {
  let ctx: TestContext;
  let app: INestApplication;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
  });

  beforeEach(async () => {
    await clearDatabase(app);
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  it('registers a new user', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Awa',
        email: 'awa@test.dev',
        password: 'password123',
      })
      .expect(201);
    expect(res.body.user).toMatchObject({
      email: 'awa@test.dev',
      role: 'seeker',
    });
    expect(res.body.user).not.toHaveProperty('password');
  });

  it('rejects duplicate email registration', async () => {
    await seedUser(app, 'dup@test.dev');
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'Dup',
        email: 'dup@test.dev',
        password: 'password123',
      })
      .expect(409);
  });

  it('logs in with valid credentials and returns a JWT', async () => {
    await seedUser(app, 'login@test.dev');
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'login@test.dev', password: 'password123' })
      .expect(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
  });

  it('rejects login with wrong credentials', async () => {
    await seedUser(app, 'bad@test.dev');
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'bad@test.dev', password: 'wrong-password' })
      .expect(401);
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@test.dev', password: 'password123' })
      .expect(401);
  });

  it('rejects protected routes without a JWT', async () => {
    await request(app.getHttpServer()).get('/auth/profile').expect(401);
    await request(app.getHttpServer()).get('/properties/my').expect(401);
    await request(app.getHttpServer()).get('/users').expect(401);
  });

  it('returns the profile for a valid JWT', async () => {
    const { token } = await seedAndToken(app, 'profile@test.dev');
    const res = await request(app.getHttpServer())
      .get('/auth/profile')
      .set(authHeader(token))
      .expect(200);
    expect(res.body).toMatchObject({ email: 'profile@test.dev' });
  });

  it('GET /health reports mongodb up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.services.mongodb).toBe('up');
  });
});
