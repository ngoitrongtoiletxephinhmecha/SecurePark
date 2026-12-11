import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AlertStatus,
  SecurityEventType,
  SecuritySeverity,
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
import { PrismaService } from '../src/prisma/prisma.service';

const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

describe('Stage 4 — Security Monitoring, Alert Aggregation & Dashboard (e2e)', () => {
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
    process.env.ALERT_WINDOW_MINUTES = '15';
    process.env.ALERT_LOGIN_FAILED_THRESHOLD = '3';
    process.env.ALERT_QR_ABUSE_THRESHOLD = '2';
    process.env.ALERT_QR_REPLAY_THRESHOLD = '1';
    process.env.ALERT_ACCESS_DENIED_THRESHOLD = '2';
    process.env.ALERT_RATE_LIMIT_THRESHOLD = '2';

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
      refreshToken: loginRes.body.data.tokens.refreshToken as string,
    };
  }

  it('restricts all /security/* endpoints strictly to ADMIN', async () => {
    const customer = await createAndLoginUser(
      'cust@securepark.test',
      UserRole.CUSTOMER,
      'Customer',
    );
    const staff = await createAndLoginUser('staff@securepark.test', UserRole.STAFF, 'Staff');

    for (const token of [customer.token, staff.token]) {
      await request(app.getHttpServer())
        .get('/security/dashboard')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/security/logs')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      await request(app.getHttpServer())
        .get('/security/alerts')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    }
  });

  it('aggregates repeated login failures into one alert and handles ADMIN resolution + new wave', async () => {
    const admin = await createAndLoginUser('admin@securepark.test', UserRole.ADMIN, 'Admin');
    await createAndLoginUser('target@securepark.test', UserRole.CUSTOMER, 'Target User');

    // 2 failed logins -> below threshold 3, no alert yet
    for (let i = 0; i < 2; i++) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'target@securepark.test', password: 'WrongPassword!' })
        .expect(401);
    }

    let alertsRes = await request(app.getHttpServer())
      .get('/security/alerts?alertType=LOGIN_BRUTE_FORCE_THRESHOLD')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(alertsRes.body.data).toHaveLength(0);

    // 3rd failed login -> creates OPEN alert with eventCount=3
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'target@securepark.test', password: 'WrongPassword!' })
      .expect(401);

    // 4th failed login -> grouped into the SAME OPEN alert (eventCount=4)
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'target@securepark.test', password: 'WrongPassword!' })
      .expect(401);

    alertsRes = await request(app.getHttpServer())
      .get('/security/alerts?alertType=LOGIN_BRUTE_FORCE_THRESHOLD')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    expect(alertsRes.body.data).toHaveLength(1);
    const alert = alertsRes.body.data[0];
    expect(alert.status).toBe(AlertStatus.OPEN);
    expect(alert.eventCount).toBe(4);
    expect(alert.severity).toBe(SecuritySeverity.HIGH);

    // Admin acknowledges then resolves alert, recording ALERT_STATUS_CHANGED in logs
    const ackRes = await request(app.getHttpServer())
      .patch(`/security/alerts/${alert.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        status: AlertStatus.ACKNOWLEDGED,
        resolutionNote: 'Investigating brute force attempts',
      })
      .expect(200);
    expect(ackRes.body.data.status).toBe(AlertStatus.ACKNOWLEDGED);
    expect(ackRes.body.data.handledBy.id).toBe(admin.user.id);

    const resolvedRes = await request(app.getHttpServer())
      .patch(`/security/alerts/${alert.id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        status: AlertStatus.RESOLVED,
        resolutionNote: 'False alarm during training',
      })
      .expect(200);
    expect(resolvedRes.body.data.status).toBe(AlertStatus.RESOLVED);

    const statusChangeLogs = await request(app.getHttpServer())
      .get('/security/logs?eventType=ALERT_STATUS_CHANGED')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(statusChangeLogs.body.data).toHaveLength(2);

    // Another failed login creates a new OPEN alert rather than reopening RESOLVED alert
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'target@securepark.test', password: 'WrongPassword!' })
      .expect(401);

    const openAlerts = await request(app.getHttpServer())
      .get('/security/alerts?alertType=LOGIN_BRUTE_FORCE_THRESHOLD&status=OPEN')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(openAlerts.body.data).toHaveLength(1);
    expect(openAlerts.body.data[0].id).not.toBe(alert.id);
  });

  it('populates real Security Dashboard metrics, charts, and filtered paginated logs', async () => {
    const admin = await createAndLoginUser('admin@securepark.test', UserRole.ADMIN, 'Admin');
    const staff = await createAndLoginUser('staff@securepark.test', UserRole.STAFF, 'Staff');
    const customer = await createAndLoginUser(
      'cust@securepark.test',
      UserRole.CUSTOMER,
      'Customer',
    );

    // Trigger invalid QR (twice -> QR_ABUSE_PATTERN), QR replay (-> QR_REPLAY_ATTEMPT), and access denials
    await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: 'invalid-qr-token-0000001' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: 'invalid-qr-token-0000002' })
      .expect(400);

    // Real check-in + QR issue + check-out + QR replay
    const vRes = await request(app.getHttpServer())
      .post('/vehicles')
      .set('Authorization', `Bearer ${customer.token}`)
      .send({ licensePlate: '59F6-12345', vehicleType: VehicleType.MOTORBIKE })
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

    const qrRes = await request(app.getHttpServer())
      .post(`/qr/issue/${checkIn.body.data.id}`)
      .set('Authorization', `Bearer ${customer.token}`)
      .expect(201);

    await request(app.getHttpServer())
      .post('/parking/check-out')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: qrRes.body.data.qrToken, observedLicensePlate: '59F612345' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/qr/verify-exit')
      .set('Authorization', `Bearer ${staff.token}`)
      .send({ qrToken: qrRes.body.data.qrToken })
      .expect(409);

    // Refresh token reuse -> CRITICAL alert
    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: customer.refreshToken })
      .expect(200);
    expect(rotated.body.data.tokens.refreshToken).toBeDefined();

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: customer.refreshToken })
      .expect(401);

    // Query dashboard
    const dashRes = await request(app.getHttpServer())
      .get('/security/dashboard?days=7')
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    const dash = dashRes.body.data;
    expect(dash.summary.loginSuccessCount).toBe(3);
    expect(dash.summary.invalidQrCount).toBe(2);
    expect(dash.summary.qrReplayCount).toBe(1);
    expect(dash.summary.refreshReuseCount).toBe(1);
    expect(dash.summary.openAlerts).toBeGreaterThanOrEqual(3);
    expect(dash.dailyEvents).toHaveLength(7);
    expect(dash.severityDistribution.CRITICAL).toBeGreaterThanOrEqual(1);
    expect(dash.severityDistribution.HIGH).toBeGreaterThanOrEqual(1);

    // Paginated & filtered logs check
    const logsPage1 = await request(app.getHttpServer())
      .get(`/security/logs?page=1&limit=3&severity=${SecuritySeverity.HIGH}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);

    expect(logsPage1.body.meta.page).toBe(1);
    expect(logsPage1.body.meta.limit).toBe(3);
    expect(logsPage1.body.data.length).toBeGreaterThanOrEqual(1);
    expect(
      logsPage1.body.data.every(
        (item: { severity: string }) => item.severity === SecuritySeverity.HIGH,
      ),
    ).toBe(true);

    // Filter logs by eventType
    const replayLogs = await request(app.getHttpServer())
      .get(`/security/logs?eventType=${SecurityEventType.QR_REPLAY}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .expect(200);
    expect(replayLogs.body.data).toHaveLength(1);
  });
});
