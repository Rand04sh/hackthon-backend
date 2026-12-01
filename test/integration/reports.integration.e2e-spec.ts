import { ConflictException, INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PropertiesService } from '../../src/properties/properties.service.js';
import { Property } from '../../src/properties/schemas/property.schema.js';
import { Report } from '../../src/reports/schemas/report.schema.js';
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
  let reportModel: Model<Report>;
  let propertiesService: PropertiesService;

  beforeAll(async () => {
    ctx = await createTestApp();
    app = ctx.app;
    propertyModel = app.get<Model<Property>>(getModelToken(Property.name));
    reportModel = app.get<Model<Report>>(getModelToken(Report.name));
    propertiesService = app.get(PropertiesService);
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
    const owner = await seedAndToken(app, 'owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'reporter@test.dev');
    const propertyId = await createProperty(owner.token);

    const res = await createReport(reporter.token, propertyId, {
      details: 'looks fake',
    });
    expect(res.body.status).toBe('open');
    // The API surfaces `reason` as the free-text details when present.
    expect(res.body.reason).toBe('looks fake');
    expect(res.body.propertyId).toBe(propertyId);
    expect(res.body.propertyTitle).toBe('شقة للإيجار');
    expect(res.body.reporterName).toBe('reporter');
    expect(res.body.reporterEmail).toBe('reporter@test.dev');
    // The stored document keeps the structured reason/details pair.
    const stored = await reportModel.findById(res.body.id).lean();
    expect(stored?.reason).toBe('FAKE_LISTING');
    expect(stored?.details).toBe('looks fake');
  });

  it('rejects reporting your own property', async () => {
    const owner = await seedAndToken(app, 'self@test.dev', 'owner');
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
    const owner = await seedAndToken(app, 'dup-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'dup@test.dev');
    const propertyId = await createProperty(owner.token);
    await createReport(reporter.token, propertyId);
    await postReport(reporter.token, propertyId).expect(409);
  });

  it('rejects reporterId/status spoofing in the create body', async () => {
    const owner = await seedAndToken(app, 'spoof-owner@test.dev', 'owner');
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
    const owner = await seedAndToken(app, 'perm-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'perm@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;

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
    const owner = await seedAndToken(app, 'hide-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'hide@test.dev');
    const adminToken = await makeAdmin(app, 'hide-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE', note: 'confirmed fake' })
      .expect(201);

    expect(res.body.status).toBe('resolved');
    const reportDoc = await reportModel.findById(report.body.id).lean();
    expect(reportDoc?.status).toBe('ACCEPTED');
    expect(reportDoc?.action).toBe('HIDE');
    expect(reportDoc?.reviewNote).toBe('confirmed fake');
    expect(reportDoc?.reviewedAt).toBeTruthy();
    expect(reportDoc?.reviewedBy).toBeTruthy();
    const property = await getProperty(propertyId);
    expect(property?.status).toBe('hidden');
    expect(property?.hiddenByReport).toBe(true);
  });

  it('blocks owner confirm on a report-hidden property; admin unhide restores it', async () => {
    const owner = await seedAndToken(app, 'block-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'block@test.dev');
    const adminToken = await makeAdmin(app, 'block-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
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
    const owner = await seedAndToken(app, 'cron-owner@test.dev', 'owner');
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
    const owner = await seedAndToken(app, 'uh-owner@test.dev', 'owner');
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
    const owner = await seedAndToken(app, 'del-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'del@test.dev');
    const adminToken = await makeAdmin(app, 'del-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    ctx.cloudinary.deleteImage.mockClear();

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(201);

    expect(res.body.status).toBe('resolved');
    const reportDoc = await reportModel.findById(report.body.id).lean();
    expect(reportDoc?.action).toBe('DELETE');
    const property = await getProperty(propertyId);
    expect(property?.deletedAt).toBeTruthy();
    expect(property?.hiddenByReport).toBe(false);
    expect(ctx.cloudinary.deleteImage).not.toHaveBeenCalled();
  });

  it('accepts with NONE: property stays unchanged', async () => {
    const owner = await seedAndToken(app, 'none-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'none@test.dev');
    const adminToken = await makeAdmin(app, 'none-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'NONE' })
      .expect(201);

    const property = await getProperty(propertyId);
    expect(property?.status).toBe('active');
    expect(property?.deletedAt).toBeFalsy();
    expect(property?.hiddenByReport).toBe(false);
  });

  it('rejects a report without changing the property', async () => {
    const owner = await seedAndToken(app, 'rej-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'rej@test.dev');
    const adminToken = await makeAdmin(app, 'rej-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/reject`)
      .set(authHeader(adminToken))
      .send({ note: 'legitimate listing' })
      .expect(201);

    expect(res.body.status).toBe('resolved');
    const reportDoc = await reportModel.findById(report.body.id).lean();
    expect(reportDoc?.status).toBe('REJECTED');
    expect(reportDoc?.reviewNote).toBe('legitimate listing');
    expect(reportDoc?.reviewedBy).toBeTruthy();
    expect((await getProperty(propertyId))?.status).toBe('active');
  });

  it('lists reports paginated for admins with filters', async () => {
    const owner = await seedAndToken(app, 'list-owner@test.dev', 'owner');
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
    const owner = await seedAndToken(app, 'twice-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'twice@test.dev');
    const adminToken = await makeAdmin(app, 'twice-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;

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
    const owner = await seedAndToken(app, 'rent-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'rent@test.dev');
    const adminToken = await makeAdmin(app, 'rent-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    await propertyModel.findByIdAndUpdate(propertyId, { status: 'rented' });
    const report = await createReport(reporter.token, propertyId);

    await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(201);

    expect((await getProperty(propertyId))?.status).toBe('rented');
  });

  it('handles accept DELETE on an already-deleted property safely', async () => {
    const owner = await seedAndToken(app, 'gone-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'gone@test.dev');
    const adminToken = await makeAdmin(app, 'gone-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    await propertyModel.findByIdAndUpdate(propertyId, {
      deletedAt: new Date(),
    });

    const res = await request(app.getHttpServer())
      .post(`/reports/${report.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(201);
    expect(res.body.status).toBe('resolved');
  });

  it('allows a new report after the previous one was rejected', async () => {
    const owner = await seedAndToken(app, 're-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 're@test.dev');
    const adminToken = await makeAdmin(app, 're-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const first = await createReport(reporter.token, propertyId);
    await request(app.getHttpServer())
      .post(`/reports/${first.body.id}/reject`)
      .set(authHeader(adminToken))
      .send({})
      .expect(201);

    const second = await createReport(reporter.token, propertyId, {
      reason: 'OTHER',
    });
    expect(second.body.status).toBe('open');
  });

  it('allows only one concurrent accept to claim the report', async () => {
    const owner = await seedAndToken(app, 'race-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'race@test.dev');
    const adminA = await makeAdmin(app, 'race-admin-a@test.dev');
    const adminB = await makeAdmin(app, 'race-admin-b@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post(`/reports/${report.body.id}/accept`)
        .set(authHeader(adminA))
        .send({ action: 'HIDE' }),
      request(app.getHttpServer())
        .post(`/reports/${report.body.id}/accept`)
        .set(authHeader(adminB))
        .send({ action: 'DELETE' }),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    // Exactly one action ran: the property is either hidden or deleted,
    // and the report reflects the single winner with the claim released.
    const property = await getProperty(propertyId);
    const reportDoc = await reportModel.findById(report.body.id).lean();
    expect(reportDoc?.status).toBe('ACCEPTED');
    expect(['HIDE', 'DELETE']).toContain(reportDoc?.action);
    expect(reportDoc?.processingBy).toBeUndefined();
    expect(reportDoc?.processingToken).toBeUndefined();
    expect(reportDoc?.processingUntil).toBeUndefined();
    expect(Boolean(property?.deletedAt) || property?.status === 'hidden').toBe(
      true,
    );
  });

  it('fences a stale worker at the property write after losing the claim', async () => {
    const owner = await seedAndToken(app, 'fence-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'fence@test.dev');
    const reporter2 = await seedAndToken(app, 'fence2@test.dev');
    const adminA = await seedAndToken(app, 'fence-admin-a@test.dev', 'admin');
    const adminB = await seedAndToken(app, 'fence-admin-b@test.dev', 'admin');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;
    const key = `reportClaims.${reportId}`;

    const tokenA = new Types.ObjectId();
    const tokenB = new Types.ObjectId();
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 120_000);

    // Worker A claimed the report and mirrored its fence onto the property.
    await reportModel.updateOne(
      { _id: reportId },
      {
        $set: {
          status: 'PENDING',
          processingBy: adminA.user._id,
          processingToken: tokenA,
          processingUntil: past, // lease expired while A was stalled
        },
      },
    );
    await propertyModel.updateOne(
      { _id: propertyId },
      { $set: { [key]: { token: tokenA, until: past } } },
    );

    // Worker B (same role, possibly same admin identity) reclaimed both.
    await reportModel.updateOne(
      { _id: reportId },
      {
        $set: {
          processingBy: adminB.user._id,
          processingToken: tokenB,
          processingUntil: future,
        },
      },
    );
    await propertyModel.updateOne(
      { _id: propertyId },
      { $set: { [key]: { token: tokenB, until: future } } },
    );

    // A resumes inside applyAction and attempts the property write with its
    // stale fence — the conditional update matches nothing.
    await expect(
      propertiesService.hideAsAdmin(propertyId, true, {
        reportId,
        propertyId,
        token: tokenA,
      }),
    ).rejects.toThrow(ConflictException);
    expect((await getProperty(propertyId))?.status).toBe('active');

    // B's fence is the only one that can mutate the property.
    await propertiesService.hideAsAdmin(propertyId, true, {
      reportId,
      propertyId,
      token: tokenB,
    });
    expect((await getProperty(propertyId))?.status).toBe('hidden');

    // Same protection for DELETE on a fresh report cycle.
    const report2 = await createReport(reporter2.token, propertyId, {
      reason: 'OTHER',
    });
    const key2 = `reportClaims.${report2.body.id}`;
    await propertyModel.updateOne(
      { _id: propertyId },
      { $set: { [key2]: { token: tokenA, until: past } } },
    );
    await expect(
      propertiesService.remove(
        propertyId,
        { id: adminB.user._id.toString(), role: 'admin' },
        {
          reportId: report2.body.id,
          propertyId,
          token: tokenA,
        },
      ),
    ).rejects.toThrow(ConflictException);
    expect((await getProperty(propertyId))?.deletedAt).toBeFalsy();
    // B's claim gate mirrors its token onto the property (the expired A
    // mirror is reclaimable), then B's fenced write succeeds.
    const synced = await propertiesService.syncReportClaim(
      propertyId,
      report2.body.id,
      tokenB,
      future,
    );
    expect(synced).toBe(true);
    await propertiesService.remove(
      propertyId,
      { id: adminB.user._id.toString(), role: 'admin' },
      {
        reportId: report2.body.id,
        propertyId,
        token: tokenB,
      },
    );
    expect((await getProperty(propertyId))?.deletedAt).toBeInstanceOf(Date);
  });

  it('keeps the pinned action immutable across lease recovery', async () => {
    const owner = await seedAndToken(app, 'pin-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'pin@test.dev');
    const adminToken = await makeAdmin(app, 'pin-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;
    const past = new Date(Date.now() - 60_000);

    const pinReport = (action: string, extra: Record<string, unknown> = {}) =>
      reportModel.updateOne(
        { _id: reportId },
        {
          $set: {
            processingBy: new Types.ObjectId(),
            processingToken: new Types.ObjectId(),
            processingUntil: past, // lease expired — recoverable
            processingAction: action,
            ...extra,
          },
        },
      );

    // Worker A pinned DELETE and stalled before finalize. Worker B cannot
    // swap in HIDE — the claim loses before any property write.
    await pinReport('DELETE', { processingNote: 'first attempt' });
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(409);
    expect((await getProperty(propertyId))?.status).toBe('active');
    expect((await getProperty(propertyId))?.deletedAt).toBeFalsy();

    // The pinned intent itself survives the failed claim attempt.
    const afterConflict = await reportModel.findById(reportId).lean();
    expect(afterConflict?.processingAction).toBe('DELETE');

    // B retries with the pinned action: succeeds, pin is cleared on ACCEPTED.
    const res = await request(app.getHttpServer())
      .post(`/reports/${reportId}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE', note: 'second attempt' })
      .expect(201);
    expect(res.body.status).toBe('resolved');
    expect((await getProperty(propertyId))?.deletedAt).toBeInstanceOf(Date);
    const finalized = await reportModel.findById(reportId).lean();
    expect(finalized?.action).toBe('DELETE');
    expect(finalized?.processingAction).toBeUndefined();
    expect(finalized?.processingToken).toBeUndefined();
  });

  it('pins NONE and HIDE the same way across lease recovery', async () => {
    const owner = await seedAndToken(app, 'pin2-owner@test.dev', 'owner');
    const adminToken = await makeAdmin(app, 'pin2-admin@test.dev');
    const past = new Date(Date.now() - 60_000);

    // NONE pinned: a recovery attempt asking for DELETE is rejected.
    const p1 = await createProperty(owner.token);
    const r1 = await createReport(
      (await seedAndToken(app, 'pin2-r1@test.dev')).token,
      p1,
    );
    await reportModel.updateOne(
      { _id: r1.body.id },
      {
        $set: {
          processingUntil: past,
          processingAction: 'NONE',
        },
      },
    );
    await request(app.getHttpServer())
      .post(`/reports/${r1.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(409);
    expect((await getProperty(p1))?.deletedAt).toBeFalsy();
    await request(app.getHttpServer())
      .post(`/reports/${r1.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'NONE' })
      .expect(201);
    expect((await getProperty(p1))?.status).toBe('active');

    // HIDE pinned: recovery with DELETE conflicts, recovery with HIDE works.
    const p2 = await createProperty(owner.token);
    const r2 = await createReport(
      (await seedAndToken(app, 'pin2-r2@test.dev')).token,
      p2,
    );
    await reportModel.updateOne(
      { _id: r2.body.id },
      {
        $set: {
          processingUntil: past,
          processingAction: 'HIDE',
        },
      },
    );
    await request(app.getHttpServer())
      .post(`/reports/${r2.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'DELETE' })
      .expect(409);
    expect((await getProperty(p2))?.deletedAt).toBeFalsy();
    await request(app.getHttpServer())
      .post(`/reports/${r2.body.id}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(201);
    expect((await getProperty(p2))?.status).toBe('hidden');
  });

  it('cannot reject a report once an action intent is pinned', async () => {
    const owner = await seedAndToken(app, 'rejpin-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'rejpin@test.dev');
    const adminToken = await makeAdmin(app, 'rejpin-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;
    const past = new Date(Date.now() - 60_000);

    // Worker A pinned HIDE, possibly applied it, then stalled pre-finalize.
    // Even with the lease expired, reject must lose — atomically.
    await reportModel.updateOne(
      { _id: reportId },
      {
        $set: {
          processingUntil: past,
          processingAction: 'HIDE',
        },
      },
    );
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/reject`)
      .set(authHeader(adminToken))
      .send({ note: 'not an issue' })
      .expect(409);

    const stillPending = await reportModel.findById(reportId).lean();
    expect(stillPending?.status).toBe('PENDING');
    expect(stillPending?.processingAction).toBe('HIDE');
    expect((await getProperty(propertyId))?.status).toBe('active');

    // The pinned claim can still be completed with the same action.
    await request(app.getHttpServer())
      .post(`/reports/${reportId}/accept`)
      .set(authHeader(adminToken))
      .send({ action: 'HIDE' })
      .expect(201);
  });

  it('lets only one of accept or reject win a concurrent race', async () => {
    const owner = await seedAndToken(app, 'race2-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'race2@test.dev');
    const adminA = await makeAdmin(app, 'race2-admin-a@test.dev');
    const adminB = await makeAdmin(app, 'race2-admin-b@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;

    const results = await Promise.allSettled([
      request(app.getHttpServer())
        .post(`/reports/${reportId}/accept`)
        .set(authHeader(adminA))
        .send({ action: 'NONE' }),
      request(app.getHttpServer())
        .post(`/reports/${reportId}/reject`)
        .set(authHeader(adminB))
        .send({ note: 'spam' }),
    ]);

    const statuses = results.map((r) =>
      r.status === 'fulfilled' ? r.value.status : r.reason.status,
    );
    // Exactly one transition wins; the loser gets 409.
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(1);

    const final = await reportModel.findById(reportId).lean();
    expect(['ACCEPTED', 'REJECTED']).toContain(final?.status);
  });

  it('keeps reports on soft-deleted properties readable by admins', async () => {
    const owner = await seedAndToken(app, 'hist-rep-owner@test.dev', 'owner');
    const reporter = await seedAndToken(app, 'hist-rep@test.dev');
    const admin = await makeAdmin(app, 'hist-rep-admin@test.dev');
    const propertyId = await createProperty(owner.token);
    const report = await createReport(reporter.token, propertyId);
    const reportId = report.body.id as string;

    // Owner deletes the property directly; the report stays PENDING.
    await request(app.getHttpServer())
      .delete(`/properties/${propertyId}`)
      .set(authHeader(owner.token))
      .expect(200);

    const detail = await request(app.getHttpServer())
      .get(`/reports/${reportId}`)
      .set(authHeader(admin))
      .expect(200);
    expect(detail.body.id).toBe(reportId);
    expect(detail.body.status).toBe('open');

    const list = await request(app.getHttpServer())
      .get('/reports')
      .set(authHeader(admin))
      .expect(200);
    expect(
      list.body.data.some((r: { id: string }) => r.id === reportId),
    ).toBe(true);

    // Non-admins still cannot see reports at all.
    await request(app.getHttpServer())
      .get(`/reports/${reportId}`)
      .set(authHeader(reporter.token))
      .expect(403);
  });
});
