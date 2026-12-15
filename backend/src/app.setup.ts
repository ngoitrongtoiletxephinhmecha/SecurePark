import { HttpStatus, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response.interceptor';
import { RequestWithId } from './common/middleware/request-id.middleware';

/**
 * Resolves Express `trust proxy` configuration safely to prevent LAN clients from spoofing
 * `X-Forwarded-For` headers when the API listens on `0.0.0.0`:
 * - `'false'` or empty -> `false` (ignore `X-Forwarded-For`, always use TCP peer IP)
 * - `'true'` or `'loopback'` -> `'loopback'` (only trust proxy headers from `127.0.0.1/8` or `::1/128`)
 * - Custom subnet keyword/CIDR (e.g. `'loopback, 172.16.0.0/12'`) -> passed strictly to Express
 */
export function resolveTrustProxySetting(rawValue?: string): boolean | string {
  const trimmed = rawValue?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'false') {
    return false;
  }
  if (trimmed.toLowerCase() === 'true' || trimmed.toLowerCase() === 'loopback') {
    return 'loopback';
  }
  return trimmed;
}

/**
 * Rejects plaintext HTTP API requests when `ENFORCE_HTTPS=true` (production / behind TLS 1.3 proxy).
 * Relies on Express `req.secure` (which only honors `X-Forwarded-Proto: https` when `trust proxy`
 * matches a trusted proxy hop, preventing LAN clients from spoofing HTTPS).
 */
export function enforceHttpsMiddleware(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): void {
  if (req.secure || req.path === '/health') {
    next();
    return;
  }

  res.status(HttpStatus.FORBIDDEN).json({
    error: {
      code: 'HTTPS_REQUIRED',
      message: 'Plaintext HTTP is not allowed. Please connect over HTTPS (TLS 1.3).',
    },
    requestId: req.requestId ?? 'unknown',
  });
}

/**
 * Configures security headers, proxy trust, payload size limits, HTTPS enforcement,
 * validation, response/error envelopes, and optional Swagger documentation.
 * Shared between `main.ts` and Supertest integration tests.
 */
export function configureApp(app: NestExpressApplication): void {
  const logger = new Logger('AppSetup');
  const configService = app.get(ConfigService);

  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  const trustProxyRaw = configService.get<string>('TRUST_PROXY', 'false');
  const enforceHttps = configService.get<string>('ENFORCE_HTTPS', 'false') === 'true';
  const bodyLimit = configService.get<string>('BODY_LIMIT', '16kb');
  const swaggerEnabled = configService.get<string>('SWAGGER_ENABLED', 'false') === 'true';
  const corsOriginsRaw = configService.get<string>('CORS_ORIGINS', '');

  app.set('trust proxy', resolveTrustProxySetting(trustProxyRaw));

  app.useBodyParser('json', { limit: bodyLimit });
  app.useBodyParser('urlencoded', { extended: true, limit: bodyLimit });

  app.use(
    helmet({
      hsts:
        enforceHttps || nodeEnv === 'production'
          ? {
              maxAge: 31_536_000,
              includeSubDomains: true,
              preload: true,
            }
          : false,
    }),
  );

  if (enforceHttps) {
    app.use((req: Request, res: Response, next: NextFunction) =>
      enforceHttpsMiddleware(req as RequestWithId, res, next),
    );
  }

  const allowedOrigins = corsOriginsRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'X-Device-Label'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());
  app.useGlobalFilters(new GlobalHttpExceptionFilter());
  app.enableShutdownHooks();

  if (swaggerEnabled && nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('SecurePark API')
      .setDescription('Secure QR-based parking management REST API')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    logger.log(`Swagger UI enabled at /docs (NODE_ENV=${nodeEnv})`);
  }
}
