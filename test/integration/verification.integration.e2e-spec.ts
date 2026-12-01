import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ListingVerificationService } from '../../src/properties/listing-verification.service.js';
import { Property } from '../../src/properties/schemas/property.schema.js';
import {
  attachProperty,
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  makeAdmin,
  PDF_BUFFER,
  propertyFields,
  seedAndToken,
  TestContext,
} from './test-app.js';

const EIGHT_DAYS_MS = 8 * 24 * 60 * 60 * 1000;

describe('Verification flows (integration)', () => {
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

  async function createProperty(token: string, title = 'شقة للإيجار') {
    const res = await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields({ title }),
    ).expect(201);
    const body = res.body as { id?: string; _id?: string; status: string };
    return { ...body, _id: (body.id ?? body._id) as string };
  }

  function submitDocuments(token: string, propertyId: string) {
    return request(app.getHttpServer())
      .post(`/properties/${propertyId}/verification-documents`)
      .set(authHeader(token))
      .attach('documents', PDF_BUFFER, {
        filename: 'proof.pdf',
        contentType: 'application/pdf',
      });
  }

  describe('listing verification (7-day reconfirmation)', () => {
    it('hides active listings whose lastConfirmedAt is older than 7 days', async () => {
      const { token } = await seedAndToken(app, 'expire@test.dev', 'owner');
      const property = await createProperty(token);

      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      // New listings start as 'pending'; the cron only expires 'active' ones,
      // so publish it first to exercise the real expiry path.
      await propertyModel.updateOne(
        { _id: property._id },
        {
          $set: {
            status: 'active',
            lastConfirmedAt: new Date(Date.now() - EIGHT_DAYS_MS),
          },
        },
      );

      const service = app.get(ListingVerificationService);
      const hidden = await service.hideExpiredListings();
      expect(hidden).toBe(1);

      await request(app.getHttpServer())
        .get(`/properties/${property._id}`)
        .expect(404);
      const list = await request(app.getHttpServer()).get('/properties');
      expect(list.body.data).toHaveLength(0);
    });

    it('does not hide recently confirmed or rented listings', async () => {
      const { token } = await seedAndToken(app, 'fresh@test.dev', 'owner');
      const recent = await createProperty(token, 'حديث');
      const rented = await createProperty(token, 'مؤجر');
      await request(app.getHttpServer())
        .patch(`/properties/${rented._id}/rent`)
        .set(authHeader(token))
        .expect(200);

      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      await propertyModel.updateOne(
        { _id: { $in: [recent._id, rented._id] } },
        { $set: { lastConfirmedAt: new Date(Date.now() - EIGHT_DAYS_MS) } },
      );
      // Only 'active' listings are cron-eligible; publish the fresh one.
      // The rented listing keeps its internal 'rented' status.
      await propertyModel.updateOne(
        { _id: recent._id },
        { $set: { status: 'active' } },
      );

      const service = app.get(ListingVerificationService);
      const hidden = await service.hideExpiredListings();
      // Only the active+expired one is hidden; rented is untouched.
      expect(hidden).toBe(1);

      await request(app.getHttpServer())
        .get(`/properties/${recent._id}`)
        .expect(404);
      const my = await request(app.getHttpServer())
        .get('/properties/my')
        .set(authHeader(token));
      const byId = my.body.data.find(
        (p: { id: string }) => p.id === rented._id,
      );
      // The API serializes the internal 'rented' status as 'unavailable'.
      expect(byId.status).toBe('unavailable');
    });

    it('owner confirm reactivates a hidden listing and refreshes lastConfirmedAt', async () => {
      const { token } = await seedAndToken(app, 'confirm@test.dev', 'owner');
      const property = await createProperty(token);

      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      await propertyModel.updateOne(
        { _id: property._id },
        {
          $set: {
            status: 'hidden',
            lastConfirmedAt: new Date(Date.now() - EIGHT_DAYS_MS),
          },
        },
      );

      const res = await request(app.getHttpServer())
        .post(`/properties/${property._id}/confirm`)
        .set(authHeader(token))
        .expect(201);
      expect(res.body.status).toBe('active');

      const doc = await propertyModel.findById(property._id).lean();
      expect(doc?.lastConfirmedAt.getTime()).toBeGreaterThan(
        Date.now() - 60_000,
      );
    });

    it('rejects confirming a rented property with 409', async () => {
      const { token } = await seedAndToken(app, 'rentconfirm@test.dev', 'owner');
      const property = await createProperty(token);
      await request(app.getHttpServer())
        .patch(`/properties/${property._id}/rent`)
        .set(authHeader(token))
        .expect(200);
      await request(app.getHttpServer())
        .post(`/properties/${property._id}/confirm`)
        .set(authHeader(token))
        .expect(409);
    });
  });

  describe('ownership verification', () => {
    it('lets the owner submit documents without changing publication status', async () => {
      const { token } = await seedAndToken(app, 'docowner@test.dev', 'owner');
      const adminToken = await makeAdmin(app, 'docowner-admin@test.dev');
      const property = await createProperty(token);

      // New listings start 'pending'; publish via admin approval so the
      // "publication status unchanged" assertion is meaningful.
      await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(adminToken))
        .expect(201);

      const res = await submitDocuments(token, property._id).expect(201);
      expect(res.body.verificationStatus).toBe('pending');
      expect(res.body.status).toBe('active');
      // verificationDocuments is internal-only and never serialized; verify
      // the stored document through the dedicated admin endpoint instead.
      const docs = await request(app.getHttpServer())
        .get(`/properties/verification/${property._id}/documents`)
        .set(authHeader(adminToken))
        .expect(200);
      expect(docs.body).toHaveLength(1);
      expect(ctx.cloudinary.uploadPrivateDocument).toHaveBeenCalled();
    });

    it('rejects document submission with no files and changes nothing', async () => {
      ctx.cloudinary.uploadPrivateDocument.mockClear();
      const { token } = await seedAndToken(app, 'nodocs@test.dev', 'owner');
      const property = await createProperty(token);

      await request(app.getHttpServer())
        .post(`/properties/${property._id}/verification-documents`)
        .set(authHeader(token))
        .expect(400);

      // New listings are 'pending' and hidden from anonymous viewers; fetch
      // as the owner, who can always see their own property.
      const res = await request(app.getHttpServer())
        .get(`/properties/${property._id}`)
        .set(authHeader(token))
        .expect(200);
      expect(res.body.verificationStatus).toBe('unsubmitted');
      expect(ctx.cloudinary.uploadPrivateDocument).not.toHaveBeenCalled();
    });

    it('does not mark a cron-hidden listing as rejection-hidden on reject', async () => {
      const { token: ownerToken } = await seedAndToken(
        app,
        'cronhide-owner@test.dev',
        'owner',
      );
      const adminToken = await makeAdmin(app, 'cronhide-admin@test.dev');
      const property = await createProperty(ownerToken);

      // Simulate the listing being hidden by the 7-day cron, not by rejection.
      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      await propertyModel.updateOne(
        { _id: property._id },
        { $set: { status: 'hidden' } },
      );

      await submitDocuments(ownerToken, property._id).expect(201);
      const rejected = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/reject`)
        .set(authHeader(adminToken))
        .send({ reason: 'non conforme' })
        .expect(201);

      expect(rejected.body.verificationStatus).toBe('rejected');
      expect(rejected.body.status).toBe('rejected');

      const rejectedDoc = await propertyModel
        .findById(property._id)
        .lean();
      expect(rejectedDoc?.status).toBe('hidden');
      expect(rejectedDoc?.hiddenByVerificationRejection).toBe(false);

      // Approving later must NOT reactivate it (hidden by cron, not rejection).
      await submitDocuments(ownerToken, property._id).expect(201);
      const approved = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(adminToken))
        .expect(201);
      expect(approved.body.status).toBe('expired');
    });

    it('forbids a non-owner from submitting documents', async () => {
      const { token: ownerToken } = await seedAndToken(
        app,
        'docowner2@test.dev',
        'owner',
      );
      const { token: otherToken } = await seedAndToken(
        app,
        'docother@test.dev',
      );
      const property = await createProperty(ownerToken);
      await submitDocuments(otherToken, property._id).expect(403);
    });

    it('forbids regular users from admin verification endpoints', async () => {
      const { token } = await seedAndToken(app, 'docuser@test.dev', 'owner');
      const property = await createProperty(token);
      await submitDocuments(token, property._id).expect(201);

      await request(app.getHttpServer())
        .get('/properties/verification/pending')
        .set(authHeader(token))
        .expect(403);
      await request(app.getHttpServer())
        .get(`/properties/verification/${property._id}/documents`)
        .set(authHeader(token))
        .expect(403);
      await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(token))
        .expect(403);
    });

    it('admin approves: status approved, signed URLs generated', async () => {
      const { token: ownerToken } = await seedAndToken(
        app,
        'approve-owner@test.dev',
        'owner',
      );
      const adminToken = await makeAdmin(app, 'approve-admin@test.dev');
      const property = await createProperty(ownerToken);
      await submitDocuments(ownerToken, property._id).expect(201);

      const pending = await request(app.getHttpServer())
        .get('/properties/verification/pending')
        .set(authHeader(adminToken))
        .expect(200);
      expect(pending.body.data).toHaveLength(1);
      expect(pending.body.data[0].id).toBe(property._id);

      const docs = await request(app.getHttpServer())
        .get(`/properties/verification/${property._id}/documents`)
        .set(authHeader(adminToken))
        .expect(200);
      expect(docs.body[0].url).toContain('cloudinary');
      expect(ctx.cloudinary.getSignedDocumentUrl).toHaveBeenCalled();

      const approved = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(adminToken))
        .expect(201);
      expect(approved.body.verificationStatus).toBe('approved');
      expect(approved.body.status).toBe('active');
    });

    it('admin rejects: property hidden, owner can resubmit and get approved', async () => {
      const { token: ownerToken } = await seedAndToken(
        app,
        'reject-owner@test.dev',
        'owner',
      );
      const adminToken = await makeAdmin(app, 'reject-admin@test.dev');
      const property = await createProperty(ownerToken);
      await submitDocuments(ownerToken, property._id).expect(201);

      await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/reject`)
        .set(authHeader(adminToken))
        .send({})
        .expect(400);

      const rejected = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/reject`)
        .set(authHeader(adminToken))
        .send({ reason: 'مستندات غير واضحة' })
        .expect(201);
      expect(rejected.body.verificationStatus).toBe('rejected');
      expect(rejected.body.status).toBe('rejected');

      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      const rejectedDoc = await propertyModel
        .findById(property._id)
        .lean();
      expect(rejectedDoc?.status).toBe('hidden');
      expect(rejectedDoc?.hiddenByVerificationRejection).toBe(true);

      // Hidden listing disappears from the public API.
      await request(app.getHttpServer())
        .get(`/properties/${property._id}`)
        .expect(404);

      // Resubmitting documents alone keeps the listing hidden.
      await submitDocuments(ownerToken, property._id).expect(201);
      const resubmitted = await propertyModel
        .findById(property._id)
        .lean();
      expect(resubmitted?.status).toBe('hidden');
      expect(resubmitted?.hiddenByVerificationRejection).toBe(true);

      // Owner resubmits, admin approves → back to active.
      const approved = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(adminToken))
        .expect(201);
      expect(approved.body.verificationStatus).toBe('approved');
      expect(approved.body.status).toBe('active');

      const approvedDoc = await propertyModel
        .findById(property._id)
        .lean();
      expect(approvedDoc?.hiddenByVerificationRejection).toBe(false);
    });

    it('blocks owner confirm after verification rejection until admin approves', async () => {
      const { token: ownerToken } = await seedAndToken(
        app,
        'confirmblock-owner@test.dev',
        'owner',
      );
      const adminToken = await makeAdmin(app, 'confirmblock-admin@test.dev');
      const property = await createProperty(ownerToken);
      await submitDocuments(ownerToken, property._id).expect(201);

      await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/reject`)
        .set(authHeader(adminToken))
        .send({ reason: 'ملكية غير مثبتة' })
        .expect(201);

      // Owner cannot reactivate the rejected listing via confirm.
      await request(app.getHttpServer())
        .post(`/properties/${property._id}/confirm`)
        .set(authHeader(ownerToken))
        .expect(409);

      const propertyModel = app.get<Model<Property>>(
        getModelToken(Property.name),
      );
      const stillHidden = await propertyModel
        .findById(property._id)
        .lean();
      expect(stillHidden?.status).toBe('hidden');
      expect(stillHidden?.hiddenByVerificationRejection).toBe(true);

      // Resubmitting alone does not lift the block either.
      await submitDocuments(ownerToken, property._id).expect(201);
      await request(app.getHttpServer())
        .post(`/properties/${property._id}/confirm`)
        .set(authHeader(ownerToken))
        .expect(409);

      // Only an admin approval restores the listing.
      const approved = await request(app.getHttpServer())
        .post(`/properties/verification/${property._id}/approve`)
        .set(authHeader(adminToken))
        .expect(201);
      expect(approved.body.status).toBe('active');

      const approvedDoc = await propertyModel
        .findById(property._id)
        .lean();
      expect(approvedDoc?.hiddenByVerificationRejection).toBe(false);

      await request(app.getHttpServer())
        .get(`/properties/${property._id}`)
        .expect(200);
    });
  });
});
