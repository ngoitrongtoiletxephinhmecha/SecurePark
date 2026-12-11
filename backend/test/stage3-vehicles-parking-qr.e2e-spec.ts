import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  ParkingStatus,
  SecurityEventType,
  UserRole,
  UserStatus,
  VehicleType,
} from '@prisma/client';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/common/crypto/password-hash.util';
import { ParkingService } from '../src/parking/parking.service';
import { PrismaService } from '../src/prisma/prisma.service';

const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

describe('Stage 3 — Vehicles, Parking, QR Flow, Concurrency & Rollback (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let parkingService: ParkingService;

  const testDbUrl =
    process.env.TEST_DATABASE_URL ||
    'postgresql://securepark:securepark_dev_password@localhost:5432/securepark_test?schema=public';

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    process.env.NODE_ENV = 'test';
    process.env.LOGIN_RATE_LIMIT_MAX = '100';
    process.env.QR_VERIFY_RATE_LIMIT_MAX = '100';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(expressApp);
    await expressApp.init();

    app = expressApp;
    prisma = moduleRef.get(PrismaService);
    parkingService = moduleRef.get(ParkingService);
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "security_alerts",
        "security_logs",
        "qr_tokens",
        "parking_sessions",
        "refresh_tokens",
        "login_sessions",
        "vehicles",
        "users"
      CASCADE;
    `);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  async function createAndLoginUser(email: string, role: UserRole, fullName: string) {
    const password = 'TestPassword#2026';
    const user = await prisma.user.create({
      data: {
        fullName,
        email,
        passwordHash: await hashPassword(password),
        role,
        status: UserStatus.ACTIVE,
      },
    });

    const loginRes = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    return {
      user,
      token: loginRes.body.data.tokens.accessToken as string,
    };
  }

  it('enforces vehicle ownership, normalized plate uniqueness, and blocks archiving while PARKING', async () => {
    const cust1 = await createAndLoginUser(
      'cust1@securepark.test',
      UserRole.CUSTOMER,
      'Customer One',
    );
    const cust2 = await createAndLoginUser(
      'cust2@securepark.test',
      UserRole.CUSTOMER,
      'Customer Two',
    );
    const staff = await createAndLoginUser('staff1@securepark.test', UserRole.STAFF, 'Staff One');

    const v1 = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust1.token}`)
      .send({
        licensePlate: '59A1-123.45',
        vehicleType: VehicleType.MOTORBIKE,
        brand: 'Honda AirBlade',
        color: 'Black',
      })
      .expect(201);

    expect(v1.body.data.licensePlateNormalized).toBe('59A112345');

    // Duplicate normalized plate across active vehicles rejected with 409
    await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust2.token}`)
      .send({
        licensePlate: '59a1 12345',
        vehicleType: VehicleType.MOTORBIKE,
      })
      .expect(409);

    // Ownership isolation: cust2 cannot view/update/archive cust1's vehicle
    await request(app.getHttpServer())
      .get(`/vehicles/${v1.body.data.id}`)
      .set('Authorization', `Bearer ${cust2.token}`)
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/vehicles/${v1.body.data.id}`)
      .set('Authorization', `Bearer ${cust2.token}`)
      .expect(403);

    const deniedLog = await prisma.securityLog.findFirst({
      where: { eventType: SecurityEventType.VEHICLE_ACCESS_DENIED },
    });
    expect(deniedLog).not.toBeNull();

    // Staff searches by plate and gets minimal fields (no email/phone)
    const searchRes = await request(app.getHttpServer())
      .get('/vehicles/search?plate=59a1')
      .set('Authorization', `Bearer ${staff.token}`)
      .expect(200);

    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].ownerName).toBe('Customer One');
    expect(searchRes.body.data[0].email).toBeUndefined();
    expect(searchRes.body.data[0].phone).toBeUndefined();

    // Staff checks in vehicle
    await prisma.vehicle.update({
      where: { id: v1.body.data.id },
      data: { reviewStatus: 'APPROVED' },
    });
    const checkInRes = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ vehicleId: v1.body.data.id })
      .expect(201);

    const sessionId = checkInRes.body.data.id as string;

    // Customer cannot archive vehicle while PARKING
    const archiveBlocked = await request(app.getHttpServer())
      .delete(`/vehicles/${v1.body.data.id}`)
      .set('Authorization', `Bearer ${cust1.token}`)
      .expect(409);
    expect(archiveBlocked.body.error.code).toBe('VEHICLE_HAS_ACTIVE_PARKING_SESSION');

    // Complete check-out cleanly so we can verify soft-archive + history preservation + re-register
    const qrRes = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust1.token}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/parking/check-out')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({
        qrToken: qrRes.body.data.qrToken,
        observedLicensePlate: '59A1-12345',
      })
      .expect(200);

    await request(app.getHttpServer())
      .delete(`/vehicles/${v1.body.data.id}`)
      .set('Authorization', `Bearer ${cust1.token}`)
      .expect(200);

    // Parking history is preserved after archiving
    const historyRes = await request(app.getHttpServer())
      .get('/parking/history')
      .set('Authorization', `Bearer ${cust1.token}`)
      .expect(200);
    expect(historyRes.body.data).toHaveLength(1);
    expect(historyRes.body.data[0].status).toBe(ParkingStatus.COMPLETED);

    // Archived plate can now be registered again
    await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust2.token}`)
      .send({
        licensePlate: '59A1-12345',
        vehicleType: VehicleType.MOTORBIKE,
      })
      .expect(201);
  });

  it('enforces at most one active PARKING session per vehicle under concurrent check-in', async () => {
    const cust = await createAndLoginUser('cust@securepark.test', UserRole.CUSTOMER, 'Customer');
    const staff = await createAndLoginUser('staff@securepark.test', UserRole.STAFF, 'Staff');

    const vRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ licensePlate: '59B2-67890', vehicleType: VehicleType.MOTORBIKE })
      .expect(201);

    await prisma.vehicle.update({
      where: { id: vRes.body.data.id },
      data: { reviewStatus: 'APPROVED' },
    });
    const [r1, r2] = await Promise.all([
      request(app.getHttpServer())
        .post('/parking/check-in')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ vehicleId: vRes.body.data.id }),
      request(app.getHttpServer())
        .post('/parking/check-in')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ vehicleId: vRes.body.data.id }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);
  });

  it('handles QR issue/revocation/expiry/verify-exit/plate-mismatch and closed-session rejection', async () => {
    const cust = await createAndLoginUser('cust@securepark.test', UserRole.CUSTOMER, 'Customer');
    const otherCust = await createAndLoginUser('other@securepark.test', UserRole.CUSTOMER, 'Other');
    const staff = await createAndLoginUser('staff@securepark.test', UserRole.STAFF, 'Staff');

    const vRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ licensePlate: '59C3-11122', vehicleType: VehicleType.MOTORBIKE })
      .expect(201);

    await prisma.vehicle.update({
      where: { id: vRes.body.data.id },
      data: { reviewStatus: 'APPROVED' },
    });
    const checkIn = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ vehicleId: vRes.body.data.id })
      .expect(201);
    const sessionId = checkIn.body.data.id as string;

    // Other customer cannot issue QR for someone else's session
    await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${otherCust.token}`)
      .expect(403);

    // Issue QR #1 -> check anti-cache headers & opaque entropy (>= 128 bits -> >= 22 base64url chars)
    const qr1 = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(201);

    expect(qr1.headers['cache-control']).toContain('no-store');
    const token1 = qr1.body.data.qrToken as string;
    expect(token1.length).toBeGreaterThanOrEqual(22);

    // Issue QR #2 -> revokes QR #1 inside transaction
    const qr2 = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(201);
    const token2 = qr2.body.data.qrToken as string;
    expect(token2).not.toBe(token1);

    // QR #1 is revoked
    const verifyRevoked = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: token1 })
      .expect(409);
    expect(verifyRevoked.body.error.code).toBe('QR_REVOKED');

    // Invalid QR returns 400 QR_INVALID
    const verifyInvalid = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: 'nonexistent-opaque-token-123456' })
      .expect(400);
    expect(verifyInvalid.body.error.code).toBe('QR_INVALID');

    // Verify QR #2 leaves QR unused and session still PARKING
    const verifyValid = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: token2 })
      .expect(200);
    expect(verifyValid.body.data.licensePlateAtCheckIn).toBe('59C311122');

    // Wrong observed plate fails with 409 PLATE_MISMATCH and keeps QR unused
    const mismatch = await request(app.getHttpServer())
      .post('/parking/check-out')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: token2, observedLicensePlate: '59C3-99999' })
      .expect(409);
    expect(mismatch.body.error.code).toBe('PLATE_MISMATCH');

    // Simulate QR #2 expiry in DB (respecting CHECK (expires_at > created_at))
    await prisma.qrToken.updateMany({
      where: { sessionId, revokedAt: null },
      data: {
        createdAt: new Date(Date.now() - 120_000),
        expiresAt: new Date(Date.now() - 5000),
      },
    });

    const verifyExpired = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: token2 })
      .expect(400);
    expect(verifyExpired.body.error.code).toBe('QR_EXPIRED');

    // Issue fresh QR #3 and complete check-out
    const qr3 = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/parking/check-out')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: qr3.body.data.qrToken, observedLicensePlate: '59c3 11122' })
      .expect(200);

    // Cannot re-issue QR once session is COMPLETED
    const reissueClosed = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(409);
    expect(reissueClosed.body.error.code).toBe('SESSION_NOT_ACTIVE');

    // Ensure raw QR tokens were never written into security_logs
    const logs = await prisma.securityLog.findMany();
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(token1);
    expect(serializedLogs).not.toContain(token2);
    expect(serializedLogs).not.toContain(qr3.body.data.qrToken);
  });

  it('allows exactly one concurrent check-out to succeed and logs QR_REPLAY for the loser', async () => {
    const cust = await createAndLoginUser('cust@securepark.test', UserRole.CUSTOMER, 'Customer');
    const staff1 = await createAndLoginUser('staff1@securepark.test', UserRole.STAFF, 'Staff One');
    const staff2 = await createAndLoginUser('staff2@securepark.test', UserRole.STAFF, 'Staff Two');

    const vRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ licensePlate: '59D4-44556', vehicleType: VehicleType.CAR })
      .expect(201);

    await prisma.vehicle.update({
      where: { id: vRes.body.data.id },
      data: { reviewStatus: 'APPROVED' },
    });
    const checkIn = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staff1.token}`)
      .send({ vehicleId: vRes.body.data.id })
      .expect(201);

    const qrRes = await request(app.getHttpServer())
      .post(`/qr/issue/${checkIn.body.data.id}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(201);

    const [resA, resB] = await Promise.all([
      request(app.getHttpServer())
        .post('/parking/check-out')
        .set('Authorization', `Bearer ${staff1.token}`)
        .send({ qrToken: qrRes.body.data.qrToken, observedLicensePlate: '59D444556' }),
      request(app.getHttpServer())
        .post('/parking/check-out')
        .set('Authorization', `Bearer ${staff2.token}`)
        .send({ qrToken: qrRes.body.data.qrToken, observedLicensePlate: '59D444556' }),
    ]);

    const sorted = [resA, resB].sort((a, b) => a.status - b.status);
    expect(sorted[0].status).toBe(200);
    expect(sorted[1].status).toBe(409);
    expect(sorted[1].body.error.code).toBe('QR_ALREADY_USED');

    // Replay check on verify-exit also returns 409 QR_ALREADY_USED
    const replayVerify = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff1.token}`)
      .send({ qrToken: qrRes.body.data.qrToken })
      .expect(409);
    expect(replayVerify.body.error.code).toBe('QR_ALREADY_USED');

    const replayLogs = await prisma.securityLog.findMany({
      where: { eventType: SecurityEventType.QR_REPLAY },
    });
    expect(replayLogs.length).toBeGreaterThanOrEqual(2);

    const dbSession = await prisma.parkingSession.findUniqueOrThrow({
      where: { id: checkIn.body.data.id },
    });
    expect(dbSession.status).toBe(ParkingStatus.COMPLETED);
  });

  it('rolls back QR usedAt and session status completely if transaction fails mid-checkout', async () => {
    const cust = await createAndLoginUser('cust@securepark.test', UserRole.CUSTOMER, 'Customer');
    const staff = await createAndLoginUser('staff@securepark.test', UserRole.STAFF, 'Staff');

    const vRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${cust.token}`)
      .send({ licensePlate: '59E5-77889', vehicleType: VehicleType.MOTORBIKE })
      .expect(201);

    await prisma.vehicle.update({
      where: { id: vRes.body.data.id },
      data: { reviewStatus: 'APPROVED' },
    });
    const checkIn = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ vehicleId: vRes.body.data.id })
      .expect(201);
    const sessionId = checkIn.body.data.id as string;

    const qrRes = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${cust.token}`)
      .expect(201);

    const spy = jest
      .spyOn(parkingService, 'markSessionCompletedInTx')
      .mockRejectedValueOnce(new Error('Simulated DB failure mid-checkout'));

    try {
      await request(app.getHttpServer())
        .post('/parking/check-out')
        .set('Authorization', `Bearer ${staff.token}`)
        .send({ qrToken: qrRes.body.data.qrToken, observedLicensePlate: '59E577889' })
        .expect(500);
    } finally {
      spy.mockRestore();
    }

    // Verify full atomic rollback on BOTH qr_tokens and parking_sessions
    const dbSession = await prisma.parkingSession.findUniqueOrThrow({
      where: { id: sessionId },
    });
    expect(dbSession.status).toBe(ParkingStatus.PARKING);
    expect(dbSession.checkOutAt).toBeNull();

    const dbToken = await prisma.qrToken.findFirstOrThrow({
      where: { sessionId },
    });
    expect(dbToken.usedAt).toBeNull();
  });

  it('enforces per-account rate limit on POST /qr/verify-exit after authentication', async () => {
    process.env.QR_VERIFY_RATE_LIMIT_MAX = '3';
    process.env.QR_VERIFY_RATE_LIMIT_TTL_SECONDS = '60';

    const isolatedModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const isolatedApp = isolatedModule.createNestApplication<NestExpressApplication>();
    configureApp(isolatedApp);
    await isolatedApp.init();

    try {
      const password = 'StaffPassword#2026';
      await prisma.user.create({
        data: {
          fullName: 'Rate Limited Staff',
          email: 'ratelimit.staff@securepark.test',
          passwordHash: await hashPassword(password),
          role: UserRole.STAFF,
          status: UserStatus.ACTIVE,
        },
      });

      const login = await request(isolatedApp.getHttpServer())
        .post('/auth/login')
        .send({ email: 'ratelimit.staff@securepark.test', password })
        .expect(200);
      const staffToken = login.body.data.tokens.accessToken as string;

      for (let i = 0; i < 3; i++) {
        await request(isolatedApp.getHttpServer())
          .post('/qr/verify-exit')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ qrToken: 'nonexistent-opaque-token-123456' })
          .expect(400);
      }

      const throttled = await request(isolatedApp.getHttpServer())
        .post('/qr/verify-exit')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({ qrToken: 'nonexistent-opaque-token-123456' })
        .expect(429);

      expect(throttled.body.error.code).toBe('RATE_LIMIT_EXCEEDED');

      const rateLimitLog = await prisma.securityLog.findFirst({
        where: { eventType: SecurityEventType.RATE_LIMIT_HIT },
      });
      expect(rateLimitLog).not.toBeNull();
    } finally {
      await isolatedApp.close();
    }
  });
});
