import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { SecurityEventType, SecuritySeverity } from '@prisma/client';
import { Request, Response } from 'express';
import { RequestWithId } from '../../common/middleware/request-id.middleware';
import { AuthenticatedUser } from '../../common/types/auth-user.type';
import { extractClientIp } from '../../common/utils/security-sanitizer.util';
import { AuditService } from '../../security/audit.service';

/**
 * Post-authentication per-account rate limiter for QR exit verification (default: 10/min/account).
 */
@Injectable()
export class QrVerifyThrottlerGuard implements CanActivate {
  constructor(
    private readonly storage: ThrottlerStorageService,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithId & { user?: AuthenticatedUser }>();
    const response = http.getResponse<Response>();

    const userId = request.user?.userId;
    if (!userId) {
      return false;
    }

    const limit = Number(process.env.QR_VERIFY_RATE_LIMIT_MAX || 10);
    const ttlSeconds = Number(process.env.QR_VERIFY_RATE_LIMIT_TTL_SECONDS || 60);
    const ttlMs = ttlSeconds * 1000;

    const record = await this.storage.increment(
      `qr-verify:user:${userId}`,
      ttlMs,
      limit,
      ttlMs,
      'qr-verify',
    );

    const remaining = Math.max(0, limit - record.totalHits);
    response.setHeader('X-RateLimit-Limit', String(limit));
    response.setHeader('X-RateLimit-Remaining', String(remaining));
    response.setHeader('X-RateLimit-Reset', String(record.timeToExpire));

    if (record.totalHits > limit || record.isBlocked) {
      await this.auditService.recordEvent({
        userId,
        eventType: SecurityEventType.RATE_LIMIT_HIT,
        severity: SecuritySeverity.WARNING,
        ipAddress: extractClientIp(request as Request),
        requestId: request.requestId,
        description: `Authenticated QR verify rate limit exceeded for staff ${userId} (limit=${limit}).`,
        metadata: {
          method: request.method,
          path: request.path,
          reason: 'qr_verify_rate_limit',
        },
      });

      throw new HttpException(
        {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many QR verification attempts. Please wait before scanning again.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
