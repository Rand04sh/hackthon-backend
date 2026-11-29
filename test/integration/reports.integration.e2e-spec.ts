import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Property } from '../../src/properties/schemas/property.schema.js';
import {
  attachProperty,
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  makeAdmin,
  propertyFields,
  seedAndToken,
  TestContext,
} from './test-app.js';

describe('Reports API (integration)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let propertyModel: Model<Property>;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    propertyModel = app.get<Model<Property>>(getModelToken(Property.name));
  });

  beforeEach(async () => {
    await clearDatabase(app);
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  async function createProperty(token: string) {
    const res = await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields(),
    ).expect(201);
    return res.body._id as string;
  }

  function postReport(
    token: string,
    propertyId: string,
    body: Record<string, unknown> = {},
  ) {
    return request(app.getHttpServer())
      .post('/reports')
      .set(authHeader(token))
      .send({ propertyId, reason: 'FAKE_LISTING', ...body });
  }

  async function createReport(
    token: string,
    propertyId: string,
    body: Record<string, unknown> = {},
  ) {
    return postReport(token, propertyId, body).expect(201);
  }

  async function getProperty(id: string) {
    return propertyModel.findById(id).lean();
  }

  it('creates a report on someone else\'s property', async () => {
    const owner = await seedAndToken(app, 'owner@test.dev');
    const reporter = await seedAndToken(app, 'reporter@test.dev');
    const propertyId = await createProperty(owner.token);

    const res = await createReport(reporter.token, propertyId, {
      details: 'looks fake',
    });
    expect(res.body.status).toBe('PENDING');
    expect(res.body.reason).toBe('FAKE_LISTING');
    expect(res.body.details).toBe('looks fake');
    expect(res.body.property._id).toBe(propertyId);
    expect(res.body.reporter._id).toBe(String(reporter.user._id));
  });

  it('rejects reporting your own property', async () => {
    const owner = await seedAndToken(app, 'self@test.dev');
    const propertyId = await createProperty(owner.token);
    await postReport(owner.token, propertyId).expect(403);
  });

  it('rejects reporting a missing property', async () => {
    const reporter = await seedAndToken(app, 'ghost@test.dev');
    await postReport(
      reporter.token,
      '64b64c5f2f1a2b3c4d5e6f72',
    ).expect(404);
  });

  it('rejects a duplicate pending report on the same property', async () => {
    const owner = await seedAndToken(app, 'dup-owner@test.dev');
    const reporter = await seedAndToken(app, 'dup@test.dev');
    const propertyId = await createProperty(owner.token);
    await createReport(reporter.token, propertyId);
    await postReport(reporter.token, propertyId).expect(409);
  });

  it('rejects reporterId/status spoofing in the create body', async () => {
    const owner = await seedAndToken(app, 'spoof-owner@test.dev');
    const reporter = await seedAndToken(app, 'spoof@test.dev');
    const propertyId = await createProperty(owner.token);
    await request(app.getHttpServer())
      .post('/reports')
      .set(authHeader(reporter.token))
      .send({
        propertyId,
        reason: 'OTHER',
        reporterId: '64b64c5f2f1a2b3c4d5e6f99',
        status: 'ACCEPTED',
      })
      .expect(400);
  });

  it('forbids non-admins from listing, viewing and reviewing reports', async () => {
    const owner = await seedAndToken(app, 'perm-owner@test.dev');
    const reporter = await seedAndToken(app, 'perm@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body._id as string;

    await request(app.getHttpServer())
      .get('/reports')
      .set(authHeader(reporter.token))
      .expect(403);
    await request(app.getHttpServer())
      .get(`/reports/${reportId}`)
      .set(authHeader(reporter.token))
      .expect(403);
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/accept`)
      .set(authHeader(reporter.token))
      .send({ action: 'NONE' })
      .expect(403);
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/reject`)
      .set(authHeader(reporter.token))
      .send({})
      .expect(403);
  });

  it('accepts with HIDE: hides the property and records the review', async () => {
    const owner = await seedAndToken(app, 'hide-owner@test.dev');
    const reporter = await seedAndToken(app, 'hide@test.dev');
    const adminToken = await makeAdmin(app, 'hide-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE', note: 'confirmed fake' })
      .expect(201);

    expect(res.body.status).toBe('ACCEPTED');
    expect(res.body.action).toBe('HIDE');
    expect(res.body.reviewNote).toBe('confirmed fake');
    expect(res.body.reviewedAt).toBeTruthy();
    expect(res.body.reviewedBy).toBeTruthy();
    const property = await getProperty(propertyId);
    expect(property?.status).toBe('hidden');
    expect(property?.hiddenByReport).toBe(true);
  });

  it('blocks owner confirm on a report-hidden property; admin unhide restores it', async () => {
    const owner = await seedAndToken(app, 'block-owner@test.dev');
    const reporter = await seedAndToken(app, 'block@test.dev');
    const adminToken = await makeAdmin(app, 'block-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(201);

    // Owner cannot self-reactivate a report-hidden listing.
    const confirmRes = await request(app.getHttpServer())
      .post(`/properties/${propertyId}/confirm`)
      .set(authHeader(owner.token))
      .expect(409);
    expect(confirmRes.body.message).toContain('report');
    expect((await getProperty(propertyId))?.status).toBe('hidden');

    // Owner cannot use the unhide path either.
    await request(app.getHttpServer())
      .post(`/properties/${propertyId}/unhide`)
      .set(authHeader(owner.token))
      .expect(403);

    // Admin unhide restores the listing and clears the flag.
    const unhideRes = await request(app.getHttpServer())
      .post(`/properties/${propertyId}/unhide`)
      .set(authHeader(adminToken))
      .expect(201);
    expect(unhideRes.body.status).toBe('active');
    const restored = await getProperty(propertyId);
    expect(restored?.status).toBe('active');
    expect(restored?.hiddenByReport).toBe(false);
  });

  it('does not flag listings hidden for other reasons', async () => {
    const owner = await seedAndToken(app, 'cron-owner@test.dev');
    const propertyId = await createProperty(owner.token);
    // Simulate a cron-hidden listing: hidden without the report flag.
    await propertyModel.findByIdAndUpdate(propertyId, { status: 'hidden' });

    // Owner confirm still works on cron-hidden listings.
    await request(app.getHttpServer())
      .post(`/properties/${propertyId}/confirm`)
      .set(authHeader(owner.token))
      .expect(201);
    expect((await getProperty(propertyId))?.status).toBe('active');

    // unhide rejects listings not hidden by a report.
    const adminToken = await makeAdmin(app, 'cron-admin@test.dev');
    await request(app.getHttpServer())
      .post(`/properties/${propertyId}/unhide`)
      .set(authHeader(adminToken))
      .expect(409);
  });

  it('unhide rejects deleted and rented properties', async () => {
    const owner = await seedAndToken(app, 'uh-owner@test.dev');
    const adminToken = await makeAdmin(app, 'uh-admin@test.dev');
    const deletedId = await createProperty(owner.token);
    const rentedId = await createProperty(owner.token, { title: 'rented one' });
    await propertyModel.findByIdAndUpdate(deletedId, {
      deletedAt: new Date(),
      hiddenByReport: true,
    });
    await propertyModel.findByIdAndUpdate(rentedId, {
      status: 'rented',
      hiddenByReport: true,
    });

    await request(app.getHttpServer())
      .post(`/properties/${deletedId}/unhide`)
      .set(authHeader(adminToken))
      .expect(404);
    await request(app.getHttpServer())
      .post(`/properties/${rentedId}/unhide`)
      .set(authHeader(adminToken))
      .expect(409);
  });

  it('accepts with DELETE: soft-deletes the property without touching Cloudinary', async () => {
    const owner = await seedAndToken(app, 'del-owner@test.dev');
    const reporter = await seedAndToken(app, 'del@test.dev');
    const adminToken = await makeAdmin(app, 'del-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    ctx.cloudinary.deleteImage.mockClear();

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(201);

    expect(res.body.status).toBe('ACCEPTED');
    expect(res.body.action).toBe('DELETE');
    const property = await getProperty(propertyId);
    expect(property?.deletedAt).toBeTruthy();
    expect(property?.hiddenByReport).toBe(false);
    expect(ctx.cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('accepts with NONE: property stays unchanged', async () => {
    const owner = await seedAndToken(app, 'none-owner@test.dev');
    const reporter = await seedAndToken(app, 'none@test.dev');
    const adminToken = await makeAdmin(app, 'none-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'NONE' })
      .expect(201);

    const property = await getProperty(propertyId);
    expect(property?.status).toBe('active');
    expect(property?.deletedAt).toBeFalsy();
    expect(property?.hiddenByReport).toBe(false);
  });

  it('rejects a report without changing the property', async () => {
    const owner = await seedAndToken(app, 'rej-owner@test.dev');
    const reporter = await seedAndToken(app, 'rej@test.dev');
    const adminToken = await makeAdmin(app, 'rej-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/reject`)
      .set(authHeader(adminToken))
      .send({ note: 'legitimate listing' })
      .expect(201);

    expect(res.body.status).toBe('REJECTED');
    expect(res.body.reviewNote).toBe('legitimate listing');
    expect(res.body.reviewedBy).toBeTruthy();
    expect((await getProperty(propertyId))?.status).toBe('active');
  });

  it('lists reports paginated for admins with filters', async () => {
    const owner = await seedAndToken(app, 'list-owner@test.dev');
    const reporter = await seedAndToken(app, 'list@test.dev');
    const adminToken = await makeAdmin(app, 'list-admin@test.dev');
    const p1 = await createProperty(owner.token);
    const p2 = await createProperty(owner.token, { title: 'second' });
    await createReport(reporter.token, p1);
    await createReport(reporter.token, p2, { reason: 'ALREADY_RENTED' });

    const res = await request(app.getHttpServer())
      .get('/reports?limit=1&filters[status]=PENDING')
      .set(authHeader(adminToken))
      .expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.meta.total).toBe(2);

    const filtered = await request(app.getHttpServer())
      .get('/reports?filters[reason]=ALREADY_RENTED')
      .set(authHeader(adminToken))
      .expect(200);
    expect(filtered.body.data).toHaveLength(1);
    expect(filtered.body.data[0].reason).toBe('ALREADY_RENTED');
  });

  it('prevents reviewing the same report twice', async () => {
    const owner = await seedAndToken(app, 'twice-owner@test.dev');
    const reporter = await seedAndToken(app, 'twice@test.dev');
    const adminToken = await makeAdmin(app, 'twice-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body._id as string;

    await request(app.getHttpServer())
      .post(`/reports/${reportId}/reject`)
      .set(authHeader(adminToken))
      .send({})
      .expect(201);
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'NONE' })
      .expect(409);
  });

  it('does not change a rented property status on HIDE', async () => {
    const owner = await seedAndToken(app, 'rent-owner@test.dev');
    const reporter = await seedAndToken(app, 'rent@test.dev');
    const adminToken = await makeAdmin(app, 'rent-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    await propertyModel.findByIdAndUpdate(propertyId, { status: 'rented' });
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(201);

    expect((await getProperty(propertyId))?.status).toBe('rented');
  });

  it('handles accept DELETE on an already-deleted property safely', async () => {
    const owner = await seedAndToken(app, 'gone-owner@test.dev');
    const reporter = await seedAndToken(app, 'gone@test.dev');
    const adminToken = await makeAdmin(app, 'gone-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    await propertyModel.findByIdAndUpdate(propertyId, {
      deletedAt: new Date(),
    });

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body._id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(201);
    expect(res.body.status).toBe('ACCEPTED');
  });

  it('allows a new report after the previous one was rejected', async () => {
    const owner = await seedAndToken(app, 're-owner@test.dev');
    const reporter = await seedAndToken(app, 're@test.dev');
    const adminToken = await makeAdmin(app, 're-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const first = await createReport(reporter.token, propertyId);
    await request(app.getHttpServer())
      .post(`/reports/${first.body._id}/reject`)
      .set(authHeader(adminToken))
      .send({})
      .expect(201);

    const second = await createReport(reporter.token, propertyId, {
      reason: 'OTHER',
    });
    expect(second.body.status).toBe('PENDING');
  });
});
