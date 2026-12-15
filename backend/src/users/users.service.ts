import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  SecurityEventType,
  SecuritySeverity,
  User,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DecryptionError, EncryptionService } from '../common/crypto/encryption.service';
import { hashPassword } from '../common/crypto/password-hash.util';
import { lockUserRow, runWithLockRetry } from '../common/database/row-lock.util';
import { normalizeEmail } from '../common/utils/normalization.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AdminResetPasswordDto } from './dto/admin-reset-password.dto';
import { CreateStaffDto } from './dto/create-staff.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UpdateUserStatusDto } from './dto/update-user-status.dto';

export interface SafeUserView {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  totpEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AuditContext {
  ipAddress?: string;
  requestId?: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryptionService: EncryptionService,
    private readonly auditService: AuditService,
  ) {}

  buildPhoneAad(userId: string): string {
    return `user:${userId}:phone`;
  }

  encryptPhone(userId: string, phone: string): string {
    return this.encryptionService.encrypt(phone, this.buildPhoneAad(userId));
  }

  async safeDecryptPhone(
    user: Pick<User, 'id' | 'phoneEncrypted'>,
    context?: AuditContext,
  ): Promise<string | null> {
    if (!user.phoneEncrypted) {
      return null;
    }

    try {
      return this.encryptionService.decrypt(user.phoneEncrypted, this.buildPhoneAad(user.id));
    } catch (error) {
      const reason = error instanceof DecryptionError ? error.reason : 'UNKNOWN';
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.DECRYPTION_FAILED,
        severity: SecuritySeverity.HIGH,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Controlled AES-GCM decryption failure for user profile phone (${reason}).`,
        metadata: {
          targetUserId: user.id,
          reason,
        },
      });
      return null;
    }
  }

  async toSafeUserView(user: User, context?: AuditContext): Promise<SafeUserView> {
    const phone = await this.safeDecryptPhone(user, context);
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phone,
      role: user.role,
      status: user.status,
      totpEnabled: Boolean(user.totpEnabled),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private maskPhone(phone: string | null): string | null {
    if (!phone) {
      return null;
    }
    if (phone.length <= 4) {
      return '****';
    }
    return `${'*'.repeat(phone.length - 4)}${phone.slice(-4)}`;
  }

  async updateOwnProfile(
    userId: string,
    dto: UpdateProfileDto,
    context?: AuditContext,
  ): Promise<SafeUserView> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const data: Prisma.UserUpdateInput = {};
    if (dto.fullName !== undefined) {
      data.fullName = dto.fullName;
    }
    if (dto.phone !== undefined) {
      data.phoneEncrypted = dto.phone === null ? null : this.encryptPhone(userId, dto.phone);
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
    });

    return this.toSafeUserView(updated, context);
  }

  async listUsers(query: ListUsersQueryDto, context?: AuditContext) {
    const where: Prisma.UserWhereInput = {};
    if (query.role) {
      where.role = query.role;
    }
    if (query.status) {
      where.status = query.status;
    }
    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { fullName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, users] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
      }),
    ]);

    const items = await Promise.all(
      users.map(async (user) => {
        const decryptedPhone = await this.safeDecryptPhone(user, context);
        return {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phoneMasked: this.maskPhone(decryptedPhone),
          role: user.role,
          status: user.status,
          failedLoginCount: user.failedLoginCount,
          lockedUntil: user.lockedUntil,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        };
      }),
    );

    return {
      data: items,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getUserById(id: string, context?: AuditContext) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            vehicles: true,
            customerSessions: true,
            loginSessions: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const safeUser = await this.toSafeUserView(user, context);
    return {
      ...safeUser,
      counts: {
        vehicles: user._count.vehicles,
        parkingSessions: user._count.customerSessions,
        loginSessions: user._count.loginSessions,
      },
    };
  }

  async updateUserStatus(
    targetUserId: string,
    dto: UpdateUserStatusDto,
    adminUserId: string,
    context?: AuditContext,
  ) {
    if (targetUserId === adminUserId && dto.status === UserStatus.LOCKED) {
      throw new BadRequestException({
        code: 'CANNOT_LOCK_SELF',
        message: 'Administrators cannot lock their own active account.',
      });
    }

    const existing = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!existing) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const now = new Date();
    const updatedUser = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const lockedTarget = await lockUserRow(tx, targetUserId);
        if (!lockedTarget) {
          throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
        }

        const updated = await tx.user.update({
          where: { id: targetUserId },
          data: {
            status: dto.status,
            ...(dto.status === UserStatus.ACTIVE
              ? { failedLoginCount: 0, lockedUntil: null }
              : {}),
          },
        });

        let revokedCount = 0;
        if (dto.status === UserStatus.LOCKED) {
          const revokedSessions = await tx.loginSession.updateMany({
            where: { userId: targetUserId, revokedAt: null },
            data: { revokedAt: now },
          });
          revokedCount = revokedSessions.count;

          await tx.refreshToken.updateMany({
            where: {
              loginSession: { userId: targetUserId },
              revokedAt: null,
            },
            data: { revokedAt: now },
          });

          await tx.mfaChallenge.deleteMany({
            where: { userId: targetUserId },
          });
        }

        await this.auditService.recordEvent(
          {
            userId: adminUserId,
            eventType:
              dto.status === UserStatus.LOCKED
                ? SecurityEventType.ACCOUNT_LOCKED
                : SecurityEventType.ACCOUNT_UNLOCKED,
            severity:
              dto.status === UserStatus.LOCKED ? SecuritySeverity.HIGH : SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Admin changed account status for user ${targetUserId} to ${dto.status}.`,
            metadata: {
              targetUserId,
              newStatus: dto.status,
              reason: dto.reason,
              revokedCount,
            },
          },
          tx,
        );

        return updated;
      }),
    );

    return this.toSafeUserView(updatedUser, context);
  }

  async createStaff(dto: CreateStaffDto, adminUserId: string, context?: AuditContext) {
    const email = normalizeEmail(dto.email);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'An account with this email already exists.',
      });
    }

    const userId = randomUUID();
    const passwordHash = await hashPassword(dto.password);
    const phoneEncrypted = dto.phone ? this.encryptPhone(userId, dto.phone) : null;

    const staff = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          id: userId,
          fullName: dto.fullName,
          email,
          passwordHash,
          phoneEncrypted,
          role: UserRole.STAFF,
          status: UserStatus.ACTIVE,
        },
      });

      await this.auditService.recordEvent(
        {
          userId: adminUserId,
          eventType: SecurityEventType.STAFF_CREATED,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Admin created STAFF account ${created.id}.`,
          metadata: {
            targetUserId: created.id,
            role: UserRole.STAFF,
          },
        },
        tx,
      );

      return created;
    });

    return this.toSafeUserView(staff, context);
  }

  async adminResetUserPassword(
    targetUserId: string,
    dto: AdminResetPasswordDto,
    adminUserId: string,
    context?: AuditContext,
  ): Promise<{ reset: true; targetUserId: string; revokedSessionsCount: number }> {
    if (targetUserId === adminUserId) {
      throw new BadRequestException({
        code: 'CANNOT_ADMIN_RESET_SELF',
        message: 'Vui lòng dùng mục Đổi mật khẩu trong Cài đặt để đổi mật khẩu của chính bạn.',
      });
    }

    const existing = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!existing) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const passwordHash = await hashPassword(dto.newPassword);
    const now = new Date();

    const revokedSessionsCount = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const lockedTarget = await lockUserRow(tx, targetUserId);
        if (!lockedTarget) {
          throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
        }

        await tx.user.update({
          where: { id: targetUserId },
          data: {
            passwordHash,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });

        const revokedSessions = await tx.loginSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: {
            loginSession: { userId: targetUserId },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        await tx.mfaChallenge.deleteMany({
          where: { userId: targetUserId },
        });

        await this.auditService.recordEvent(
          {
            userId: adminUserId,
            eventType: SecurityEventType.ADMIN_PASSWORD_RESET,
            severity: SecuritySeverity.HIGH,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Admin ${adminUserId} reset password for account ${targetUserId} and revoked ${revokedSessions.count} active session(s).`,
            metadata: {
              targetUserId,
              reason: dto.reason || 'Admin desk identity verification',
              revokedCount: revokedSessions.count,
            },
          },
          tx,
        );

        return revokedSessions.count;
      }),
    );

    return {
      reset: true,
      targetUserId,
      revokedSessionsCount,
    };
  }
}
