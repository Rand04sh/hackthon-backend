import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AssetCleanup } from '../../src/cloudinary/schemas/asset-cleanup.schema.js';
import { Property } from '../../src/properties/schemas/property.schema.js';
import {
  attachProperty,
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  JPEG_BUFFER,
  makeAdmin,
  PDF_BUFFER,
  propertyFields,
  seedAndToken,
  TestContext,
} from './test-app.js';

describe('Properties API (integration)', () => {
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

  async function createProperty(
    token: string,
    overrides: Record<string, string> = {},
    withImage = false,
  ) {
    let req = attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields(overrides),
    );
    if (withImage) {
      req = req.attach('images', JPEG_BUFFER, {
        filename: 'photo.jpg',
        contentType: 'image/jpeg',
      });
    }
    const res = await req.expect(201);
    // The API serializes `_id` as `id`; expose `_id` for test convenience.
    (res.body as { _id?: string })._id = res.body.id;
    return res;
  }

  it('creates a property owned by the JWT user', async () => {
    const { token, user } = await seedAndToken(app, 'owner@test.dev', 'owner');
    const res = await createProperty(token);
    expect(res.body._id).toEqual(expect.any(String));
    expect(res.body.status).toBe('active');
    expect(res.body.verificationStatus).toBe('unsubmitted');
    expect(res.body.owner.id).toBe(String(user._id));
    expect(res.body.images).toEqual([]);
    expect(res.body.area).toBe(120);
    expect(res.body.floor).toBe(2);
  });

  it('uploads images through the mocked Cloudinary service', async () => {
    const { token } = await seedAndToken(app, 'img@test.dev', 'owner');
    const res = await createProperty(token, {}, true);
    expect(res.body.images).toHaveLength(1);
    expect(res.body.images[0]).toContain('cloudinary');
    expect(ctx.cloudinary.uploadImage).toHaveBeenCalledTimes(1);
  });

  it('rejects owner/status spoofing in the create body', async () => {
    const { token } = await seedAndToken(app, 'spoof@test.dev', 'owner');
    await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields({ owner: '64b64c5f2f1a2b3c4d5e6f99', status: 'rented' }),
    ).expect(400);
  });

  it('rejects the removed hasWellWater field on create and query', async () => {
    const { token } = await seedAndToken(app, 'wellwater@test.dev', 'owner');
    await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields({ hasWellWater: 'true' }),
    ).expect(400);
    await request(app.getHttpServer())
      .get('/properties?hasWellWater=true')
      .expect(400);
  });

  it('lists only active properties publicly', async () => {
    const { token } = await seedAndToken(app, 'lister@test.dev', 'owner');
    const created = await createProperty(token);
    const id = created.body._id;

    const before = await request(app.getHttpServer())
      .get('/properties')
      .expect(200);
    expect(before.body.data).toHaveLength(1);
    expect(before.body.meta.total).toBe(1);

    await request(app.getHttpServer())
      .patch(`/properties/${id}/rent`)
      .set(authHeader(token))
      .expect(200);

    const after = await request(app.getHttpServer())
      .get('/properties')
      .expect(200);
    expect(after.body.data).toHaveLength(0);
    await request(app.getHttpServer()).get(`/properties/${id}`).expect(404);
  });

  it('returns a single active property and hides verification internals', async () => {
    const { token } = await seedAndToken(app, 'viewer@test.dev', 'owner');
    const created = await createProperty(token);
    const res = await request(app.getHttpServer())
      .get(`/properties/${created.body._id}`)
      .expect(200);
    expect(res.body.id).toBe(created.body._id);
    expect(res.body).not.toHaveProperty('verificationDocuments');
    expect(res.body).not.toHaveProperty('verificationRejectionReason');
  });

  it('prevents a non-owner from updating or deleting a property', async () => {
    const { token: ownerToken } = await seedAndToken(app, 'prop-owner@test.dev', 'owner');
    const { token: otherToken } = await seedAndToken(app, 'intruder@test.dev');
    const created = await createProperty(ownerToken);
    const id = created.body._id;

    await attachProperty(
      request(app.getHttpServer()).patch(`/properties/${id}`).set(authHeader(otherToken)),
      { title: 'مخترق' },
    ).expect(403);
    await request(app.getHttpServer())
      .delete(`/properties/${id}`)
      .set(authHeader(otherToken))
      .expect(403);

    const unchanged = await request(app.getHttpServer())
      .get(`/properties/${id}`)
      .expect(200);
    expect(unchanged.body.title).toBe('شقة للإيجار');
  });

  it('allows the owner to update their property', async () => {
    const { token } = await seedAndToken(app, 'editor@test.dev', 'owner');
    const created = await createProperty(token);
    const res = await attachProperty(
      request(app.getHttpServer())
        .patch(`/properties/${created.body._id}`)
        .set(authHeader(token)),
      { title: 'عنوان جديد', price: '60000', area: '95', floor: '-1' },
    ).expect(200);
    expect(res.body.title).toBe('عنوان جديد');
    expect(res.body.price).toBe(60000);
    expect(res.body.area).toBe(95);
    expect(res.body.floor).toBe(-1);
    expect(res.body.status).toBe('active');
  });

  it('blocks status changes through the regular PATCH endpoint', async () => {
    const { token } = await seedAndToken(app, 'statuspatch@test.dev', 'owner');
    const created = await createProperty(token);
    await attachProperty(
      request(app.getHttpServer())
        .patch(`/properties/${created.body._id}`)
        .set(authHeader(token)),
      { status: 'rented' },
    ).expect(400);
  });

  it('applies search, filters and price range', async () => {
    const { token } = await seedAndToken(app, 'filterer@test.dev', 'owner');
    await createProperty(token, {
      title: 'غرفة في الزقزقانية',
      neighborhood: 'الزقزقانية',
      price: '40000',
    });
    await createProperty(token, {
      title: 'شقة في الدعتور',
      neighborhood: 'الدعتور',
      propertyType: 'student',
      price: '90000',
    });

    const byNeighborhood = await request(app.getHttpServer())
      .get('/properties')
      .query({ neighborhood: 'الزقزقانية' })
      .expect(200);
    expect(byNeighborhood.body.data).toHaveLength(1);
    expect(byNeighborhood.body.data[0].neighborhood).toBe('الزقزقانية');

    const byPrice = await request(app.getHttpServer())
      .get('/properties')
      .query({ minPrice: 50000, maxPrice: 100000 })
      .expect(200);
    expect(byPrice.body.data).toHaveLength(1);
    expect(byPrice.body.data[0].price).toBe(90000);

    const byType = await request(app.getHttpServer())
      .get('/properties')
      .query({ propertyType: 'student' })
      .expect(200);
    expect(byType.body.data).toHaveLength(1);

    const bySearch = await request(app.getHttpServer())
      .get('/properties')
      .query({ search: 'الدعتور' })
      .expect(200);
    expect(bySearch.body.data).toHaveLength(1);
    expect(bySearch.body.data[0].title).toContain('الدعتور');
  });

  it('marks a property as rented via PATCH /:id/rent', async () => {
    const { token } = await seedAndToken(app, 'renter@test.dev', 'owner');
    const created = await createProperty(token);
    const id = created.body._id;

    const res = await request(app.getHttpServer())
      .patch(`/properties/${id}/rent`)
      .set(authHeader(token))
      .expect(200);
    expect(res.body.status).toBe('unavailable');
    expect(res.body.title).toBe('شقة للإيجار');

    await request(app.getHttpServer())
      .patch(`/properties/${id}/rent`)
      .set(authHeader(token))
      .expect(409);
  });

  it('lets an admin mark a property as rented', async () => {
    const { token: ownerToken } = await seedAndToken(app, 'rent-owner@test.dev', 'owner');
    const adminToken = await makeAdmin(app, 'rent-admin@test.dev');
    const created = await createProperty(ownerToken);
    const res = await request(app.getHttpServer())
      .patch(`/properties/${created.body._id}/rent`)
      .set(authHeader(adminToken))
      .expect(200);
    expect(res.body.status).toBe('unavailable');
  });

  it('denies rent to a non-owner non-admin user', async () => {
    const { token: ownerToken } = await seedAndToken(app, 'rent2-owner@test.dev', 'owner');
    const { token: otherToken } = await seedAndToken(app, 'rent2-other@test.dev');
    const created = await createProperty(ownerToken);
    await request(app.getHttpServer())
      .patch(`/properties/${created.body._id}/rent`)
      .set(authHeader(otherToken))
      .expect(403);
  });

  it('returns all statuses in /properties/my for the owner only', async () => {
    const { token } = await seedAndToken(app, 'myprops@test.dev', 'owner');
    const { token: otherToken } = await seedAndToken(app, 'myprops-other@test.dev');
    const a = await createProperty(token, { title: 'إعلان أول' });
    await createProperty(token, { title: 'إعلان ثان' });
    await request(app.getHttpServer())
      .patch(`/properties/${a.body._id}/rent`)
      .set(authHeader(token))
      .expect(200);

    const mine = await request(app.getHttpServer())
      .get('/properties/my')
      .set(authHeader(token))
      .expect(200);
    expect(mine.body.data).toHaveLength(2);
    expect(mine.body.data.map((p: { status: string }) => p.status)).toContain('unavailable');

    const others = await request(app.getHttpServer())
      .get('/properties/my')
      .set(authHeader(otherToken))
      .expect(200);
    expect(others.body.data).toHaveLength(0);
  });

  it('rejects regular users from admin verification endpoints', async () => {
    const { token } = await seedAndToken(app, 'regular@test.dev');
    await request(app.getHttpServer())
      .get('/properties/verification/pending')
      .set(authHeader(token))
      .expect(403);
  });

  it('cleans up Cloudinary assets when the owner deletes a property', async () => {
    const { token } = await seedAndToken(app, 'delimg@test.dev', 'owner');
    const created = await createProperty(token, {}, true);
    const propertyId = created.body._id as string;
    const propertyModel = app.get<Model<Property>>(
      getModelToken(Property.name),
    );
    const storedImage = (await propertyModel.findById(propertyId).lean())
      ?.images?.[0];
    const imagePublicId = storedImage?.publicId as string;
    // PropertyImage stores only { url, publicId }; image assets are always
    // deleted with the 'image' resource type (see collectCloudinaryAssets).
    const imageResourceType = 'image';

    await request(app.getHttpServer())
      .post(`/properties/${propertyId}/verification-documents`)
      .set(authHeader(token))
      .attach('documents', PDF_BUFFER, {
        filename: 'proof.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const storedDoc = (await propertyModel.findById(propertyId).lean())
      ?.verificationDocuments?.[0];
    const docPublicId = storedDoc?.publicId as string;
    const docResourceType = storedDoc?.resourceType as string;

    ctx.cloudinary.deleteImage.mockClear();
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(token))
      .expect(200);

    // Both the public image and the private verification document are
    // deleted with their correct resource types.
    expect(ctx.cloudinary.deleteImage).toHaveBeenCalledWith(
      imagePublicId,
      imageResourceType,
    );
    expect(ctx.cloudinary.deleteImage).toHaveBeenCalledWith(
      docPublicId,
      docResourceType,
    );

    // The listing is gone publicly but the record is preserved in MongoDB
    // as a soft delete (deletedAt set, document and relations intact).
    await request(app.getHttpServer())
      .get(`/properties/${propertyId}`)
      .expect(404);
    const kept = await propertyModel.findById(propertyId).lean();
    expect(kept).toBeTruthy();
    expect(kept?.deletedAt).toBeInstanceOf(Date);
    expect(kept?.images).toHaveLength(1);
    expect(kept?.verificationDocuments).toHaveLength(1);

    // A repeated delete does not re-run asset cleanup.
    ctx.cloudinary.deleteImage.mockClear();
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(token))
      .expect(200);
    expect(ctx.cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('records failed asset deletions as pending for retry', async () => {
    const { token } = await seedAndToken(app, 'delfail@test.dev', 'owner');
    const created = await createProperty(token, {}, true);
    const propertyId = created.body._id as string;
    const propertyModel = app.get<Model<Property>>(
      getModelToken(Property.name),
    );
    const imagePublicId = (await propertyModel.findById(propertyId).lean())
      ?.images?.[0]?.publicId as string;

    ctx.cloudinary.deleteImage.mockRejectedValueOnce(
      new Error('cloudinary down'),
    );
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(token))
      .expect(200);

    const cleanupModel = app.get<Model<AssetCleanup>>(
      getModelToken(AssetCleanup.name),
    );
    const pending = await cleanupModel
      .findOne({ publicId: imagePublicId })
      .lean();
    expect(pending?.status).toBe('pending');
    expect(pending?.attempts).toBe(1);
  });
});
