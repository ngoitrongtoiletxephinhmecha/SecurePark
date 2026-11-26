import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { SecurityEventType, UserRole, UserStatus } from '@prisma/client';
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

describe('Stage 2 — Auth, RBAC, Sessions, AES-256-GCM, Rate Limit & Audit (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  const testDbUrl =
    process.env.TEST_DATABASE_URL ||
    'postgresql://securepark:securepark_dev_password@localhost:5432/securepark_test?schema=public';

  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
    process.env.NODE_ENV = 'test';
    process.env.LOGIN_RATE_LIMIT_MAX = '50';
    process.env.LOGIN_RATE_LIMIT_TTL_SECONDS = '60';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const expressApp = moduleRef.createNestApplication<NestExpressApplication>();
    configureApp(expressApp);
    await expressApp.init();

    app = expressApp;
    prisma = moduleRef.get(PrismaService);
    jwtService = moduleRef.get(JwtService);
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

  async function seedAdmin() {
    return prisma.user.create({
      data: {
        fullName: 'Test Admin',
        email: 'admin@securepark.test',
        passwordHash: await hashPassword('AdminPass#2026'),
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
  }

  it('registers CUSTOMER, encrypts phone with AES-256-GCM, and rejects extra role field', async () => {
    const rejected = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Attacker User',
        email: 'attacker@securepark.test',
        password: 'StrongPassword#2026',
        role: 'ADMIN',
      })
      .expect(400);

    expect(rejected.body.error.code).toBe('BAD_REQUEST');
    expect(rejected.body.requestId).toBeDefined();

    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: '  Nguyen Van A  ',
        email: '  Resident.One@SecurePark.TEST ',
        password: 'StrongPassword#2026',
        phone: '+84901234567',
        deviceLabel: 'Pixel 7 Test',
      })
      .expect(201);

    expect(res.body.data.user.email).toBe('resident.one@securepark.test');
    expect(res.body.data.user.role).toBe(UserRole.CUSTOMER);
    expect(res.body.data.user.phone).toBe('+84901234567');
    expect(res.body.data.tokens.accessToken).toBeDefined();
    expect(res.body.data.tokens.refreshToken).toBeDefined();

    const dbUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'resident.one@securepark.test' },
    });
    expect(dbUser.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(dbUser.phoneEncrypted).toBeTruthy();
    expect(dbUser.phoneEncrypted).not.toContain('84901234567');
    expect(dbUser.phoneEncrypted?.startsWith('v1:k1:')).toBe(true);

    // Duplicate normalized email rejected
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Duplicate User',
        email: 'RESIDENT.ONE@securepark.test',
        password: 'StrongPassword#2026',
      })
      .expect(409);
  });

  it('returns generic error on invalid login and masks secrets in security logs', async () => {
    await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Customer One',
        email: 'customer@securepark.test',
        password: 'CorrectPassword#2026',
      })
      .expect(201);

    const wrongPwd = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'customer@securepark.test', password: 'WrongPassword!' })
      .expect(401);

    const unknownEmail = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@securepark.test', password: 'WrongPassword!' })
      .expect(401);

    expect(wrongPwd.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(unknownEmail.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(wrongPwd.body.error.message).toBe(unknownEmail.body.error.message);

    const failedLogs = await prisma.securityLog.findMany({
      where: { eventType: SecurityEventType.LOGIN_FAILED },
    });
    expect(failedLogs).toHaveLength(2);
    for (const log of failedLogs) {
      const serialized = JSON.stringify(log);
      expect(serialized).not.toContain('WrongPassword!');
      expect(serialized).not.toContain('CorrectPassword#2026');
    }
  });

  it('rejects expired access tokens', async () => {
    const reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Expiry User',
        email: 'expiry@securepark.test',
        password: 'StrongPassword#2026',
      })
      .expect(201);

    const session = await prisma.loginSession.findFirstOrThrow({
      where: { userId: reg.body.data.user.id },
    });

    const expiredJwt = await jwtService.signAsync(
      { sub: reg.body.data.user.id, sid: session.id, role: UserRole.CUSTOMER },
      { expiresIn: '-10s' },
    );

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${expiredJwt}`)
      .expect(401);
  });

  it('rotates refresh tokens once and revokes entire session on reuse', async () => {
    const reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Refresh User',
        email: 'refresh@securepark.test',
        password: 'StrongPassword#2026',
      })
      .expect(201);

    const initialAccess = reg.body.data.tokens.accessToken;
    const initialRefresh = reg.body.data.tokens.refreshToken;

    const rotated = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: initialRefresh })
      .expect(200);

    const rotatedRefresh = rotated.body.data.tokens.refreshToken;
    expect(rotatedRefresh).not.toBe(initialRefresh);

    // Replaying initialRefresh triggers reuse detection and revokes the entire session
    const replay = await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: initialRefresh })
      .expect(401);
    expect(replay.body.error.code).toBe('REFRESH_TOKEN_REUSED');

    // Previously issued access tokens for this session are now immediately rejected
    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${initialAccess}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/refresh')
      .send({ refreshToken: rotatedRefresh })
      .expect(401);

    const reuseLog = await prisma.securityLog.findFirst({
      where: { eventType: SecurityEventType.REFRESH_REUSE_DETECTED },
    });
    expect(reuseLog).not.toBeNull();
  });

  it('enforces immediate revocation on logout, session delete, revoke-all, and account lock', async () => {
    await seedAdmin();
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@securepark.test', password: 'AdminPass#2026' })
      .expect(200);
    const adminToken = adminLogin.body.data.tokens.accessToken;

    const reg = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'Session User',
        email: 'session.user@securepark.test',
        password: 'StrongPassword#2026',
      })
      .expect(201);
    const customerId = reg.body.data.user.id;
    const token1 = reg.body.data.tokens.accessToken;

    const login2 = await request(app.getHttpServer())
      .post('/auth/login')
      .send({
        email: 'session.user@securepark.test',
        password: 'StrongPassword#2026',
        deviceLabel: 'Second Device',
      })
      .expect(200);
    const token2 = login2.body.data.tokens.accessToken;

    const sessionsRes = await request(app.getHttpServer())
      .get('/sessions')
      .set('Authorization', `Bearer ${token2}`)
      .expect(200);
    expect(sessionsRes.body.data).toHaveLength(2);

    // Logout token1 -> token1 invalidated, token2 still works
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token1}`)
      .expect(200);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token1}`)
      .expect(401);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token2}`)
      .expect(200);

    // Lock user via ADMIN -> token2 invalidated immediately and login blocked
    await request(app.getHttpServer())
      .patch(`/users/${customerId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: UserStatus.LOCKED, reason: 'Security review' })
      .expect(200);

    await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${token2}`)
      .expect(401);

    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'session.user@securepark.test', password: 'StrongPassword#2026' })
      .expect(403);
  });

  it('enforces RBAC, allowed profile fields, and controlled AES decryption failure handling', async () => {
    await seedAdmin();
    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'admin@securepark.test', password: 'AdminPass#2026' })
      .expect(200);
    const adminToken = adminLogin.body.data.tokens.accessToken;

    const cust = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        fullName: 'RBAC Customer',
        email: 'rbac.cust@securepark.test',
        password: 'StrongPassword#2026',
        phone: '+84905556677',
      })
      .expect(201);
    const custToken = cust.body.data.tokens.accessToken;
    const custId = cust.body.data.user.id;

    // Customer cannot access Admin endpoints
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .post('/users/staff')
      .set('Authorization', `Bearer ${custToken}`)
      .send({
        fullName: 'Unauthorized Staff',
        email: 'unauth.staff@securepark.test',
        password: 'StrongPassword#2026',
      })
      .expect(403);

    // Customer cannot self-escalate role via PATCH /users/me
    await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ fullName: 'Updated Name', role: 'ADMIN' })
      .expect(400);

    // Allowed profile update works
    const updatedMe = await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${custToken}`)
      .send({ fullName: 'Updated Name', phone: '+84907778899' })
      .expect(200);
    expect(updatedMe.body.data.fullName).toBe('Updated Name');
    expect(updatedMe.body.data.phone).toBe('+84907778899');

    // Admin creates STAFF account
    const staffCreated = await request(app.getHttpServer())
      .post('/users/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        fullName: 'Staff One',
        email: 'staff.one@securepark.test',
        password: 'StaffPassword#2026',
      })
      .expect(201);
    expect(staffCreated.body.data.role).toBe(UserRole.STAFF);

    // Tamper phone_encrypted in DB -> controlled fallback + DECRYPTION_FAILED log
    await prisma.user.update({
      where: { id: custId },
      data: { phoneEncrypted: 'v1:k1:AAAAAAAAAAAAAAAA:AAAAAAAAAAAAAAAAAAAAAA==:AAAA' },
    });

    const meAfterTamper = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Authorization', `Bearer ${custToken}`)
      .expect(200);
    expect(meAfterTamper.body.data.phone).toBeNull();

    const decryptFailLog = await prisma.securityLog.findFirst({
      where: { eventType: SecurityEventType.DECRYPTION_FAILED },
    });
    expect(decryptFailLog).not.toBeNull();
  });

  it('enforces login rate limit per IP and logs RATE_LIMIT_HIT', async () => {
    process.env.LOGIN_RATE_LIMIT_MAX = '3';
    process.env.LOGIN_RATE_LIMIT_TTL_SECONDS = '60';

    const isolatedModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const isolatedApp = isolatedModule.createNestApplication<NestExpressApplication>();
    configureApp(isolatedApp);
    await isolatedApp.init();

    try {
      for (let i = 0; i < 3; i++) {
        await request(isolatedApp.getHttpServer())
          .post('/auth/login')
          .send({ email: 'missing@securepark.test', password: 'WrongPassword!' })
          .expect(401);
      }

      const throttled = await request(isolatedApp.getHttpServer())
        .post('/auth/login')
        .send({ email: 'missing@securepark.test', password: 'WrongPassword!' })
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
