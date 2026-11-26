import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { SecurityEventType, SecuritySeverity, UserRole } from '@prisma/client';
import { Request } from 'express';
import { AuditService } from '../../security/audit.service';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { RequestWithId } from '../middleware/request-id.middleware';
import { AuthenticatedUser } from '../types/auth-user.type';
import { extractClientIp } from '../utils/security-sanitizer.util';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context
      .switchToHttp()
      .getRequest<RequestWithId & { user?: AuthenticatedUser }>();
    const user = request.user;

    if (user && requiredRoles.includes(user.role)) {
      return true;
    }

    await this.auditService.recordEvent({
      userId: user?.userId ?? null,
      eventType: SecurityEventType.ACCESS_DENIED,
      severity: SecuritySeverity.WARNING,
      ipAddress: extractClientIp(request as Request),
      requestId: request.requestId,
      description: `Role ${user?.role ?? 'ANONYMOUS'} denied access to ${request.method} ${request.path}.`,
      metadata: {
        role: user?.role ?? 'ANONYMOUS',
        method: request.method,
        path: request.path,
        requiredRoles: requiredRoles.join(','),
      },
    });

    throw new ForbiddenException({
      code: 'FORBIDDEN',
      message: 'You do not have permission to perform this action.',
    });
  }
}
