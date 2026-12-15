import { Controller, Get, Post } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { configureApp } from '../app.setup';

@Controller()
class TransportProbeController {
  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Post('probe')
  probe() {
    return { ok: true };
  }
}

async function createTestApp(configMap: Record<string, string>): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({
    controllers: [TransportProbeController],
    providers: [
      {
        provide: ConfigService,
        useValue: {
          get: <T>(key: string, defaultValue?: T): T =>
            (configMap[key] !== undefined ? configMap[key] : defaultValue) as T,
        },
      },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

describe('HTTPS Transport Enforcement & HSTS', () => {
  describe('when ENFORCE_HTTPS=true and TRUST_PROXY=loopback', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp({
        NODE_ENV: 'production',
        ENFORCE_HTTPS: 'true',
        TRUST_PROXY: 'loopback',
        BODY_LIMIT: '16kb',
        SWAGGER_ENABLED: 'false',
        CORS_ORIGINS: '',
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('rejects plaintext HTTP API requests with 403 HTTPS_REQUIRED', async () => {
      const response = await request(app.getHttpServer()).post('/probe').send({ ping: 1 });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        error: {
          code: 'HTTPS_REQUIRED',
        },
      });
    });

    it('allows /health over local HTTP for Docker and orchestrator healthchecks', async () => {
      const response = await request(app.getHttpServer()).get('/health');

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({ status: 'ok' });
    });

    it('accepts requests forwarded over HTTPS from trusted loopback proxy and sets HSTS header', async () => {
      const response = await request(app.getHttpServer())
        .post('/probe')
        .set('X-Forwarded-Proto', 'https')
        .send({ ping: 1 });

      expect(response.status).toBe(201);
      expect(response.body.data).toEqual({ ok: true });
      expect(response.headers['strict-transport-security']).toBe(
        'max-age=31536000; includeSubDomains; preload',
      );
    });
  });

  describe('when ENFORCE_HTTPS=true and TRUST_PROXY=false (anti-spoofing)', () => {
    let app: NestExpressApplication;

    beforeAll(async () => {
      app = await createTestApp({
        NODE_ENV: 'production',
        ENFORCE_HTTPS: 'true',
        TRUST_PROXY: 'false',
        BODY_LIMIT: '16kb',
        SWAGGER_ENABLED: 'false',
        CORS_ORIGINS: '',
      });
    });

    afterAll(async () => {
      await app.close();
    });

    it('ignores spoofed X-Forwarded-Proto: https header when proxy is not trusted', async () => {
      const response = await request(app.getHttpServer())
        .post('/probe')
        .set('X-Forwarded-Proto', 'https')
        .send({ ping: 1 });

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({
        error: {
          code: 'HTTPS_REQUIRED',
        },
      });
    });
  });
});
