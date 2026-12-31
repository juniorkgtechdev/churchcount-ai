import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { json } from 'express';
import * as crypto from 'crypto';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.module';
import { RedisService } from '../src/redis/redis.module';

function signPayload(rawBody: string, secret: string) {
  const timestamp = String(Date.now());
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return { timestamp, signature };
}

describe('ChurchCount AI — E2E Integration (Live PostgreSQL + Redis)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: RedisService;
  const hmacSecret = process.env.AI_ENGINE_HMAC_SECRET || 'dev_ai_engine_hmac_secret_replace_in_production';

  let adminToken = '';
  let campusNorteToken = '';
  let musicianToken = '';
  let churchId = '';
  let entranceMainId = '';
  let entranceSideId = '';
  let camMainId = '';
  let camSideId = '';
  let morningSessionId = '';
  let eveningSessionId = '';
  let joaoStaffId = '';
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    app.use(
      json({
        limit: '2mb',
        verify: (req: any, _res, buf) => {
          req.rawBody = buf.toString('utf8');
        },
      }),
    );
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();

    prisma = app.get(PrismaService);
    redis = app.get(RedisService);

    const church = await prisma.church.findUniqueOrThrow({ where: { slug: 'igreja-central-sede' } });
    churchId = church.id;
    const eMain = await prisma.entrance.findFirstOrThrow({ where: { churchId, code: 'ENTRADA-PRINCIPAL' } });
    const eSide = await prisma.entrance.findFirstOrThrow({ where: { churchId, code: 'ENTRADA-LATERAL' } });
    entranceMainId = eMain.id;
    entranceSideId = eSide.id;
    const cMain = await prisma.camera.findFirstOrThrow({ where: { churchId, entranceId: entranceMainId } });
    const cSide = await prisma.camera.findFirstOrThrow({ where: { churchId, entranceId: entranceSideId } });
    camMainId = cMain.id;
    camSideId = cSide.id;
    const joao = await prisma.staffMember.findFirstOrThrow({ where: { churchId, fullName: 'João Silva' } });
    joaoStaffId = joao.id;

    // Create two isolated fresh test sessions (Morning & Evening) so test runs are repeatable & clean
    const svc = await prisma.service.findFirstOrThrow({ where: { churchId } });
    const today = new Date();
    const dateOnly = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

    const sMorning = await prisma.serviceSession.create({
      data: {
        churchId,
        serviceId: svc.id,
        title: 'E2E Test — Culto Manhã',
        serviceDate: dateOnly,
        scheduledStartAt: new Date(Date.now() - 1800_000),
        scheduledEndAt: new Date(Date.now() + 3600_000),
        countWindowStartAt: new Date(Date.now() - 1800_000),
        countWindowEndAt: new Date(Date.now() + 3600_000),
        status: 'IN_PROGRESS',
        actualOpenedAt: new Date(),
        entrances: { create: [{ entranceId: entranceMainId }, { entranceId: entranceSideId }] },
        cameras: { create: [{ cameraId: camMainId }, { cameraId: camSideId }] },
      },
    });
    morningSessionId = sMorning.id;
    createdSessionIds.push(morningSessionId);

    // Schedule & CONFIRM João Silva in Morning ONLY
    await prisma.staffSchedule.create({
      data: { churchId, serviceSessionId: morningSessionId, staffMemberId: joaoStaffId, status: 'CONFIRMED', confirmedAt: new Date() },
    });
    await prisma.teamAttendance.create({
      data: { churchId, serviceSessionId: morningSessionId, personType: 'STAFF', personId: joaoStaffId, status: 'CONFIRMED', validatedBy: 'APP_CONFIRM' },
    });

    const sEvening = await prisma.serviceSession.create({
      data: {
        churchId,
        serviceId: svc.id,
        title: 'E2E Test — Culto Noite',
        serviceDate: dateOnly,
        scheduledStartAt: new Date(Date.now() + 1800_000),
        scheduledEndAt: new Date(Date.now() + 7200_000),
        countWindowStartAt: new Date(Date.now() + 1800_000),
        countWindowEndAt: new Date(Date.now() + 7200_000),
        status: 'IN_PROGRESS', // opened for testing evening attendance
        actualOpenedAt: new Date(),
        entrances: { create: [{ entranceId: entranceMainId }, { entranceId: entranceSideId }] },
        cameras: { create: [{ cameraId: camMainId }, { cameraId: camSideId }] },
      },
    });
    eveningSessionId = sEvening.id;
    createdSessionIds.push(eveningSessionId);
  });

  afterAll(async () => {
    if (createdSessionIds.length) {
      await prisma.serviceSession.deleteMany({ where: { id: { in: createdSessionIds } } });
    }
    await app.close();
  });

  it('GET /health returns ok for PostgreSQL and Redis', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.dependencies.postgres).toBe('ok');
    expect(res.body.dependencies.redis).toBe('ok');
  });

  it('Authenticates users and revokes sessions cleanly', async () => {
    const adminRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@igrejacentral.org.br', password: 'ChurchCount@2026!' })
      .expect(201);
    adminToken = adminRes.body.accessToken;
    expect(adminRes.body.user.roles).toContain('ADMIN');

    const norteRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'admin@campusnorte.org.br', password: 'ChurchCount@2026!' })
      .expect(201);
    campusNorteToken = norteRes.body.accessToken;

    const musRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'musico@igrejacentral.org.br', password: 'ChurchCount@2026!' })
      .expect(201);
    musicianToken = musRes.body.accessToken;

    // Logout revokes token immediately
    const tempLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'operador@igrejacentral.org.br', password: 'ChurchCount@2026!' })
      .expect(201);
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${tempLogin.body.accessToken}`)
      .expect(201);
    await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tempLogin.body.accessToken}`)
      .expect(401);
  });

  it('Enforces RBAC and multi-tenant isolation', async () => {
    // Musician CANNOT access cameras write or staff list
    await request(app.getHttpServer())
      .get('/api/v1/staff')
      .set('Authorization', `Bearer ${musicianToken}`)
      .expect(403);

    // Tenant B admin CANNOT see Tenant A sessions
    const norteSessions = await request(app.getHttpServer())
      .get('/api/v1/services/sessions')
      .set('Authorization', `Bearer ${campusNorteToken}`)
      .expect(200);
    expect(norteSessions.body.find((s: any) => s.id === morningSessionId)).toBeUndefined();

    // Cameras endpoint NEVER leaks plaintext or encrypted RTSP URL
    const camsRes = await request(app.getHttpServer())
      .get('/api/v1/cameras')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(camsRes.body.length).toBeGreaterThanOrEqual(2);
    expect(camsRes.body[0].rtspUrlEncrypted).toBeUndefined();
    expect(camsRes.body[0].rtspUrl).toBeUndefined();
    expect(camsRes.body[0].rtspConfigured).toBe(true);
  });

  it('Rejects unsigned AI Engine payloads with 401', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/counting/ai-events')
      .send({ churchId, serviceSessionId: morningSessionId })
      .expect(401);
  });

  it('Enforces cross-entrance deduplication, OUT/return ignoring, and concurrency safety', async () => {
    const postAi = (payload: Record<string, unknown>) => {
      const raw = JSON.stringify(payload);
      const { timestamp, signature } = signPayload(raw, hmacSecret);
      return request(app.getHttpServer())
        .post('/api/v1/counting/ai-events')
        .set('Content-Type', 'application/json')
        .set('x-ai-timestamp', timestamp)
        .set('x-ai-signature', signature)
        .send(raw);
    };

    const suffix = crypto.randomBytes(4).toString('hex');

    // 1. Visitor enters Entrance 1 -> COUNTED as ADULT
    const r1 = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceMainId, cameraId: camMainId,
      externalEventId: `e2e-v1-e1-${suffix}`, trackerId: 't1', reidClusterId: `anon-cluster-1-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.94,
    }).expect(201);
    expect(r1.body.counted).toBe(true);
    expect(r1.body.category).toBe('ADULT');

    // 2. Same visitor EXITS Entrance 2 -> IGNORED
    const rOut = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceSideId, cameraId: camSideId,
      externalEventId: `e2e-v1-out-${suffix}`, trackerId: 't2', reidClusterId: `anon-cluster-1-${suffix}`,
      direction: 'OUT', visualCategoryHint: 'ADULT', visualConfidence: 0.92,
    }).expect(201);
    expect(rOut.body.counted).toBe(false);
    expect(rOut.body.reason).toBe('EXIT_EVENT_IGNORED_FOR_COUNT');

    // 3. Same visitor RETURNS through Entrance 2 -> DEDUPLICATED (cross-entrance!)
    const rReturn = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceSideId, cameraId: camSideId,
      externalEventId: `e2e-v1-ret-${suffix}`, trackerId: 't3', reidClusterId: `anon-cluster-1-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.93,
    }).expect(201);
    expect(rReturn.body.counted).toBe(false);
    expect(rReturn.body.deduplicated).toBe(true);

    // 4. Child enters Entrance 2 -> COUNTED as CHILD
    const rChild = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceSideId, cameraId: camSideId,
      externalEventId: `e2e-child-${suffix}`, trackerId: 't4', reidClusterId: `anon-child-${suffix}`,
      direction: 'IN', visualCategoryHint: 'CHILD', visualConfidence: 0.89,
    }).expect(201);
    expect(rChild.body.counted).toBe(true);
    expect(rChild.body.category).toBe('CHILD');

    // 5. Concurrent race condition: 5 simultaneous events for same anonymous cluster
    const raceCluster = `race-cluster-${suffix}`;
    const raceResults = await Promise.all(
      Array.from({ length: 5 }, (_, idx) =>
        postAi({
          churchId, serviceSessionId: morningSessionId,
          entranceId: idx % 2 === 0 ? entranceMainId : entranceSideId,
          cameraId: idx % 2 === 0 ? camMainId : camSideId,
          externalEventId: `e2e-race-${idx}-${suffix}`,
          trackerId: `race-t${idx}`,
          reidClusterId: raceCluster,
          direction: 'IN',
          visualCategoryHint: 'ADULT',
          visualConfidence: 0.95,
        }),
      ),
    );
    const countedInRace = raceResults.filter((r) => r.body.counted === true);
    expect(countedInRace.length).toBe(1);

    // 6. Low-confidence staff match falls back safely to anonymous ADULT
    const rLowConf = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceMainId, cameraId: camMainId,
      externalEventId: `e2e-lowconf-${suffix}`, trackerId: 't9', reidClusterId: `anon-lowconf-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.9,
      matchedPersonType: 'STAFF', matchedPersonId: joaoStaffId, matchConfidence: 0.45,
    }).expect(201);
    expect(rLowConf.body.counted).toBe(true);
    expect(rLowConf.body.category).toBe('ADULT');
    expect(rLowConf.body.classificationSource).toBe('ANONYMOUS_AI');
  });

  it('Classifies João Silva dynamically: STAFF in morning (scheduled+confirmed), ADULT in evening (unscheduled)', async () => {
    const postAi = (payload: Record<string, unknown>) => {
      const raw = JSON.stringify(payload);
      const { timestamp, signature } = signPayload(raw, hmacSecret);
      return request(app.getHttpServer())
        .post('/api/v1/counting/ai-events')
        .set('Content-Type', 'application/json')
        .set('x-ai-timestamp', timestamp)
        .set('x-ai-signature', signature)
        .send(raw);
    };

    const suffix = crypto.randomBytes(4).toString('hex');

    // Morning: João IS scheduled and confirmed -> STAFF
    const morningJoao = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceMainId, cameraId: camMainId,
      externalEventId: `e2e-joao-am-${suffix}`, trackerId: 'tm1', reidClusterId: `j-am-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.95,
      matchedPersonType: 'STAFF', matchedPersonId: joaoStaffId, matchConfidence: 0.93,
    }).expect(201);
    expect(morningJoao.body.counted).toBe(true);
    expect(morningJoao.body.category).toBe('STAFF');
    expect(morningJoao.body.classificationSource).toBe('BIOMETRIC_AND_SCHEDULE');

    // Morning: João enters again via Side Entrance -> DEDUPLICATED
    const morningJoaoDup = await postAi({
      churchId, serviceSessionId: morningSessionId, entranceId: entranceSideId, cameraId: camSideId,
      externalEventId: `e2e-joao-am2-${suffix}`, trackerId: 'tm2', reidClusterId: `j-am2-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.95,
      matchedPersonType: 'STAFF', matchedPersonId: joaoStaffId, matchConfidence: 0.91,
    }).expect(201);
    expect(morningJoaoDup.body.counted).toBe(false);
    expect(morningJoaoDup.body.deduplicated).toBe(true);

    // Evening: João is NOT scheduled -> COUNTED AGAIN (different session), as ADULT (visitor)!
    const eveningJoao = await postAi({
      churchId, serviceSessionId: eveningSessionId, entranceId: entranceMainId, cameraId: camMainId,
      externalEventId: `e2e-joao-pm-${suffix}`, trackerId: 'tp1', reidClusterId: `j-pm-${suffix}`,
      direction: 'IN', visualCategoryHint: 'ADULT', visualConfidence: 0.95,
      matchedPersonType: 'STAFF', matchedPersonId: joaoStaffId, matchConfidence: 0.94,
    }).expect(201);
    expect(eveningJoao.body.counted).toBe(true);
    expect(eveningJoao.body.category).toBe('ADULT');
    expect(eveningJoao.body.classificationSource).toBe('REGISTERED_UNSCHEDULED_AS_VISITOR');
  });

  it('Purges ephemeral ReID Redis keys on session close (LGPD) and generates reports + CSV', async () => {
    // Seed ephemeral Redis keys for morning session
    await redis.client.set(`reid:${morningSessionId}:cluster-abc`, 'ephemeral', 'EX', 3600);
    await request(app.getHttpServer())
      .patch(`/api/v1/services/sessions/${morningSessionId}/transition`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'CLOSE', notes: 'Encerrado após validação E2E' })
      .expect(200);
    const existsAfterClose = await redis.client.get(`reid:${morningSessionId}:cluster-abc`);
    expect(existsAfterClose).toBeNull();

    // Report differentiates participations vs distinct identified staff
    const rep = await request(app.getHttpServer())
      .get('/api/v1/reports/attendance')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(rep.body.metricSemantics.participations).toBeDefined();
    expect(rep.body.totals.distinctIdentifiedStaff).toBeGreaterThanOrEqual(1);

    const csv = await request(app.getHttpServer())
      .get('/api/v1/reports/attendance/export/csv')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(csv.text).toContain('Total_Participacoes,Adultos,Criancas,Staff,Musicos');
  });
});
