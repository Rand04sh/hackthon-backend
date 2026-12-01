import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ContactRequest } from '../../src/contact-requests/schemas/contact-request.schema.js';
import { Property } from '../../src/properties/schemas/property.schema.js';
import { Report } from '../../src/reports/schemas/report.schema.js';
import { Review } from '../../src/reviews/schemas/review.schema.js';
import {
  attachProperty,
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  JPEG_BUFFER,
  makeAdmin,
  propertyFields,
  seedAndToken,
  TestContext,
} from './test-app.js';

describe('Account deletion preserves history (integration)', () => {
  let ctx: TestContext;
  let app: INestApplication;
  let propertyModel: Model<Property>;
  let contactRequestModel: Model<ContactRequest>;
  let reviewModel: Model<Review>;
  let reportModel: Model<Report>;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    propertyModel = app.get<Model<Property>>(getModelToken(Property.name));
    contactRequestModel = app.get<Model<ContactRequest>>(
      getModelToken(ContactRequest.name),
    );
    reviewModel = app.get<Model<Review>>(getModelToken(Review.name));
    reportModel = app.get<Model<Report>>(getModelToken(Report.name));
  });

  beforeEach(async () => {
    await clearDatabase(app);
  });

  afterAll(async () => {
    await closeTestApp(ctx);
  });

  async function createPropertyWithImage(token: string) {
    const res = await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields({ title: 'شقةية' }),
    )
      .attach('images', JPEG_BUFFER, {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    return (res.body.id ?? res.body._id) as string;
  }

  async function seedHistory(ownerToken: string, propertyId: string) {
    const reviewer = await seedAndToken(app, 'reviewer@test.dev');
    const reporter = await seedAndToken(app, 'reporter@test.dev');

    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'WHATSAPP' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(ownerToken))
      .expect(200);
    const review = await request(app.getHttpServer())
      .post('/reviews')
      .set(authHeader(reviewer.token))
      .send({ contactRequestId: cr.body._id, rating: 4, comment: 'ok' })
      .expect(201);
    const report = await request(app.getHttpServer())
      .post('/reports')
      .set(authHeader(reporter.token))
      .send({ propertyId, reason: 'OTHER', details: 'check it' })
      .expect(201);
    return { reviewer, reporter, crId: cr.body._id as string, review, report };
  }

  it('soft-deletes properties, keeps history and cleans Cloudinary assets', async () => {
    const owner = await seedAndToken(app, 'owner@test.dev', 'owner');
    const adminToken = await makeAdmin(app, 'admin@test.dev');
    const other = await seedAndToken(app, 'other@test.dev', 'owner');
    const propertyId = await createPropertyWithImage(owner.token);
    const otherPropertyId = await createPropertyWithImage(other.token);
    const { reviewer, crId, review, report } = await seedHistory(
      owner.token,
      propertyId,
    );
    ctx.cloudinary.deleteImage.mockClear();

    const del = await request(app.getHttpServer())
      .delete(`/users/${String(owner.user._id)}`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(del.body.deleted).toBe(true);

    // Property document is preserved with deletedAt set.
    const property = await propertyModel.findById(propertyId).lean();
    expect(property).toBeTruthy();
    expect(property?.deletedAt).toBeInstanceOf(Date);
    expect(property?.title).toBe('شقةية');
    expect(property?.images).toHaveLength(1);

    // Cloudinary assets were deleted through AssetCleanup.
    expect(ctx.cloudinary.deleteImage).toHaveBeenCalledWith(
      property!.images[0].publicId,
      'image',
    );

    // Hidden from all public property surfaces.
    await request(app.getHttpServer())
      .get(`/properties/${propertyId}`)
      .expect(404);
    const list = await request(app.getHttpServer())
      .get('/properties')
      .expect(200);
    expect(list.body.data.map((p: { _id: string }) => p._id)).not.toContain(
      propertyId,
    );
    for (const attempt of [
      request(app.getHttpServer())
        .patch(`/properties/${propertyId}`)
        .set(authHeader(adminToken))
        .send({ title: 'hack' }),
      request(app.getHttpServer())
        .post(`/properties/${propertyId}/confirm`)
        .set(authHeader(adminToken)),
      request(app.getHttpServer())
        .patch(`/properties/${propertyId}/rent`)
        .set(authHeader(adminToken)),
    ]) {
      await attempt.expect(404);
    }

    // The deleted owner can no longer reach verification upload at all.
    await request(app.getHttpServer())
      .post(`/properties/${propertyId}/verification-documents`)
      .set(authHeader(owner.token))
      .expect(401);

    // Historical records survive and stay linked.
    expect(await contactRequestModel.findById(crId).lean()).toBeTruthy();
    expect(await reviewModel.findById(review.body.id).lean()).toBeTruthy();
    expect(await reportModel.findById(report.body._id).lean()).toBeTruthy();

    // The review record survives in the DB, but per the historical-access
    // policy a regular user no longer sees it in their own list once the
    // property is soft-deleted (admin retains historical read access).
    const myReviews = await request(app.getHttpServer())
      .get('/reviews/my')
      .set(authHeader(reviewer.token))
      .expect(200);
    expect(myReviews.body.data).toHaveLength(0);

    // Contact request list shows anonymized owner and intact property.
    const myRequests = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(reviewer.token))
      .expect(200);
    expect(myRequests.body.data[0].owner.name).toBe('Deleted user');
    expect(myRequests.body.data[0].property.title).toBe('شقةية');

    // Admin still sees the report with review metadata and property data.
    const reports = await request(app.getHttpServer())
      .get('/reports')
      .set(authHeader(adminToken))
      .expect(200);
    const found = reports.body.data.find(
      (r: { _id: string }) => r._id === report.body._id,
    );
    expect(found).toBeTruthy();
    expect(found.property.title).toBe('شقةية');
    expect(found.reporter.name).toBe('reporter');

    // Public review surfaces for the deleted property are closed.
    await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/reviews/${review.body.id}`)
      .expect(404);

    // Deleted user's old token no longer authenticates.
    await request(app.getHttpServer())
      .get('/auth/profile')
      .set(authHeader(owner.token))
      .expect(401);

    // Other users' properties are untouched.
    const otherProperty = await propertyModel.findById(otherPropertyId).lean();
    expect(otherProperty?.deletedAt).toBeFalsy();
    const publicList = await request(app.getHttpServer())
      .get('/properties')
      .expect(200);
    expect(publicList.body.data.map((p: { _id: string }) => p._id)).toContain(
      otherPropertyId,
    );
  });

  it('still deletes the account when some Cloudinary deletions fail', async () => {
    const owner = await seedAndToken(app, 'fail-owner@test.dev', 'owner');
    const adminToken = await makeAdmin(app, 'fail-admin@test.dev');
    const propertyId = await createPropertyWithImage(owner.token);
    ctx.cloudinary.deleteImage.mockRejectedValue(new Error('cloudinary down'));

    const res = await request(app.getHttpServer())
      .delete(`/users/${String(owner.user._id)}`)
      .set(authHeader(adminToken))
      .expect(200);

    expect(res.body.deleted).toBe(true);
    expect(res.body.failedAssetDeletions.length).toBeGreaterThan(0);
    const property = await propertyModel.findById(propertyId).lean();
    expect(property?.deletedAt).toBeInstanceOf(Date);
  });

  it('collects Cloudinary assets from previously soft-deleted properties', async () => {
    const owner = await seedAndToken(app, 'prev-owner@test.dev', 'owner');
    const adminToken = await makeAdmin(app, 'prev-admin@test.dev');
    const deletedFirstId = await createPropertyWithImage(owner.token);
    const activeId = await createPropertyWithImage(owner.token);

    // Owner soft-deletes one listing through the normal endpoint first.
    await request(app.getHttpServer())
      .delete(`/properties/${deletedFirstId}`)
      .set(authHeader(owner.token))
      .expect(200);
    const beforeDelete = await propertyModel.findById(deletedFirstId).lean();
    ctx.cloudinary.deleteImage.mockClear();

    await request(app.getHttpServer())
      .delete(`/users/${String(owner.user._id)}`)
      .set(authHeader(adminToken))
      .expect(200);

    // Assets from BOTH the already-deleted and the still-active listing
    // are collected for Cloudinary cleanup.
    const deletedCalls = ctx.cloudinary.deleteImage.mock.calls.map(
      (c) => c[0] as string,
    );
    const allProperties = await propertyModel
      .find({ owner: owner.user._id })
      .lean();
    const publicIds = allProperties.flatMap((p) =>
      (p.images ?? []).map((i) => i.publicId),
    );
    expect(publicIds.length).toBeGreaterThanOrEqual(2);
    for (const publicId of publicIds) {
      expect(deletedCalls).toContain(publicId);
    }

    // The previously-deleted property keeps its original deletedAt.
    const afterDelete = await propertyModel
      .findById(deletedFirstId)
      .lean();
    expect(afterDelete?.deletedAt?.getTime()).toBe(
      beforeDelete?.deletedAt?.getTime(),
    );
    expect(afterDelete?.deletedAt).toBeInstanceOf(Date);
    expect((await propertyModel.findById(activeId).lean())?.deletedAt).toBeInstanceOf(
      Date,
    );
  });
});

