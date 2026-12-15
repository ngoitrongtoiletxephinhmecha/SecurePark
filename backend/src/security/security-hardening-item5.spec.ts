import { Body, Controller, INestApplication, Module, Post, Req } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { Request } from 'express';
import request from 'supertest';
import { configureApp, resolveTrustProxySetting } from '../app.setup';
import { extractClientIp } from '../common/utils/security-sanitizer.util';
import { SecurityCleanupService } from './security-cleanup.service';

@Controller('probe')
class ProbeController {
  @Post()
  echo(@Body() body: Record<string, unknown>, @Req() req: Request) {
    return {
      receivedKeys: Object.keys(body),
      detectedIp: extractClientIp(req),
    };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      ignoreEnvFile: true,
      load: [
        () => ({
          NODE_ENV: 'test',
          TRUST_PROXY: 'false',
          BODY_LIMIT: '16kb',
          SWAGGER_ENABLED: 'false',
        }),
      ],
    }),
  ],
  controllers: [ProbeController],
})
class ProbeAppModule {}

describe('Payload Size Limit, Trust Proxy Anti-Spoofing & Token Cleanup (Mục 5)', () => {
  describe('resolveTrustProxySetting', () => {
    it('maps false/empty to false, true/loopback to loopback, and preserves explicit CIDRs', () => {
      expect(resolveTrustProxySetting(undefined)).toBe(false);
      expect(resolveTrustProxySetting('')).toBe(false);
      expect(resolveTrustProxySetting('false')).toBe(false);
      expect(resolveTrustProxySetting('TRUE')).toBe('loopback');
      expect(resolveTrustProxySetting('loopback')).toBe('loopback');
      expect(resolveTrustProxySetting('loopback, 172.16.0.0/12')).toBe(
        'loopback, 172.16.0.0/12',
      );
    });
  });

  describe('16KB Body Limit, Malformed JSON & X-Forwarded-For Anti-Spoofing via configureApp()', () => {
    let app: INestApplication;

    beforeAll(async () => {
      const mod = await Test.createTestingModule({
        imports: [ProbeAppModule],
      }).compile();
      const expressApp = mod.createNestApplication<NestExpressApplication>();
      configureApp(expressApp);
      await expressApp.init();
      app = expressApp;
    });

    afterAll(async () => {
      await app.close();
    });

    it('accepts normal JSON payloads and ignores spoofed X-Forwarded-For when TRUST_PROXY=false', async () => {
      const res = await request(app.getHttpServer())
        .post('/probe')
        .set('X-Forwarded-For', '203.0.113.199')
        .send({ hello: 'world' })
        .expect(201);

      expect(res.body.data.receivedKeys).toEqual(['hello']);
      expect(res.body.data.detectedIp).toBe('127.0.0.1');
    });

    it('rejects oversized JSON payloads (>16KB) with 413 PAYLOAD_TOO_LARGE', async () => {
      const oversizedString = 'A'.repeat(24 * 1024);
      const res = await request(app.getHttpServer())
        .post('/probe')
        .send({ blob: oversizedString })
        .expect(413);

      expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('rejects malformed raw JSON with 400 BAD_REQUEST instead of 500', async () => {
      const res = await request(app.getHttpServer())
        .post('/probe')
        .set('Content-Type', 'application/json')
        .send('{"unclosed": "json"')
        .expect(400);

      expect(res.body.error.code).toBe('BAD_REQUEST');
    });
  });

  describe('SecurityCleanupService.purgeExpiredArtifacts', () => {
    it('purges only stale records older than retention cutoffs while preserving 30-day replay window', async () => {
      const now = new Date('2026-12-15T12:00:00.000Z');
      const dayMs = 24 * 60 * 60 * 1000;

      let challenges = [
        { id: 'c-stale', expiresAt: new Date(now.getTime() - 2 * dayMs) },
        { id: 'c-fresh', expiresAt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
      ];
      let qrTokens = [
        { id: 'qr-35d-old', expiresAt: new Date(now.getTime() - 35 * dayMs) },
        { id: 'qr-5d-recent-replay-guard', expiresAt: new Date(now.getTime() - 5 * dayMs) },
      ];
      let refreshTokens = [
        { id: 'rt-40d-old', sessionId: 's-old', expiresAt: new Date(now.getTime() - 40 * dayMs) },
        { id: 'rt-2d-recent', sessionId: 's-active', expiresAt: new Date(now.getTime() - 2 * dayMs) },
      ];
      let loginSessions = [
        { id: 's-old', expiresAt: new Date(now.getTime() - 40 * dayMs) },
        { id: 's-active', expiresAt: new Date(now.getTime() + 5 * dayMs) },
      ];

      const txMock = {
        mfaChallenge: {
          deleteMany: jest.fn(async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
            const before = challenges.length;
            challenges = challenges.filter((c) => c.expiresAt >= where.expiresAt.lt);
            return { count: before - challenges.length };
          }),
        },
        qrToken: {
          deleteMany: jest.fn(async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
            const before = qrTokens.length;
            qrTokens = qrTokens.filter((q) => q.expiresAt >= where.expiresAt.lt);
            return { count: before - qrTokens.length };
          }),
        },
        refreshToken: {
          deleteMany: jest.fn(async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
            const before = refreshTokens.length;
            refreshTokens = refreshTokens.filter((r) => r.expiresAt >= where.expiresAt.lt);
            return { count: before - refreshTokens.length };
          }),
        },
        loginSession: {
          deleteMany: jest.fn(async ({ where }: { where: { expiresAt: { lt: Date } } }) => {
            const before = loginSessions.length;
            loginSessions = loginSessions.filter((s) => {
              const expiredPastCutoff = s.expiresAt < where.expiresAt.lt;
              const hasChildRefresh = refreshTokens.some((r) => r.sessionId === s.id);
              return !(expiredPastCutoff && !hasChildRefresh);
            });
            return { count: before - loginSessions.length };
          }),
        },
      };

      const prismaMock = {
        $transaction: jest.fn(async (cb: (tx: typeof txMock) => Promise<unknown>) => cb(txMock)),
      };
      const configMock = {
        get: jest.fn((key: string, fb?: unknown) => {
          if (key === 'TOKEN_RETENTION_DAYS') return 30;
          if (key === 'NODE_ENV') return 'test';
          return fb;
        }),
      } as unknown as ConfigService;

      const cleanupService = new SecurityCleanupService(prismaMock as never, configMock);
      const report = await cleanupService.purgeExpiredArtifacts(now);

      expect(report.retentionDays).toBe(30);
      expect(report.deleted).toEqual({
        mfaChallenges: 1,
        qrTokens: 1,
        refreshTokens: 1,
        loginSessions: 1,
        total: 4,
      });

      // Recent tokens inside the 30-day replay window remain untouched!
      expect(qrTokens.map((q) => q.id)).toEqual(['qr-5d-recent-replay-guard']);
      expect(refreshTokens.map((r) => r.id)).toEqual(['rt-2d-recent']);
      expect(challenges.map((c) => c.id)).toEqual(['c-fresh']);
      expect(loginSessions.map((s) => s.id)).toEqual(['s-active']);
    });
  });
});
