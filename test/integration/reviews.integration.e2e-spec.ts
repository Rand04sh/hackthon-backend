import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  attachProperty,
  authHeader,
  clearDatabase,
  closeTestApp,
  createTestApp,
  propertyFields,
  seedAndToken,
  TestContext,
} from './test-app.js';

describe('Reviews & Contact Requests on deleted properties (integration)', () => {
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

  async function createProperty(token: string, overrides = {}) {
    const res = await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields(overrides),
    ).expect(201);
    return (res.body.id ?? res.body._id) as string;
  }

  async function createAndConfirmContactRequest(
    requesterToken: string,
    ownerToken: string,
    propertyId: string,
  ) {
    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(requesterToken))
      .send({ propertyId, method: 'WHATSAPP' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(ownerToken))
      .expect(200);
    return cr.body._id as string;
  }

  function createReview(token: string, contactRequestId: string) {
    return request(app.getHttpServer())
      .post('/reviews')
      .set(authHeader(token))
      .send({ contactRequestId, rating: 5, comment: 'great' });
  }

  it('creates and lists a review on an active property', async () => {
    const owner = await seedAndToken(app, 'rv-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv@test.dev');
    const propertyId = await createProperty(owner.token);
    const crId = await createAndConfirmContactRequest(
      reviewer.token,
      owner.token,
      propertyId,
    );

    const review = await createReview(reviewer.token, crId).expect(201);
    expect(review.body.rating).toBe(5);

    const list = await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.avgRating).toBe(5);
    expect(list.body.meta.totalReviews).toBe(1);
  });

  it('rejects review creation, listing and detail on a soft-deleted property', async () => {
    const owner = await seedAndToken(app, 'del-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'del-rev@test.dev');
    const propertyId = await createProperty(owner.token);

    // Two confirmed contact requests: one for the pre-delete review, one to
    // attempt a review after deletion.
    const crForReview = await createAndConfirmContactRequest(
      reviewer.token,
      owner.token,
      propertyId,
    );
    const crForDeleted = await createAndConfirmContactRequest(
      reviewer.token,
      owner.token,
      propertyId,
    );

    const review = await createReview(reviewer.token, crForReview).expect(201);

    // Owner soft-deletes the property.
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    // Creating a new review linked to the deleted property is rejected.
    await createReview(reviewer.token, crForDeleted).expect(404);

    // Public review list for the property is hidden.
    await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(404);

    // Public review detail is hidden too.
    await request(app.getHttpServer())
      .get(`/reviews/${review.body.id}`)
      .expect(404);
  });

  it('rejects new contact requests on a soft-deleted property', async () => {
    const owner = await seedAndToken(app, 'cr-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr@test.dev');
    const propertyId = await createProperty(owner.token);

    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(requester.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(404);
  });

  it('keeps reviews of other properties unaffected', async () => {
    const owner = await seedAndToken(app, 'mix-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'mix@test.dev');
    const keptId = await createProperty(owner.token);
    const deletedId = await createProperty(owner.token, { title: 'gone' });

    const keptCr = await createAndConfirmContactRequest(
      reviewer.token,
      owner.token,
      keptId,
    );
    await createReview(reviewer.token, keptCr).expect(201);

    await request(app.getHttpServer())
      .delete(`/properties/${deletedId}`)
      .set(authHeader(owner.token))
      .expect(200);

    const list = await request(app.getHttpServer())
      .get(`/reviews/property/${keptId}`)
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.avgRating).toBe(5);
  });
});
