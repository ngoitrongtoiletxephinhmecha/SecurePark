import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { ReviewStatus } from '@prisma/client';
import { AuthenticatedUser } from '../types/auth-user.type';

@Injectable()
export class ResidentReadyGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    if (user.residentStatus && user.residentStatus !== ReviewStatus.APPROVED) {
      throw new ForbiddenException({
        code: 'RESIDENT_APPROVAL_REQUIRED',
        message: 'Cần xác minh email và được duyệt hồ sơ cư dân.',
      });
    }
    return true;
  }
}
