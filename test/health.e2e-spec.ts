import { INestApplication, Module } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { HealthController } from './../src/health/health.controller.js';

@Module({ controllers: [HealthController] })
class HealthTestModule {}

describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [HealthTestModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /health returns degraded with 503 when MongoDB is down', async () => {
    // No MongooseModule connection is registered in this test module,
    // so mongoose.connection.readyState is 0 (disconnected).
    const res = await request(app.getHttpServer()).get('/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      status: 'degraded',
      services: { mongodb: 'down' },
    });
    expect(res.body.timestamp).toBeDefined();
  });

  it('does not expose credentials or connection details', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    const body = JSON.stringify(res.body);

    expect(body).not.toContain('mongodb://');
    expect(body).not.toContain('mongodb+srv://');
    expect(body).not.toContain('password');
    expect(body).not.toContain('secret');
  });
});
