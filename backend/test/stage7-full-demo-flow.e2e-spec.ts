import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AlertStatus, ParkingStatus, UserRole, UserStatus, VehicleType } from '@prisma/client';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { hashPassword } from '../src/common/crypto/password-hash.util';
import { PrismaService } from '../src/prisma/prisma.service';

const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

describe('Stage 7 — Full 3-Role Demo Journey (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const testDbUrl =
    process.env.TEST_DATABASE_URL ||
    'postgresql://securepark:securepark_dev_password@localhost:5432/securepark_test?schema=public';

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    process.env.NODE_ENV = 'test';
    process.env.LOGIN_RATE_LIMIT_MAX = '100';
    process.env.QR_VERIFY_RATE_LIMIT_MAX = '100';
    process.env.ALERT_QR_REPLAY_THRESHOLD = '1';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(expressApp);
    await expressApp.init();

    app = expressApp;
    prisma = moduleRef.get(PrismaService);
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

  it('executes complete demo flow: register/create staff -> check-in -> QR issue -> verify -> check-out -> replay alert -> admin resolve', async () => {
    const demoPassword = process.env.SEED_DEMO_PASSWORD || 'SecurePark#2026';

    await prisma.user.create({
      data: {
        fullName: 'Demo Admin',
        email: 'admin@securepark.test',
        passwordHash: await hashPassword(demoPassword),
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });

    // 1. Admin logs in and creates STAFF account
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@securepark.test', password: demoPassword })
      .expect(200);
    const adminToken = adminLogin.body.data.tokens.accessToken as string;

    await request(app.getHttpServer())
      .post('/users/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Demo Staff',
        email: 'staff@securepark.test',
        password: demoPassword,
      })
      .expect(201);

    const staffLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'staff@securepark.test', password: demoPassword })
      .expect(200);
    const staffToken = staffLogin.body.data.tokens.accessToken as string;

    // 2. Customer registers and adds motorbike
    const custReg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Demo Customer',
        email: 'customer@securepark.test',
        password: demoPassword,
        phone: '+84901000003',
      })
      .expect(201);
    const custToken = custReg.body.data.tokens.accessToken as string;

    const vehicleRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        licensePlate: '59A1-12345',
        vehicleType: VehicleType.MOTORBIKE,
        brand: 'Honda AirBlade',
        color: 'Black',
      })
      .expect(201);

    // 3. Staff searches plate and checks vehicle in
    const searchRes = await request(app.getHttpServer())
      .get('/vehicles/search?plate=59A1')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(searchRes.body.data).toHaveLength(1);
    expect(searchRes.body.data[0].id).toBe(vehicleRes.body.data.id);

    const checkInRes = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ vehicleId: vehicleRes.body.data.id })
      .expect(201);
    const sessionId = checkInRes.body.data.id as string;

    // 4. Customer opens active session and issues exit QR
    const activeRes = await request(app.getHttpServer())
      .get('/parking/active')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(200);
    expect(activeRes.body.data).toHaveLength(1);

    const qrRes = await request(app.getHttpServer())
      .post(`/qr/issue/${sessionId}`)
      .set('Authorization', `Bearer ${custToken}`)
      .expect(201);
    const qrToken = qrRes.body.data.qrToken as string;

    // 5. Staff scans QR -> verify-exit -> confirms check-out
    const verifyRes = await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ qrToken })
      .expect(200);
    expect(verifyRes.body.data.licensePlateAtCheckIn).toBe('59A112345');

    const checkOutRes = await request(app.getHttpServer())
      .post('/parking/check-out')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ qrToken, observedLicensePlate: '59A1-12345' })
      .expect(200);
    expect(checkOutRes.body.data.status).toBe(ParkingStatus.COMPLETED);

    // 6. Replay attack on same QR -> 409 QR_ALREADY_USED + QR_REPLAY alert
    await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ qrToken })
      .expect(409);

    // 7. Admin views dashboard, alerts, and resolves alert
    const dashRes = await request(app.getHttpServer())
      .get('/security/dashboard?days=7')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(dashRes.body.data.summary.qrReplayCount).toBe(1);
    expect(dashRes.body.data.summary.openAlerts).toBeGreaterThanOrEqual(1);

    const alertsRes = await request(app.getHttpServer())
      .get('/security/alerts?status=OPEN')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(alertsRes.body.data.length).toBeGreaterThanOrEqual(1);

    const alertId = alertsRes.body.data[0].id as string;
    const resolved = await request(app.getHttpServer())
      .patch(`/security/alerts/${alertId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: AlertStatus.RESOLVED, resolutionNote: 'Verified during demo' })
      .expect(200);
    expect(resolved.body.data.status).toBe(AlertStatus.RESOLVED);
  });
});
