import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ParkingStatus, SecurityEventType, SecuritySeverity } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';
import { VerifyExitQrDto } from './dto/verify-exit-qr.dto';

interface LockedSessionForQr {
  id: string;
  customer_id: string;
  status: ParkingStatus;
  license_plate_at_check_in: string;
}

@Injectable()
export class QrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  private generateOpaqueQrToken(): string {
    // 24 bytes = 192 bits >= 128 bits CSPRNG entropy
    return randomBytes(24).toString('base64url');
  }

  async issueQr(sessionId: string, customer: AuthenticatedUser, context?: AuditContext) {
    const ttlSeconds = Number(this.configService.get<number>('QR_TTL_SECONDS', 60));
    const rawToken = this.generateOpaqueQrToken();
    const tokenHash = this.hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

    const txResult = await this.prisma.$transaction(async (tx) => {
      // Lock parking_sessions row FIRST (same lock order as checkOut to prevent deadlocks).
      const rows = await tx.$queryRaw<LockedSessionForQr[]>`
        SELECT id, customer_id, status, license_plate_at_check_in
        FROM parking_sessions
        WHERE id = ${sessionId}::uuid
        FOR UPDATE
      `;

      const session = rows[0];
      if (!session) {
        return { ok: false as const, reason: 'NOT_FOUND' as const };
      }

      if (session.customer_id !== customer.userId) {
        return {
          ok: false as const,
          reason: 'FORBIDDEN' as const,
          ownerId: session.customer_id,
        };
      }

      if (session.status !== ParkingStatus.PARKING) {
        return { ok: false as const, reason: 'NOT_ACTIVE' as const };
      }

      await tx.qrToken.updateMany({
        where: {
          sessionId: session.id,
          revokedAt: null,
          usedAt: null,
        },
        data: { revokedAt: now },
      });

      await tx.qrToken.create({
        data: {
          sessionId: session.id,
          tokenHash,
          expiresAt,
        },
      });

      await this.auditService.recordEvent(
        {
          userId: customer.userId,
          eventType: SecurityEventType.QR_ISSUED,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Customer ${customer.userId} issued exit QR token for session ${session.id}.`,
          metadata: {
            sessionId: session.id,
            licensePlate: session.license_plate_at_check_in,
          },
        },
        tx,
      );

      return {
        ok: true as const,
        sessionId: session.id,
        licensePlateAtCheckIn: session.license_plate_at_check_in,
      };
    });

    if (!txResult.ok) {
      if (txResult.reason === 'NOT_FOUND') {
        throw new NotFoundException({
          code: 'SESSION_NOT_FOUND',
          message: 'Parking session not found.',
        });
      }

      if (txResult.reason === 'FORBIDDEN') {
        await this.auditService.recordEvent({
          userId: customer.userId,
          eventType: SecurityEventType.ACCESS_DENIED,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `User ${customer.userId} attempted to issue QR for session ${sessionId} owned by ${txResult.ownerId}.`,
          metadata: {
            sessionId,
            targetUserId: txResult.ownerId,
          },
        });
        throw new ForbiddenException({
          code: 'FORBIDDEN',
          message: 'You do not have permission to issue a QR ticket for this session.',
        });
      }

      throw new ConflictException({
        code: 'SESSION_NOT_ACTIVE',
        message: 'Cannot issue a QR token for a completed or cancelled parking session.',
      });
    }

    return {
      sessionId: txResult.sessionId,
      qrToken: rawToken,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds,
      licensePlateAtCheckIn: txResult.licensePlateAtCheckIn,
    };
  }

  async verifyExit(dto: VerifyExitQrDto, staff: AuthenticatedUser, context?: AuditContext) {
    const tokenHash = this.hashToken(dto.qrToken);
    const token = await this.prisma.qrToken.findUnique({
      where: { tokenHash },
      include: {
        session: {
          select: {
            id: true,
            status: true,
            licensePlateAtCheckIn: true,
            checkInAt: true,
            vehicle: {
              select: {
                vehicleType: true,
                brand: true,
                color: true,
              },
            },
          },
        },
      },
    });

    if (!token) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_INVALID,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Staff ${staff.userId} scanned an invalid QR token.`,
        metadata: { reason: 'token_not_found' },
      });
      throw new BadRequestException({
        code: 'QR_INVALID',
        message: 'QR token is invalid.',
      });
    }

    if (token.usedAt !== null) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_REPLAY,
        severity: SecuritySeverity.HIGH,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Used QR token scanned again during exit verification for session ${token.sessionId}.`,
        metadata: { sessionId: token.sessionId, reason: 'qr_already_used' },
      });
      throw new ConflictException({
        code: 'QR_ALREADY_USED',
        message: 'This QR token has already been used.',
      });
    }

    if (token.revokedAt !== null) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_REVOKED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Revoked QR token scanned during exit verification for session ${token.sessionId}.`,
        metadata: { sessionId: token.sessionId, reason: 'qr_revoked' },
      });
      throw new ConflictException({
        code: 'QR_REVOKED',
        message: 'This QR token has been revoked. Please ask the customer to refresh.',
      });
    }

    if (token.session.status !== ParkingStatus.PARKING) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_VERIFY_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `QR verification failed because session ${token.sessionId} is ${token.session.status}.`,
        metadata: { sessionId: token.sessionId, reason: 'session_not_active' },
      });
      throw new ConflictException({
        code: 'SESSION_NOT_ACTIVE',
        message: 'This parking session is no longer active.',
      });
    }

    const now = new Date();
    if (token.expiresAt <= now) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_EXPIRED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Expired QR token scanned during exit verification for session ${token.sessionId}.`,
        metadata: { sessionId: token.sessionId, reason: 'qr_expired' },
      });
      throw new BadRequestException({
        code: 'QR_EXPIRED',
        message: 'This QR token has expired. Please ask the customer to refresh.',
      });
    }

    return {
      valid: true,
      sessionId: token.session.id,
      licensePlateAtCheckIn: token.session.licensePlateAtCheckIn,
      checkInAt: token.session.checkInAt,
      qrExpiresAt: token.expiresAt,
      vehicle: token.session.vehicle,
    };
  }
}
