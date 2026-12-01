import { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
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
import { ContactRequest } from '../../src/contact-requests/schemas/contact-request.schema.js';

describe('Contact Requests lifecycle & permissions (integration)', () => {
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

  function createContactRequest(token: string, propertyId: string) {
    return request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(token))
      .send({ propertyId, method: 'WHATSAPP' });
  }

  it('runs the full lifecycle and frees the dedupe key after confirm', async () => {
    const owner = await seedAndToken(app, 'cr-life-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr-life@test.dev');
    const propertyId = await createProperty(owner.token);

    const created = await createContactRequest(requester.token, propertyId).expect(201);
    const crId = created.body._id as string;
    expect(created.body.status).toBe('INITIATED');

    // Duplicate while active is rejected.
    await createContactRequest(requester.token, propertyId).expect(409);

    // Owner moves it to CONTACTED then CONFIRMED.
    const contacted = await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/contacted`)
      .set(authHeader(owner.token))
      .expect(200);
    expect(contacted.body.status).toBe('CONTACTED');
    expect(contacted.body.contactedAt).toBeTruthy();

    const confirmed = await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);
    expect(confirmed.body.status).toBe('CONFIRMED');
    expect(confirmed.body.confirmedAt).toBeTruthy();

    // dedupeKey was released: a fresh request on the same property succeeds.
    const second = await createContactRequest(requester.token, propertyId).expect(201);
    expect(second.body.status).toBe('INITIATED');
    expect(second.body._id).not.toBe(crId);
  });

  it('rejects self contact requests', async () => {
    const owner = await seedAndToken(app, 'cr-self@test.dev', 'owner');
    const propertyId = await createProperty(owner.token);

    await createContactRequest(owner.token, propertyId).expect(403);
  });

  it('enforces read and transition permissions on contact requests', async () => {
    const owner = await seedAndToken(app, 'cr-perm-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr-perm@test.dev');
    const outsider = await seedAndToken(app, 'cr-out@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr = await createContactRequest(requester.token, propertyId).expect(201);
    const crId = cr.body._id as string;

    // Third party cannot read the request.
    await request(app.getHttpServer())
      .get(`/contact-requests/${crId}`)
      .set(authHeader(outsider.token))
      .expect(403);

    // Only the requester (or admin) may cancel — not the owner.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/cancel`)
      .set(authHeader(owner.token))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/cancel`)
      .set(authHeader(outsider.token))
      .expect(403);

    // Only the owner (or admin) may move it forward — not the requester.
    await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/contacted`)
      .set(authHeader(requester.token))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${crId}/confirm`)
      .set(authHeader(requester.token))
      .expect(403);

    // Requester, owner and admin can all read it.
    for (const token of [requester.token, owner.token]) {
      await request(app.getHttpServer())
        .get(`/contact-requests/${crId}`)
        .set(authHeader(token))
        .expect(200);
    }
    const admin = await seedAndToken(app, 'cr-admin@test.dev', 'admin');
    await request(app.getHttpServer())
      .get(`/contact-requests/${crId}`)
      .set(authHeader(admin.token))
      .expect(200);
  });

  it('findMy returns only the caller\'s requests', async () => {
    const owner = await seedAndToken(app, 'cr-my-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr-my@test.dev');
    const other = await seedAndToken(app, 'cr-my-other@test.dev');
    const propertyId = await createProperty(owner.token);
    const propertyId2 = await createProperty(owner.token, { title: 'other' });

    await createContactRequest(requester.token, propertyId).expect(201);
    await createContactRequest(other.token, propertyId2).expect(201);

    const mine = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(requester.token))
      .expect(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].user).toBeTruthy();

    const others = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(other.token))
      .expect(200);
    expect(others.body.data).toHaveLength(1);
    expect(others.body.data[0]._id).not.toBe(mine.body.data[0]._id);
  });

  it('requester can cancel their own request and it frees the dedupe key', async () => {
    const owner = await seedAndToken(app, 'cr-cancel-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr-cancel@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr = await createContactRequest(requester.token, propertyId).expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/cancel`)
      .set(authHeader(requester.token))
      .expect(200);

    const again = await createContactRequest(requester.token, propertyId).expect(201);
    expect(again.body._id).not.toBe(cr.body._id);
  });

  it('keeps contact request history readable after the property is soft-deleted', async () => {
    const owner = await seedAndToken(app, 'cr-hist-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'cr-hist@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr = await createContactRequest(requester.token, propertyId).expect(201);
    const crId = cr.body._id as string;

    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    // Historical record is preserved: still listed and readable.
    const mine = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(requester.token))
      .expect(200);
    expect(mine.body.data.some((r: { _id: string }) => r._id === crId)).toBe(true);

    const detail = await request(app.getHttpServer())
      .get(`/contact-requests/${crId}`)
      .set(authHeader(requester.token))
      .expect(200);
    expect(detail.body._id).toBe(crId);
  });
});

describe('Reviews gating & ownership (integration)', () => {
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
    return res.body.id as string;
  }

  async function createContactRequest(
    requesterToken: string,
    ownerToken: string,
    propertyId: string,
  ) {
    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(requesterToken))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(ownerToken))
      .expect(200);
    return cr.body._id as string;
  }

  function createReview(token: string, contactRequestId: string, rating = 4) {
    return request(app.getHttpServer())
      .post('/reviews')
      .set(authHeader(token))
      .send({ contactRequestId, rating, comment: 'ok' });
  }

  it('rejects a review before the contact request is confirmed', async () => {
    const owner = await seedAndToken(app, 'rv-gate-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-gate@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);

    await createReview(reviewer.token, cr.body._id).expect(400);

    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    await createReview(reviewer.token, cr.body._id).expect(201);
  });

  it('rejects a duplicate review on the same contact request', async () => {
    const owner = await seedAndToken(app, 'rv-dup-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-dup@test.dev');
    const propertyId = await createProperty(owner.token);
    const crId = await createContactRequest(reviewer.token, owner.token, propertyId);

    await createReview(reviewer.token, crId).expect(201);
    await createReview(reviewer.token, crId).expect(409);
  });

  it('blocks a user from reviewing their own property', async () => {
    const owner = await seedAndToken(app, 'rv-self@test.dev', 'owner');
    const propertyId = await createProperty(owner.token);

    // A confirmed contact request whose requester is also the property
    // owner cannot be produced through the API (self-contact is blocked),
    // so seed the document directly to exercise the service guard.
    const crModel = app.get<Model<ContactRequest>>(
      getModelToken(ContactRequest.name),
    );
    const cr = await crModel.create({
      user: owner.user._id,
      property: new Types.ObjectId(propertyId),
      owner: owner.user._id,
      method: 'PHONE',
      status: 'CONFIRMED',
    });

    await createReview(owner.token, String(cr._id)).expect(403);
  });

  it('lets only the reviewer or admin update/delete a review', async () => {
    const owner = await seedAndToken(app, 'rv-own-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-own@test.dev');
    const other = await seedAndToken(app, 'rv-own-other@test.dev');
    const propertyId = await createProperty(owner.token);
    const crId = await createContactRequest(reviewer.token, owner.token, propertyId);

    const review = await createReview(reviewer.token, crId).expect(201);
    const reviewId = review.body.id as string;

    // Another regular user cannot modify or delete it.
    await request(app.getHttpServer())
      .patch(`/reviews/${reviewId}`)
      .set(authHeader(other.token))
      .send({ rating: 1 })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/reviews/${reviewId}`)
      .set(authHeader(other.token))
      .expect(403);

    // The reviewer can update it.
    const updated = await request(app.getHttpServer())
      .patch(`/reviews/${reviewId}`)
      .set(authHeader(reviewer.token))
      .send({ rating: 2, comment: 'changed my mind' })
      .expect(200);
    expect(updated.body.rating).toBe(2);
    expect(updated.body.comment).toBe('changed my mind');

    // Admin can delete it.
    const admin = await seedAndToken(app, 'rv-own-admin@test.dev', 'admin');
    await request(app.getHttpServer())
      .delete(`/reviews/${reviewId}`)
      .set(authHeader(admin.token))
      .expect(200);
  });

  it('findMy returns only the caller\'s reviews', async () => {
    const owner = await seedAndToken(app, 'rv-my-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-my@test.dev');
    const other = await seedAndToken(app, 'rv-my-other@test.dev');
    const propertyId = await createProperty(owner.token);
    const propertyId2 = await createProperty(owner.token);

    const cr1 = await createContactRequest(reviewer.token, owner.token, propertyId);
    await createReview(reviewer.token, cr1).expect(201);
    const cr2 = await createContactRequest(other.token, owner.token, propertyId2);
    await createReview(other.token, cr2, 5).expect(201);

    const mine = await request(app.getHttpServer())
      .get('/reviews/my')
      .set(authHeader(reviewer.token))
      .expect(200);
    expect(mine.body.data).toHaveLength(1);
    expect(mine.body.data[0].rating).toBe(4);

    const others = await request(app.getHttpServer())
      .get('/reviews/my')
      .set(authHeader(other.token))
      .expect(200);
    expect(others.body.data).toHaveLength(1);
    expect(others.body.data[0].rating).toBe(5);
  });

  it('rejects a second review on the same property via a different confirmed contact request', async () => {
    const owner = await seedAndToken(app, 'rv-multi-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-multi@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr1 = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr1.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    const cr2 = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'IN_PERSON' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr2.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    await createReview(reviewer.token, cr1.body._id, 3).expect(201);
    // Same user + same property = one review only, even with a second
    // confirmed contact request.
    await createReview(reviewer.token, cr2.body._id, 5).expect(409);

    const list = await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(200);
    expect(list.body.meta.totalReviews).toBe(1);
  });

  it('lets another user and another property be reviewed independently', async () => {
    const owner = await seedAndToken(app, 'rv-scope-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-scope@test.dev');
    const otherReviewer = await seedAndToken(app, 'rv-scope2@test.dev');
    const propertyId = await createProperty(owner.token);
    const propertyId2 = await createProperty(owner.token);

    const confirmCr = async (token: string, propId: string) => {
      const cr = await request(app.getHttpServer())
        .post('/contact-requests')
        .set(authHeader(token))
        .send({ propertyId: propId, method: 'PHONE' })
        .expect(201);
      await request(app.getHttpServer())
        .patch(`/contact-requests/${cr.body._id}/confirm`)
        .set(authHeader(owner.token))
        .expect(200);
      return cr.body._id as string;
    };

    // Same reviewer on a different property is fine.
    const crOtherProp = await confirmCr(reviewer.token, propertyId2);
    await createReview(reviewer.token, crOtherProp).expect(201);

    // A different reviewer on the first property is fine.
    const crOtherUser = await confirmCr(otherReviewer.token, propertyId);
    await createReview(otherReviewer.token, crOtherUser, 5).expect(201);
  });

  it('allows only one review per user/property under concurrent creates', async () => {
    const owner = await seedAndToken(app, 'rv-race-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'rv-race@test.dev');
    const propertyId = await createProperty(owner.token);

    const cr1 = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr1.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    const cr2 = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'WHATSAPP' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr2.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);

    // Fire both creates concurrently: the compound unique index guarantees
    // at most one wins even if both pass the service-level pre-check.
    const results = await Promise.all([
      createReview(reviewer.token, cr1.body._id, 4),
      createReview(reviewer.token, cr2.body._id, 2),
    ]);
    const statuses = results.map((r) => r.status).sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const list = await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(200);
    expect(list.body.meta.totalReviews).toBe(1);
  });
});

describe('User isolation & role escalation (integration)', () => {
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

  it('blocks non-admin access to other users and user management', async () => {
    const alice = await seedAndToken(app, 'iso-alice@test.dev');
    const bob = await seedAndToken(app, 'iso-bob@test.dev');

    // User list is admin-only.
    await request(app.getHttpServer())
      .get('/users')
      .set(authHeader(alice.token))
      .expect(403);

    // Cannot read, update or delete another user.
    const bobId = String(bob.user._id);
    await request(app.getHttpServer())
      .get(`/users/${bobId}`)
      .set(authHeader(alice.token))
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/users/${bobId}`)
      .set(authHeader(alice.token))
      .send({ name: 'hacked' })
      .expect(403);
    await request(app.getHttpServer())
      .delete(`/users/${bobId}`)
      .set(authHeader(alice.token))
      .expect(403);

    // Self-access still works.
    await request(app.getHttpServer())
      .get(`/users/${String(alice.user._id)}`)
      .set(authHeader(alice.token))
      .expect(200);
  });

  it('rejects role escalation via register and profile update', async () => {
    // Registration cannot smuggle a role.
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        name: 'escalate',
        email: 'escalate@test.dev',
        password: 'password123',
        role: 'admin',
      })
      .expect(400);

    const user = await seedAndToken(app, 'escalate2@test.dev');
    await request(app.getHttpServer())
      .patch(`/users/${String(user.user._id)}`)
      .set(authHeader(user.token))
      .send({ role: 'admin' })
      .expect(400);

    // Role is unchanged in the database.
    const fresh = await request(app.getHttpServer())
      .get(`/users/${String(user.user._id)}`)
      .set(authHeader(user.token))
      .expect(200);
    expect(fresh.body.role).toBe('seeker');
  });
});

describe('Historical records after property soft-delete (integration)', () => {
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
    return res.body.id as string;
  }

  it('keeps contact requests readable by requester, owner and admin only', async () => {
    const owner = await seedAndToken(app, 'hist-cr-owner@test.dev', 'owner');
    const requester = await seedAndToken(app, 'hist-cr@test.dev');
    const outsider = await seedAndToken(app, 'hist-cr-out@test.dev');
    const admin = await seedAndToken(app, 'hist-cr-admin@test.dev', 'admin');
    const propertyId = await createProperty(owner.token);

    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(requester.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);
    const crId = cr.body._id as string;

    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    // Requester, owner and admin can still read the historical request.
    for (const token of [requester.token, owner.token, admin.token]) {
      const res = await request(app.getHttpServer())
        .get(`/contact-requests/${crId}`)
        .set(authHeader(token))
        .expect(200);
      expect(res.body._id).toBe(crId);
    }

    // A third party still cannot.
    await request(app.getHttpServer())
      .get(`/contact-requests/${crId}`)
      .set(authHeader(outsider.token))
      .expect(403);

    // Admin's contact-request list includes the historical record.
    const adminList = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(admin.token))
      .expect(200);
    expect(
      adminList.body.data.some((r: { _id: string }) => r._id === crId),
    ).toBe(true);

    // Requester's own list still scoped to themselves.
    const myList = await request(app.getHttpServer())
      .get('/contact-requests/my')
      .set(authHeader(requester.token))
      .expect(200);
    expect(myList.body.data).toHaveLength(1);
    expect(myList.body.data[0]._id).toBe(crId);
  });

  it('lets only admins read reviews of a soft-deleted property', async () => {
    const owner = await seedAndToken(app, 'hist-rv-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'hist-rv@test.dev');
    const other = await seedAndToken(app, 'hist-rv-other@test.dev');
    const admin = await seedAndToken(app, 'hist-rv-admin@test.dev', 'admin');
    const propertyId = await createProperty(owner.token);

    const cr = await request(app.getHttpServer())
      .post('/contact-requests')
      .set(authHeader(reviewer.token))
      .send({ propertyId, method: 'PHONE' })
      .expect(201);
    await request(app.getHttpServer())
      .patch(`/contact-requests/${cr.body._id}/confirm`)
      .set(authHeader(owner.token))
      .expect(200);
    const review = await request(app.getHttpServer())
      .post('/reviews')
      .set(authHeader(reviewer.token))
      .send({ contactRequestId: cr.body._id, rating: 4 })
      .expect(201);
    const reviewId = review.body.id as string;

    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    // Public and regular users get 404 on both review surfaces.
    await request(app.getHttpServer()).get(`/reviews/${reviewId}`).expect(404);
    await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .expect(404);
    await request(app.getHttpServer())
      .get(`/reviews/${reviewId}`)
      .set(authHeader(other.token))
      .expect(404);
    await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .set(authHeader(other.token))
      .expect(404);

    // Admin can read the historical review by id and by property.
    const detail = await request(app.getHttpServer())
      .get(`/reviews/${reviewId}`)
      .set(authHeader(admin.token))
      .expect(200);
    expect(detail.body.id).toBe(reviewId);
    expect(detail.body.rating).toBe(4);

    const list = await request(app.getHttpServer())
      .get(`/reviews/property/${propertyId}`)
      .set(authHeader(admin.token))
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].id).toBe(reviewId);
    expect(list.body.meta.totalReviews).toBe(1);
  });

  it('hides deleted-property reviews from regular users in findMy, update and delete', async () => {
    const owner = await seedAndToken(app, 'hist-my-owner@test.dev', 'owner');
    const reviewer = await seedAndToken(app, 'hist-my@test.dev');
    const adminReviewer = await seedAndToken(
      app,
      'hist-my-admin@test.dev',
      'admin',
    );
    const propertyId = await createProperty(owner.token);
    const adminPropertyId = await createProperty(owner.token);

    const confirmAndReview = async (
      requesterToken: string,
      propId: string,
      rating: number,
    ) => {
      const cr = await request(app.getHttpServer())
        .post('/contact-requests')
        .set(authHeader(requesterToken))
        .send({ propertyId: propId, method: 'PHONE' })
        .expect(201);
      await request(app.getHttpServer())
        .patch(`/contact-requests/${cr.body._id}/confirm`)
        .set(authHeader(owner.token))
        .expect(200);
      const review = await request(app.getHttpServer())
        .post('/reviews')
        .set(authHeader(requesterToken))
        .send({ contactRequestId: cr.body._id, rating })
        .expect(201);
      return review.body.id as string;
    };

    const reviewId = await confirmAndReview(reviewer.token, propertyId, 4);
    const adminReviewId = await confirmAndReview(
      adminReviewer.token,
      adminPropertyId,
      5,
    );

    // Soft-delete both properties.
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/properties/${adminPropertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    // Regular user's findMy excludes the deleted-property review.
    const mine = await request(app.getHttpServer())
      .get('/reviews/my')
      .set(authHeader(reviewer.token))
      .expect(200);
    expect(mine.body.data).toHaveLength(0);
    expect(mine.body.meta.total).toBe(0);

    // Admin's findMy still shows their own historical review.
    const adminMine = await request(app.getHttpServer())
      .get('/reviews/my')
      .set(authHeader(adminReviewer.token))
      .expect(200);
    expect(adminMine.body.data).toHaveLength(1);
    expect(adminMine.body.data[0].id).toBe(adminReviewId);

    // The reviewer can no longer update or delete it — 404, not 403.
    await request(app.getHttpServer())
      .patch(`/reviews/${reviewId}`)
      .set(authHeader(reviewer.token))
      .send({ rating: 1 })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/reviews/${reviewId}`)
      .set(authHeader(reviewer.token))
      .expect(404);

    // Admin keeps manage rights on the historical review.
    await request(app.getHttpServer())
      .patch(`/reviews/${reviewId}`)
      .set(authHeader(adminReviewer.token))
      .send({ rating: 2 })
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/reviews/${reviewId}`)
      .set(authHeader(adminReviewer.token))
      .expect(200);
  });
});
