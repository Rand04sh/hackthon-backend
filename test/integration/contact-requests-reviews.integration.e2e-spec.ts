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

describe('Contact Requests, Reviews & cross-user access (integration)', () => {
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

  async function createProperty(token: string) {
    const res = await attachProperty(
      request(app.getHttpServer()).post('/properties').set(authHeader(token)),
      propertyFields(),
    ).expect(201);
    return res.body._id as string;
  }

  function createContactRequest(token: string, propertyId: string) {
    return request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(token))
      .send({ propertyId, method: 'PHONE' });
  }

  function createReview(token: string, contactRequestId: string) {
    return request(app.getHttpServer())
      .post('/reviews')
      .set(authHeader(token))
      .send({ contactRequestId, rating: 4, comment: 'ok' });
  }

  it('runs the full contact request lifecycle: create, contacted, confirm', async () => {
    const owner = await seedAndToken(app, 'lc-owner@test.dev');
    const requester = await seedAndToken(app, 'lc@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr = await createContactRequest(requester.token, propertyId).expect(
      201,
    );
    expect(cr.body.status).toBe('INITIATED');
    expect(cr.body.user._id ?? cr.body.user).toBeDefined();

    // Duplicate pending request for the same user+property is rejected.
    await createContactRequest(requester.token, propertyId).expect(409);

    // Owner marks contacted then confirms.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/contacted`)
      .set(authHeader(owner.token))
      .expect(200);
    const confirmed = await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);
    expect(confirmed.body.status).toBe('CONFIRMED');

    // After confirmation the dedupe key is released: a new request is allowed.
    await createContactRequest(requester.token, propertyId).expect(201);
  });

  it('enforces contact request ownership on reads and transitions', async () => {
    const owner = await seedAndToken(app, 'perm-owner@test.dev');
    const requester = await seedAndToken(app, 'perm@test.dev');
    const stranger = await seedAndToken(app, 'stranger@test.dev');
    const propertyId = await createProperty(owner.token);
    const cr = await createContactRequest(requester.token, propertyId).expect(
      201,
    );

    // Unrelated user cannot read the request.
    await request(app.getHttpServer())
      .get(`/contact-requests/${cr.body._id}`)
      .set(authHeader(stranger.token))
      .expect(403);

    // Requester cannot moderate their own request (owner/admin only).
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/contacted`)
      .set(authHeader(requester.token))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(requester.token))
      .expect(403);

    // Owner cannot cancel the requester's request.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/cancel`)
      .set(authHeader(owner.token))
      .expect(403);

    // Stranger cannot cancel it either.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/cancel`)
      .set(authHeader(stranger.token))
      .expect(403);

    // Requester can cancel their own.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/cancel`)
      .set(authHeader(requester.token))
      .expect(200);

    // findMy only returns the caller's requests.
    const mine = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(stranger.token))
      .expect(200);
    expect(mine.body.data).toHaveLength(0);
  });

  it('gates reviews behind CONFIRMED contact requests and blocks duplicates', async () => {
    const owner = await seedAndToken(app, 'gate-owner@test.dev');
    const reviewer = await seedAndToken(app, 'gate@test.dev');
    const propertyId = await createProperty(owner.token);
    const cr = await createContactRequest(reviewer.token, propertyId).expect(
      201,
    );

    // Review before confirmation is rejected.
    await createReview(reviewer.token, cr.body._id).expect(400);

    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    const review = await createReview(reviewer.token, cr.body._id).expect(201);
    expect(review.body.rating).toBe(4);

    // Second review on the same contact request is rejected.
    await createReview(reviewer.token, cr.body._id).expect(409);
  });

  it('prevents self-review and cross-user review edits', async () => {
    const owner = await seedAndToken(app, 'self-owner@test.dev');
    const reviewer = await seedAndToken(app, 'self@test.dev');
    const stranger = await seedAndToken(app, 'self-stranger@test.dev');
    const propertyId = await createProperty(owner.token);

    // Owner cannot review their own property even via a confirmed request
    // created by someone else is impossible (self contact request is blocked),
    // so use a second user request confirmed by owner, reviewed by owner is
    // still blocked by the owner check.
    const cr = await createContactRequest(reviewer.token, propertyId).expect(
      201,
    );
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    // Owner tries to review using the reviewer's contact request id.
    await createReview(owner.token, cr.body._id).expect(403);

    const review = await createReview(reviewer.token, cr.body._id).expect(201);

    // Stranger cannot update or delete the review.
    await request(app.getHttpServer())
      .patch(`/reviews/${review.body._id}`)
      .set(authHeader(stranger.token))
      .send({ rating: 1 })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/reviews/${review.body._id}`)
      .set(authHeader(stranger.token))
      .expect(403);

    // Reviewer can update their own review.
    await request(app.getHttpServer())
      .patch(`/reviews/${review.body._id}`)
      .set(authHeader(reviewer.token))
      .send({ rating: 2 })
      .expect(200);
  });

  it('blocks regular users from other users\' records and admin endpoints', async () => {
    const userA = await seedAndToken(app, 'ua@test.dev');
    const userB = await seedAndToken(app, 'ub@test.dev');

    // Cannot read another user's profile.
    await request(app.getHttpServer())
      .get(`/users/${String(userB.user._id)}`)
      .set(authHeader(userA.token))
      .expect(403);

    // Cannot list users (admin only).
    await request(app.getHttpServer())
      .get('/users')
      .set(authHeader(userA.token))
      .expect(403);

    // Cannot list or review reports (admin only).
    await request(app.getHttpServer())
      .get('/reports')
      .set(authHeader(userA.token))
      .expect(403);

    // Cannot accept/reject reports (admin only).
    await request(app.getHttpServer())
      .post('/reports/000000000000000000000001/accept')
      .set(authHeader(userA.token))
      .send({ action: 'NONE' })
      .expect(403);
    await request(app.getHttpServer())
      .post('/reports/000000000000000000000001/reject')
      .set(authHeader(userA.token))
      .send({})
      .expect(403);
  });
});
