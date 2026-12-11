import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ParkingStatus,
  Prisma,
  ReviewStatus,
  SecurityEventType,
  SecuritySeverity,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { normalizeLicensePlate } from '../common/utils/normalization.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';
import { lockVehicle } from '../vehicles/lock-vehicle';
import { CheckInDto } from './dto/check-in.dto';
import { CheckOutDto } from './dto/check-out.dto';
import { ListParkingQueryDto } from './dto/list-parking-query.dto';

interface LockedSessionRow {
  id: string;
  customer_id: string;
  status: ParkingStatus;
  license_plate_at_check_in: string;
}

interface LockedQrTokenRow {
  id: string;
  used_at: Date | null;
  revoked_at: Date | null;
  expires_at: Date;
}

type CheckOutTxOutcome =
  | { ok: true; sessionId: string }
  | {
      ok: false;
      code:
        | 'QR_INVALID'
        | 'QR_ALREADY_USED'
        | 'QR_REVOKED'
        | 'SESSION_NOT_ACTIVE'
        | 'QR_EXPIRED'
        | 'PLATE_MISMATCH';
      sessionId: string;
      customerId: string;
      expectedPlate?: string;
    };

@Injectable()
export class ParkingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private hashQrToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  private async runWithSerializationRetry<T>(
    operation: () => Promise<T>,
    maxAttempts = 3,
  ): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;
        const isTransient =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          (error.code === 'P2034' ||
            error.message.includes('40001') ||
            error.message.includes('40P01'));
        if (!isTransient || attempt === maxAttempts) {
          throw error;
        }
      }
    }
    throw lastError;
  }

  /**
   * Executes the conditional update transitioning a PARKING session to COMPLETED.
   * Extracted for clean unit/rollback testing within the same transaction.
   */
  async markSessionCompletedInTx(
    tx: Prisma.TransactionClient,
    sessionId: string,
    staffOutId: string,
    checkOutAt: Date,
  ): Promise<number> {
    const result = await tx.parkingSession.updateMany({
      where: {
        id: sessionId,
        status: ParkingStatus.PARKING,
      },
      data: {
        status: ParkingStatus.COMPLETED,
        staffOutId,
        checkOutAt,
      },
    });
    return result.count;
  }

  async checkIn(dto: CheckInDto, staff: AuthenticatedUser, context?: AuditContext) {
    try {
      const session = await this.prisma.$transaction(async (tx) => {
        await lockVehicle(tx, dto.vehicleId);
        const vehicle = await tx.vehicle.findUnique({ where: { id: dto.vehicleId } });
        if (!vehicle) {
          throw new NotFoundException({ code: 'VEHICLE_NOT_FOUND', message: 'Không tìm thấy xe.' });
        }
        if (vehicle.archivedAt) {
          throw new ConflictException({ code: 'VEHICLE_ARCHIVED', message: 'Xe đã lưu trữ.' });
        }
        const [owner] = await tx.$queryRaw<
          { status: UserStatus; resident_status: ReviewStatus | null }[]
        >`
          SELECT status, resident_status FROM users WHERE id = ${vehicle.userId}::uuid FOR SHARE
        `;
        if (owner.status !== UserStatus.ACTIVE) {
          throw new ConflictException({
            code: 'OWNER_ACCOUNT_LOCKED',
            message: 'Tài khoản chủ xe đang bị khóa.',
          });
        }
        if (owner.resident_status && owner.resident_status !== ReviewStatus.APPROVED) {
          throw new ConflictException({
            code: 'RESIDENT_APPROVAL_REQUIRED',
            message: 'Hồ sơ cư dân của chủ xe chưa được duyệt.',
          });
        }
        if (vehicle.reviewStatus !== ReviewStatus.APPROVED) {
          throw new ConflictException({
            code: 'VEHICLE_APPROVAL_REQUIRED',
            message: 'Xe chưa được xác nhận.',
          });
        }
        const created = await tx.parkingSession.create({
          data: {
            vehicleId: vehicle.id,
            customerId: vehicle.userId,
            staffInId: staff.userId,
            licensePlateAtCheckIn: vehicle.licensePlateNormalized,
            checkInAt: new Date(),
            status: ParkingStatus.PARKING,
          },
          include: {
            vehicle: {
              select: {
                id: true,
                licensePlateRaw: true,
                licensePlateNormalized: true,
                vehicleType: true,
                brand: true,
                color: true,
              },
            },
            customer: {
              select: {
                id: true,
                fullName: true,
              },
            },
          },
        });

        await this.auditService.recordEvent(
          {
            userId: staff.userId,
            eventType: SecurityEventType.CHECK_IN_SUCCESS,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Staff ${staff.userId} checked in vehicle ${vehicle.licensePlateNormalized}.`,
            metadata: {
              sessionId: created.id,
              vehicleId: vehicle.id,
              licensePlate: vehicle.licensePlateNormalized,
            },
          },
          tx,
        );

        return created;
      });

      return session;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'VEHICLE_ALREADY_PARKING',
          message: 'This vehicle already has an active PARKING session.',
        });
      }
      throw error;
    }
  }

  async checkOut(dto: CheckOutDto, staff: AuthenticatedUser, context?: AuditContext) {
    const observedNormalizedPlate = normalizeLicensePlate(dto.observedLicensePlate);
    if (!/^[A-Z0-9]{4,20}$/.test(observedNormalizedPlate)) {
      throw new BadRequestException({
        code: 'INVALID_LICENSE_PLATE',
        message: 'Observed license plate format is invalid.',
      });
    }

    const tokenHash = this.hashQrToken(dto.qrToken);
    const initialToken = await this.prisma.qrToken.findUnique({
      where: { tokenHash },
      select: { id: true, sessionId: true },
    });

    if (!initialToken) {
      await this.auditService.recordEvent({
        userId: staff.userId,
        eventType: SecurityEventType.QR_INVALID,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Staff ${staff.userId} submitted an unrecognized QR token during check-out.`,
        metadata: { reason: 'token_not_found' },
      });
      throw new BadRequestException({
        code: 'QR_INVALID',
        message: 'QR token is invalid.',
      });
    }

    const outcome = await this.runWithSerializationRetry<CheckOutTxOutcome>(() =>
      this.prisma.$transaction(async (tx) => {
        // Consistent lock order: lock parking_sessions row FIRST, then qr_tokens row.
        const sessionRows = await tx.$queryRaw<LockedSessionRow[]>`
          SELECT id, customer_id, status, license_plate_at_check_in
          FROM parking_sessions
          WHERE id = ${initialToken.sessionId}::uuid
          FOR UPDATE
        `;
        const lockedSession = sessionRows[0];
        if (!lockedSession) {
          return {
            ok: false,
            code: 'QR_INVALID',
            sessionId: initialToken.sessionId,
            customerId: '',
          };
        }

        const tokenRows = await tx.$queryRaw<LockedQrTokenRow[]>`
          SELECT id, used_at, revoked_at, expires_at
          FROM qr_tokens
          WHERE id = ${initialToken.id}::uuid
          FOR UPDATE
        `;
        const lockedToken = tokenRows[0];
        if (!lockedToken) {
          return {
            ok: false,
            code: 'QR_INVALID',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        if (lockedToken.used_at !== null) {
          return {
            ok: false,
            code: 'QR_ALREADY_USED',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        if (lockedToken.revoked_at !== null) {
          return {
            ok: false,
            code: 'QR_REVOKED',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        if (lockedSession.status !== ParkingStatus.PARKING) {
          return {
            ok: false,
            code: 'SESSION_NOT_ACTIVE',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        const now = new Date();
        if (lockedToken.expires_at <= now) {
          return {
            ok: false,
            code: 'QR_EXPIRED',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        if (observedNormalizedPlate !== lockedSession.license_plate_at_check_in) {
          return {
            ok: false,
            code: 'PLATE_MISMATCH',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
            expectedPlate: lockedSession.license_plate_at_check_in,
          };
        }

        const usedUpdated = await tx.qrToken.updateMany({
          where: {
            id: lockedToken.id,
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { usedAt: now },
        });

        if (usedUpdated.count !== 1) {
          return {
            ok: false,
            code: 'QR_ALREADY_USED',
            sessionId: lockedSession.id,
            customerId: lockedSession.customer_id,
          };
        }

        await tx.qrToken.updateMany({
          where: {
            sessionId: lockedSession.id,
            id: { not: lockedToken.id },
            usedAt: null,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        const sessionUpdatedCount = await this.markSessionCompletedInTx(
          tx,
          lockedSession.id,
          staff.userId,
          now,
        );
        if (sessionUpdatedCount !== 1) {
          throw new Error('Failed to transition parking session to COMPLETED.');
        }

        await this.auditService.recordEvent(
          {
            userId: staff.userId,
            eventType: SecurityEventType.CHECK_OUT_SUCCESS,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Staff ${staff.userId} checked out session ${lockedSession.id} (${lockedSession.license_plate_at_check_in}).`,
            metadata: {
              sessionId: lockedSession.id,
              licensePlate: lockedSession.license_plate_at_check_in,
            },
          },
          tx,
        );

        return { ok: true, sessionId: lockedSession.id };
      }),
    );

    if (!outcome.ok) {
      await this.recordFailedCheckOutAudit(outcome, staff.userId, observedNormalizedPlate, context);
      this.throwForFailedCheckOutOutcome(outcome);
    }

    return this.prisma.parkingSession.findUniqueOrThrow({
      where: { id: outcome.sessionId },
      select: {
        id: true,
        vehicleId: true,
        licensePlateAtCheckIn: true,
        checkInAt: true,
        checkOutAt: true,
        status: true,
        vehicle: {
          select: {
            vehicleType: true,
            brand: true,
            color: true,
          },
        },
        customer: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });
  }

  private async recordFailedCheckOutAudit(
    outcome: Extract<CheckOutTxOutcome, { ok: false }>,
    staffUserId: string,
    observedPlate: string,
    context?: AuditContext,
  ): Promise<void> {
    switch (outcome.code) {
      case 'QR_ALREADY_USED':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.QR_REPLAY,
          severity: SecuritySeverity.HIGH,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `QR token replay detected during check-out for session ${outcome.sessionId}.`,
          metadata: {
            sessionId: outcome.sessionId,
            reason: 'qr_already_used',
          },
        });
        return;
      case 'QR_REVOKED':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.QR_REVOKED,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Revoked QR token presented during check-out for session ${outcome.sessionId}.`,
          metadata: { sessionId: outcome.sessionId, reason: 'qr_revoked' },
        });
        return;
      case 'SESSION_NOT_ACTIVE':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.QR_VERIFY_FAILED,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Check-out attempted on non-active session ${outcome.sessionId}.`,
          metadata: { sessionId: outcome.sessionId, reason: 'session_not_active' },
        });
        return;
      case 'QR_EXPIRED':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.QR_EXPIRED,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Expired QR token presented during check-out for session ${outcome.sessionId}.`,
          metadata: { sessionId: outcome.sessionId, reason: 'qr_expired' },
        });
        return;
      case 'PLATE_MISMATCH':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.CHECK_OUT_PLATE_MISMATCH,
          severity: SecuritySeverity.HIGH,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `License plate mismatch during check-out for session ${outcome.sessionId}.`,
          metadata: {
            sessionId: outcome.sessionId,
            licensePlate: observedPlate,
            reason: 'plate_mismatch',
          },
        });
        return;
      case 'QR_INVALID':
        await this.auditService.recordEvent({
          userId: staffUserId,
          eventType: SecurityEventType.QR_INVALID,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Invalid QR token presented during check-out.`,
          metadata: { reason: 'qr_invalid' },
        });
    }
  }

  private throwForFailedCheckOutOutcome(outcome: Extract<CheckOutTxOutcome, { ok: false }>): never {
    switch (outcome.code) {
      case 'QR_ALREADY_USED':
        throw new ConflictException({
          code: 'QR_ALREADY_USED',
          message: 'This QR token has already been used.',
        });
      case 'QR_REVOKED':
        throw new ConflictException({
          code: 'QR_REVOKED',
          message: 'This QR token has been revoked. Please ask the customer to refresh.',
        });
      case 'SESSION_NOT_ACTIVE':
        throw new ConflictException({
          code: 'SESSION_NOT_ACTIVE',
          message: 'This parking session is no longer active.',
        });
      case 'QR_EXPIRED':
        throw new BadRequestException({
          code: 'QR_EXPIRED',
          message: 'This QR token has expired. Please ask the customer to refresh.',
        });
      case 'PLATE_MISMATCH':
        throw new ConflictException({
          code: 'PLATE_MISMATCH',
          message: 'Observed license plate does not match the check-in record.',
        });
      case 'QR_INVALID':
        throw new BadRequestException({
          code: 'QR_INVALID',
          message: 'QR token is invalid.',
        });
    }
  }

  async listActiveSessions(actor: AuthenticatedUser, query: ListParkingQueryDto) {
    const where: Prisma.ParkingSessionWhereInput = {
      status: ParkingStatus.PARKING,
    };

    if (actor.role === UserRole.CUSTOMER) {
      where.customerId = actor.userId;
    } else if (actor.role === UserRole.ADMIN && query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.search && query.search.trim().length > 0) {
      const normalizedSearch = normalizeLicensePlate(query.search);
      if (normalizedSearch.length > 0) {
        where.licensePlateAtCheckIn = {
          contains: normalizedSearch,
          mode: 'insensitive',
        };
      }
    }

    const skip = (query.page - 1) * query.limit;
    const [total, sessions] = await Promise.all([
      this.prisma.parkingSession.count({ where }),
      this.prisma.parkingSession.findMany({
        where,
        orderBy: { checkInAt: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          vehicleId: true,
          customerId: true,
          staffInId: true,
          licensePlateAtCheckIn: true,
          checkInAt: true,
          status: true,
          vehicle: {
            select: {
              licensePlateRaw: true,
              vehicleType: true,
              brand: true,
              color: true,
            },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
            },
          },
        },
      }),
    ]);

    return {
      data: sessions,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async listHistory(actor: AuthenticatedUser, query: ListParkingQueryDto) {
    const where: Prisma.ParkingSessionWhereInput = {};

    if (actor.role === UserRole.CUSTOMER) {
      where.customerId = actor.userId;
    } else if (actor.role === UserRole.STAFF) {
      where.OR = [{ staffInId: actor.userId }, { staffOutId: actor.userId }];
    } else if (actor.role === UserRole.ADMIN && query.customerId) {
      where.customerId = query.customerId;
    }

    if (query.status) {
      where.status = query.status;
    }

    if (query.search && query.search.trim().length > 0) {
      const normalizedSearch = normalizeLicensePlate(query.search);
      if (normalizedSearch.length > 0) {
        where.licensePlateAtCheckIn = {
          contains: normalizedSearch,
          mode: 'insensitive',
        };
      }
    }

    const skip = (query.page - 1) * query.limit;
    const [total, sessions] = await Promise.all([
      this.prisma.parkingSession.count({ where }),
      this.prisma.parkingSession.findMany({
        where,
        orderBy: { checkInAt: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          vehicleId: true,
          customerId: true,
          staffInId: true,
          staffOutId: true,
          licensePlateAtCheckIn: true,
          checkInAt: true,
          checkOutAt: true,
          status: true,
          vehicle: {
            select: {
              licensePlateRaw: true,
              vehicleType: true,
              brand: true,
              color: true,
            },
          },
          customer: {
            select: {
              id: true,
              fullName: true,
            },
          },
        },
      }),
    ]);

    return {
      data: sessions,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async getSessionById(sessionId: string, actor: AuthenticatedUser, context?: AuditContext) {
    const session = await this.prisma.parkingSession.findUnique({
      where: { id: sessionId },
      select: {
        id: true,
        vehicleId: true,
        customerId: true,
        staffInId: true,
        staffOutId: true,
        licensePlateAtCheckIn: true,
        checkInAt: true,
        checkOutAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vehicle: {
          select: {
            licensePlateRaw: true,
            vehicleType: true,
            brand: true,
            color: true,
          },
        },
        customer: {
          select: {
            id: true,
            fullName: true,
          },
        },
      },
    });

    if (!session) {
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: 'Parking session not found.',
      });
    }

    const customerAllowed = actor.role === UserRole.CUSTOMER && session.customerId === actor.userId;
    const staffAllowed =
      actor.role === UserRole.STAFF &&
      (session.status === ParkingStatus.PARKING ||
        session.staffInId === actor.userId ||
        session.staffOutId === actor.userId);
    const adminAllowed = actor.role === UserRole.ADMIN;

    if (!customerAllowed && !staffAllowed && !adminAllowed) {
      await this.auditService.recordEvent({
        userId: actor.userId,
        eventType: SecurityEventType.ACCESS_DENIED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `User ${actor.userId} denied access to parking session ${sessionId}.`,
        metadata: {
          sessionId,
          targetUserId: session.customerId,
        },
      });
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to view this parking session.',
      });
    }

    return session;
  }
}
