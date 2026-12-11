import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import {
  AccountCodePurpose,
  AlertStatus,
  ParkingStatus,
  UserRole,
  UserStatus,
  VehicleType,
} from '@prisma/client';
import { setTimeout as wait } from 'node:timers/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AccountMailService } from '../src/auth/account-mail.service';
import { DEMO_ACCOUNT_EMAILS, DEMO_EXAMPLE_PASSWORD } from '../src/auth/demo-accounts';
import { hashPassword } from '../src/common/crypto/password-hash.util';
import { PrismaService } from '../src/prisma/prisma.service';

const envPath = resolve(__dirname, '../.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

describe('Stage 7 — Full 3-Role Demo Journey (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const mail = new Map<string, string>();
  const mailer = {
    sendCode: async (email: string, purpose: AccountCodePurpose, code: string) => {
      mail.set(email + ':' + purpose, code);
      await Promise.resolve();
    },
  };

  async function readCode(email: string, purpose: AccountCodePurpose) {
    const key = email + ':' + purpose;
    for (let attempt = 0; attempt < 100; attempt++) {
      const code = mail.get(key);
      if (code) return code;
      await wait(20);
    }
    throw new Error('Expected email did not arrive in the test inbox.');
  }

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
    })
      .overrideProvider(AccountMailService)
      .useValue(mailer)
      .compile();

    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(expressApp);
    await expressApp.init();

    app = expressApp;
    prisma = moduleRef.get(PrismaService);
  });

  beforeEach(async () => {
    mail.clear();
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "security_alerts",
        "security_logs",
        "qr_tokens",
        "parking_sessions",
        "refresh_tokens",
        "login_sessions",
        "vehicles",
        "users",
        "rooms"
      CASCADE;
    `);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('requires verified residency and vehicle approval before completing the parking journey', async () => {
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

    await request(app.getHttpServer())
      .post('/rooms')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ roomCode: 'A101', name: 'Phòng A101' })
      .expect(403);
    const room = await request(app.getHttpServer())
      .post('/rooms')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ roomCode: 'A101', name: 'Phòng A101' })
      .expect(201);

    // 2. Customer verifies their address and the admin reviews residency.
    const email = 'customer@securepark.test';
    const custReg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Demo Customer',
        email,
        password: demoPassword,
        phone: '+84901000003',
        roomCode: 'A101',
      })
      .expect(201);
    const custToken = custReg.body.data.tokens.accessToken as string;
    const custId = custReg.body.data.user.id as string;
    const residenceApproval = {
      decision: 'APPROVED',
      roomId: room.body.data.id,
      residencyChecked: true,
      expectedUpdatedAt: custReg.body.data.user.updatedAt,
    };

    await request(app.getHttpServer())
      .get('/vehicles')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/residents/${custId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(residenceApproval)
      .expect(409);
    const code = await readCode(email, AccountCodePurpose.VERIFY_EMAIL);
    await request(app.getHttpServer())
      .post('/auth/email/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ code })
      .expect(200);
    await request(app.getHttpServer())
      .post('/auth/email/verify')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ code })
      .expect(400);
    const cust = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(200);
    expect(cust.body.data.emailVerifiedAt).toBeTruthy();
    expect(cust.body.data.residentStatus).toBe('PENDING');
    await request(app.getHttpServer())
      .patch(`/residents/${custId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ ...residenceApproval, expectedUpdatedAt: cust.body.data.updatedAt })
      .expect(200);
    await request(app.getHttpServer())
      .patch(`/rooms/${room.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Phòng A101', active: false })
      .expect(409);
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
    const vehicle = vehicleRes.body.data;
    expect(vehicle.reviewStatus).toBe('PENDING');
    const blocked = await request(app.getHttpServer())
      .post('/parking/check-in')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ vehicleId: vehicle.id })
      .expect(409);
    expect(blocked.body.error.code).toBe('VEHICLE_APPROVAL_REQUIRED');
    const review = {
      decision: 'APPROVED',
      ownershipChecked: true,
      expectedUpdatedAt: vehicle.updatedAt,
    };
    await request(app.getHttpServer())
      .patch(`/vehicles/${vehicle.id}/review`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send(review)
      .expect(403);
    await request(app.getHttpServer())
      .patch(`/vehicles/${vehicle.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send(review)
      .expect(200);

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

  it('recovers a pending account using its mailbox and revokes existing sessions atomically', async () => {
    const email = 'reset@securepark.test';
    const password = 'InitialDemoPassword#2026';
    const nextPassword = 'NewDemoPassword#2026';
    const registered = await request(app.getHttpServer())
      .post('/auth/register')
      .send({ email, password, fullName: 'Reset Resident', roomCode: 'A101' })
      .expect(201);
    const { accessToken, refreshToken } = registered.body.data.tokens;
    const known = await request(app.getHttpServer())
      .post('/auth/password/forgot')
      .send({ email })
      .expect(202);
    const unknown = await request(app.getHttpServer())
      .post('/auth/password/forgot')
      .send({ email: 'other@securepark.test' })
      .expect(202);
    expect(known.body).toEqual(unknown.body);

    const code = await readCode(email, AccountCodePurpose.RESET_PASSWORD);
    const attempts = await Promise.all(
      Array.from({ length: 2 }, () =>
        request(app.getHttpServer())
          .post('/auth/password/reset')
          .send({ code, password: nextPassword }),
      ),
    );
    expect(attempts.map((attempt) => attempt.status).sort()).toEqual([200, 400]);
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .expect(401);
    await request(app.getHttpServer()).post('/auth/refresh').send({ refreshToken }).expect(401);
    await request(app.getHttpServer()).post('/auth/login').send({ email, password }).expect(401);
    const signedIn = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: nextPassword })
      .expect(200);
    expect(signedIn.body.data.user.emailVerifiedAt).toBeTruthy();
    expect(signedIn.body.data.user.residentStatus).toBe('PENDING');
  });

  it('lists only active demo accounts in an opted-in development environment', async () => {
    const config = app.get(ConfigService);
    const options = ['NODE_ENV', 'DEMO_ACCOUNTS_ENABLED', 'SEED_DEMO_PASSWORD'];
    const previous = options.map((key) => config.get<string>(key));
    const passwordHash = await hashPassword(DEMO_EXAMPLE_PASSWORD);
    await prisma.user.createMany({
      data: [
        {
          fullName: 'Demo Admin',
          email: DEMO_ACCOUNT_EMAILS.ADMIN,
          role: UserRole.ADMIN,
          passwordHash,
        },
        {
          fullName: 'Locked Staff',
          email: DEMO_ACCOUNT_EMAILS.STAFF,
          role: UserRole.STAFF,
          status: UserStatus.LOCKED,
          passwordHash,
        },
        {
          fullName: 'Demo Resident',
          email: DEMO_ACCOUNT_EMAILS.CUSTOMER,
          role: UserRole.CUSTOMER,
          passwordHash,
        },
        {
          fullName: 'Other Account',
          email: 'other@securepark.test',
          role: UserRole.ADMIN,
          passwordHash,
        },
      ],
    });

    const demoAccounts = () =>
      request(app.getHttpServer()).get('/auth/demo-accounts').expect('Cache-Control', 'no-store');
    const accounts = [
      { role: UserRole.ADMIN, email: DEMO_ACCOUNT_EMAILS.ADMIN },
      { role: UserRole.CUSTOMER, email: DEMO_ACCOUNT_EMAILS.CUSTOMER },
    ];
    try {
      config.set('DEMO_ACCOUNTS_ENABLED', 'true');
      config.set('SEED_DEMO_PASSWORD', DEMO_EXAMPLE_PASSWORD);
      config.set('NODE_ENV', 'production');
      await demoAccounts().expect(200, { data: { accounts: [] } });

      config.set('NODE_ENV', 'development');
      config.set('DEMO_ACCOUNTS_ENABLED', 'false');
      await demoAccounts().expect(200, { data: { accounts: [] } });

      config.set('DEMO_ACCOUNTS_ENABLED', 'true');
      config.set('SEED_DEMO_PASSWORD', 'CustomLocalPassword#2026');
      await demoAccounts().expect(200, { data: { accounts } });

      config.set('SEED_DEMO_PASSWORD', DEMO_EXAMPLE_PASSWORD);
      await demoAccounts().expect(200, {
        data: { accounts, examplePassword: DEMO_EXAMPLE_PASSWORD },
      });
    } finally {
      options.forEach((key, index) => config.set(key, previous[index]));
    }
  });
});
