import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { GlobalHttpExceptionFilter } from './common/filters/http-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response.interceptor';

/**
 * Configures security headers, proxy trust, validation, response/error envelopes,
 * and optional Swagger documentation on the NestExpressApplication instance.
 * Shared between `main.ts` and Supertest integration tests.
 */
export function configureApp(app: NestExpressApplication): void {
  const logger = new Logger('AppSetup');
  const configService = app.get(ConfigService);

  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  const trustProxy = configService.get<string>('TRUST_PROXY', 'false') === 'true';
  const swaggerEnabled = configService.get<string>('SWAGGER_ENABLED', 'false') === 'true';
  const corsOriginsRaw = configService.get<string>('CORS_ORIGINS', '');

  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());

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
