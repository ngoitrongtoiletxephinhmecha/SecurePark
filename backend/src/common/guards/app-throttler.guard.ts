import { ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  getOptionsToken,
  getStorageToken,
  ThrottlerGuard,
  ThrottlerLimitDetail,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { SecurityEventType, SecuritySeverity } from '@prisma/client';
import { Request } from 'express';
import { AuditService } from '../../security/audit.service';
import { RequestWithId } from '../middleware/request-id.middleware';
import { AuthenticatedUser } from '../types/auth-user.type';
import { extractClientIp } from '../utils/security-sanitizer.util';

/**
 * Single-instance in-memory rate limiter with security audit logging on limit breaches.
 * Note: For multi-instance horizontal scaling, replace the default in-memory ThrottlerStorage
 * with a shared Redis-backed ThrottlerStorage implementation.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  constructor(
    @Inject(getOptionsToken()) options: ThrottlerModuleOptions,
    @Inject(getStorageToken()) storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly auditService: AuditService,
  ) {
    super(options, storageService, reflector);
  }

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const expressReq = req as unknown as Request & { user?: AuthenticatedUser };
    if (expressReq.user?.userId) {
      return `user:${expressReq.user.userId}`;
    }
    return `ip:${extractClientIp(expressReq)}`;
  }

  protected override async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const request = context
      .switchToHttp()
      .getRequest<RequestWithId & { user?: AuthenticatedUser }>();

    await this.auditService.recordEvent({
      userId: request.user?.userId ?? null,
      eventType: SecurityEventType.RATE_LIMIT_HIT,
      severity: SecuritySeverity.WARNING,
      ipAddress: extractClientIp(request as Request),
      requestId: request.requestId,
      description: `Rate limit exceeded on ${request.method} ${request.path} (limit=${throttlerLimitDetail.limit}).`,
      metadata: {
        method: request.method,
        path: request.path,
        reason: 'rate_limit_exceeded',
      },
    });

    throw new HttpException(
      {
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please wait before trying again.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
