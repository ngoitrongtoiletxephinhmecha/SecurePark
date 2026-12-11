import { plainToInstance } from 'class-transformer';
import {
  IsBooleanString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

enum NodeEnvironment {
  Development = 'development',
  Test = 'test',
  Production = 'production',
}

class EnvironmentVariables {
  @IsEnum(NodeEnvironment)
  NODE_ENV: NodeEnvironment = NodeEnvironment.Development;

  @IsInt()
  @Min(1)
  PORT: number = 3000;

  @IsString()
  @MinLength(10)
  DATABASE_URL!: string;

  @IsOptional()
  @IsBooleanString()
  TRUST_PROXY?: string;

  @IsOptional()
  @IsBooleanString()
  SWAGGER_ENABLED?: string;

  @IsOptional()
  @IsBooleanString()
  DEMO_ACCOUNTS_ENABLED?: string;

  @IsOptional()
  @IsString()
  CORS_ORIGINS?: string;

  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET!: string;

  @IsString()
  @MinLength(1)
  JWT_ACCESS_EXPIRES_IN: string = '15m';

  @IsString()
  @MinLength(1)
  JWT_ISSUER: string = 'securepark-api';

  @IsString()
  @MinLength(1)
  JWT_AUDIENCE: string = 'securepark-mobile';

  @IsInt()
  @Min(1)
  REFRESH_TOKEN_TTL_DAYS: number = 7;

  @IsString()
  @MinLength(1)
  AES_ACTIVE_KEY_ID!: string;

  @IsString()
  @MinLength(2)
  AES_KEYS_JSON!: string;

  @IsInt()
  @Min(10)
  QR_TTL_SECONDS: number = 60;

  @IsInt()
  @Min(1)
  LOGIN_RATE_LIMIT_MAX: number = 5;

  @IsInt()
  @Min(1)
  LOGIN_RATE_LIMIT_TTL_SECONDS: number = 60;

  @IsInt()
  @Min(1)
  QR_VERIFY_RATE_LIMIT_MAX: number = 10;

  @IsInt()
  @Min(1)
  QR_VERIFY_RATE_LIMIT_TTL_SECONDS: number = 60;

  @IsInt()
  @Min(1)
  ALERT_WINDOW_MINUTES: number = 15;

  @IsInt()
  @Min(1)
  ALERT_LOGIN_FAILED_THRESHOLD: number = 5;

  @IsInt()
  @Min(1)
  ALERT_QR_ABUSE_THRESHOLD: number = 3;

  @IsInt()
  @Min(1)
  ALERT_QR_REPLAY_THRESHOLD: number = 1;

  @IsInt()
  @Min(1)
  ALERT_ACCESS_DENIED_THRESHOLD: number = 3;

  @IsInt()
  @Min(1)
  ALERT_RATE_LIMIT_THRESHOLD: number = 2;
}

/**
 * Validates required runtime environment variables at NestJS startup.
 * Fails fast if database URL, JWT secret, or AES key ring configuration is invalid.
 */
export function validateEnvironment(config: Record<string, unknown>): EnvironmentVariables {
  const numericKeys = [
    'PORT',
    'REFRESH_TOKEN_TTL_DAYS',
    'QR_TTL_SECONDS',
    'LOGIN_RATE_LIMIT_MAX',
    'LOGIN_RATE_LIMIT_TTL_SECONDS',
    'QR_VERIFY_RATE_LIMIT_MAX',
    'QR_VERIFY_RATE_LIMIT_TTL_SECONDS',
    'ALERT_WINDOW_MINUTES',
    'ALERT_LOGIN_FAILED_THRESHOLD',
    'ALERT_QR_ABUSE_THRESHOLD',
    'ALERT_QR_REPLAY_THRESHOLD',
    'ALERT_ACCESS_DENIED_THRESHOLD',
    'ALERT_RATE_LIMIT_THRESHOLD',
  ];

  const normalizedConfig: Record<string, unknown> = { ...config };
  for (const key of numericKeys) {
    if (typeof normalizedConfig[key] === 'string' && normalizedConfig[key] !== '') {
      normalizedConfig[key] = Number(normalizedConfig[key]);
    }
  }

  const validated = plainToInstance(EnvironmentVariables, normalizedConfig, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length > 0) {
    const messages = errors
      .map((err) => Object.values(err.constraints ?? {}).join(', '))
      .filter(Boolean)
      .join('; ');
    throw new Error(`Environment validation failed: ${messages}`);
  }

  // Validate AES keyring JSON structure and 32-byte key material.
  let parsedKeys: Record<string, unknown>;
  try {
    parsedKeys = JSON.parse(validated.AES_KEYS_JSON) as Record<string, unknown>;
  } catch {
    throw new Error('Environment validation failed: AES_KEYS_JSON must be valid JSON.');
  }

  const activeKeyB64 = parsedKeys[validated.AES_ACTIVE_KEY_ID];
  if (typeof activeKeyB64 !== 'string') {
    throw new Error(
      `Environment validation failed: AES_ACTIVE_KEY_ID "${validated.AES_ACTIVE_KEY_ID}" is missing from AES_KEYS_JSON.`,
    );
  }

  for (const [keyId, value] of Object.entries(parsedKeys)) {
    if (typeof value !== 'string' || Buffer.from(value, 'base64').length !== 32) {
      throw new Error(
        `Environment validation failed: AES key "${keyId}" must be a base64-encoded 32-byte key.`,
      );
    }
  }

  return validated;
}
