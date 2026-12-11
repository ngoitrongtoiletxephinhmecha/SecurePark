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
} from '@prisma/client';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { normalizeLicensePlate } from '../common/utils/normalization.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';
import { CreateVehicleDto } from './dto/create-vehicle.dto';
import { ListVehiclesQueryDto } from './dto/list-vehicles-query.dto';
import { ReviewVehicleDto } from './dto/review-vehicle.dto';
import { SearchVehiclesQueryDto } from './dto/search-vehicles-query.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { lockVehicle } from './lock-vehicle';

@Injectable()
export class VehiclesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private normalizeAndValidatePlate(rawPlate: string): string {
    const normalized = normalizeLicensePlate(rawPlate);
    if (!/^[A-Z0-9]{4,20}$/.test(normalized)) {
      throw new BadRequestException({
        code: 'INVALID_LICENSE_PLATE',
        message: 'Normalized license plate must be 4 to 20 alphanumeric characters.',
      });
    }
    return normalized;
  }

  private async assertOwnershipOrAdmin(
    vehicleId: string,
    actor: AuthenticatedUser,
    context?: AuditContext,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const vehicle = await db.vehicle.findUnique({
      where: { id: vehicleId },
      include: {
        parkingSessions: {
          where: { status: ParkingStatus.PARKING },
          select: { id: true, checkInAt: true, status: true },
          take: 1,
        },
      },
    });

    if (!vehicle) {
      throw new NotFoundException({
        code: 'VEHICLE_NOT_FOUND',
        message: 'Vehicle not found.',
      });
    }

    if (actor.role !== UserRole.ADMIN && vehicle.userId !== actor.userId) {
      await this.auditService.recordEvent({
        userId: actor.userId,
        eventType: SecurityEventType.VEHICLE_ACCESS_DENIED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `User ${actor.userId} attempted unauthorized access to vehicle ${vehicleId}.`,
        metadata: {
          vehicleId,
          targetUserId: vehicle.userId,
        },
      });
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to access this vehicle.',
      });
    }

    return vehicle;
  }

  async listVehicles(actor: AuthenticatedUser, query: ListVehiclesQueryDto) {
    const where: Prisma.VehicleWhereInput = {};

    if (actor.role === UserRole.CUSTOMER) {
      where.userId = actor.userId;
    } else if (query.userId) {
      where.userId = query.userId;
    }

    if (!query.includeArchived) {
      where.archivedAt = null;
    }
    if (query.reviewStatus) {
      where.reviewStatus = query.reviewStatus;
    }

    if (query.search && query.search.trim().length > 0) {
      const normalizedSearch = normalizeLicensePlate(query.search);
      if (normalizedSearch.length > 0) {
        where.licensePlateNormalized = {
          contains: normalizedSearch,
          mode: 'insensitive',
        };
      }
    }

    const skip = (query.page - 1) * query.limit;
    const [total, vehicles] = await Promise.all([
      this.prisma.vehicle.count({ where }),
      this.prisma.vehicle.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
          parkingSessions: {
            where: { status: ParkingStatus.PARKING },
            select: { id: true, checkInAt: true, status: true },
            take: 1,
          },
        },
      }),
    ]);

    const items = vehicles.map((v) => ({
      id: v.id,
      userId: v.userId,
      licensePlateRaw: v.licensePlateRaw,
      licensePlateNormalized: v.licensePlateNormalized,
      vehicleType: v.vehicleType,
      brand: v.brand,
      color: v.color,
      archivedAt: v.archivedAt,
      reviewStatus: v.reviewStatus,
      reviewNote: v.reviewNote,
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
      activeSession: v.parkingSessions[0] ?? null,
      owner: actor.role === UserRole.ADMIN ? v.user : undefined,
    }));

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

  async searchByPlateForOperations(query: SearchVehiclesQueryDto) {
    const normalized = normalizeLicensePlate(query.plate);
    if (normalized.length < 2) {
      throw new BadRequestException({
        code: 'INVALID_SEARCH_TERM',
        message: 'Search plate must contain at least 2 alphanumeric characters.',
      });
    }

    const vehicles = await this.prisma.vehicle.findMany({
      where: {
        archivedAt: null,
        licensePlateNormalized: {
          contains: normalized,
          mode: 'insensitive',
        },
      },
      orderBy: { licensePlateNormalized: 'asc' },
      take: 25,
      select: {
        id: true,
        licensePlateRaw: true,
        licensePlateNormalized: true,
        vehicleType: true,
        brand: true,
        color: true,
        reviewStatus: true,
        user: {
          select: {
            id: true,
            fullName: true,
            status: true,
            residentStatus: true,
          },
        },
        parkingSessions: {
          where: { status: ParkingStatus.PARKING },
          select: { id: true, checkInAt: true },
          take: 1,
        },
      },
    });

    return vehicles.map((v) => ({
      id: v.id,
      licensePlateRaw: v.licensePlateRaw,
      licensePlateNormalized: v.licensePlateNormalized,
      vehicleType: v.vehicleType,
      brand: v.brand,
      color: v.color,
      ownerName: v.user.fullName,
      ownerActive: v.user.status === 'ACTIVE',
      eligibleForParking:
        v.user.status === 'ACTIVE' &&
        (!v.user.residentStatus || v.user.residentStatus === ReviewStatus.APPROVED) &&
        v.reviewStatus === ReviewStatus.APPROVED,
      reviewStatus: v.reviewStatus,
      isCurrentlyParked: v.parkingSessions.length > 0,
      activeSessionId: v.parkingSessions[0]?.id ?? null,
    }));
  }

  async createVehicle(actor: AuthenticatedUser, dto: CreateVehicleDto) {
    if (dto.ownerUserId && actor.role !== UserRole.ADMIN) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only administrators may register vehicles for another user.',
      });
    }

    const targetUserId =
      actor.role === UserRole.ADMIN && dto.ownerUserId ? dto.ownerUserId : actor.userId;

    if (targetUserId !== actor.userId) {
      const targetUser = await this.prisma.user.findUnique({ where: { id: targetUserId } });
      if (!targetUser) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Owner user not found.' });
      }
    }

    const normalizedPlate = this.normalizeAndValidatePlate(dto.licensePlate);

    try {
      const vehicle = await this.prisma.vehicle.create({
        data: {
          userId: targetUserId,
          licensePlateRaw: dto.licensePlate,
          licensePlateNormalized: normalizedPlate,
          vehicleType: dto.vehicleType,
          brand: dto.brand ?? null,
          color: dto.color ?? null,
        },
      });

      return vehicle;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'VEHICLE_PLATE_ALREADY_EXISTS',
          message: 'An active vehicle with this license plate already exists.',
        });
      }
      throw error;
    }
  }

  async getVehicleById(vehicleId: string, actor: AuthenticatedUser, context?: AuditContext) {
    const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context);
    return {
      id: vehicle.id,
      userId: vehicle.userId,
      licensePlateRaw: vehicle.licensePlateRaw,
      licensePlateNormalized: vehicle.licensePlateNormalized,
      vehicleType: vehicle.vehicleType,
      brand: vehicle.brand,
      color: vehicle.color,
      archivedAt: vehicle.archivedAt,
      reviewStatus: vehicle.reviewStatus,
      reviewNote: vehicle.reviewNote,
      createdAt: vehicle.createdAt,
      updatedAt: vehicle.updatedAt,
      activeSession: vehicle.parkingSessions[0] ?? null,
    };
  }

  async updateVehicle(
    vehicleId: string,
    actor: AuthenticatedUser,
    dto: UpdateVehicleDto,
    context?: AuditContext,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockVehicle(tx, vehicleId);
        const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context, tx);

        if (vehicle.archivedAt !== null) {
          throw new ConflictException({
            code: 'VEHICLE_ARCHIVED',
            message: 'Archived vehicles cannot be modified.',
          });
        }

        const data: Prisma.VehicleUpdateInput = {};
        if (dto.licensePlate !== undefined) {
          const normalizedPlate = this.normalizeAndValidatePlate(dto.licensePlate);
          data.licensePlateRaw = dto.licensePlate;
          data.licensePlateNormalized = normalizedPlate;
        }

        if (dto.vehicleType !== undefined) {
          data.vehicleType = dto.vehicleType;
        }
        if (dto.brand !== undefined) {
          data.brand = dto.brand;
        }
        if (dto.color !== undefined) {
          data.color = dto.color;
        }

        const changedIdentity =
          (data.licensePlateNormalized !== undefined &&
            data.licensePlateNormalized !== vehicle.licensePlateNormalized) ||
          (dto.vehicleType !== undefined && dto.vehicleType !== vehicle.vehicleType) ||
          (dto.brand !== undefined && dto.brand !== vehicle.brand) ||
          (dto.color !== undefined && dto.color !== vehicle.color);
        if (changedIdentity && vehicle.parkingSessions.length > 0) {
          throw new ConflictException({
            code: 'VEHICLE_HAS_ACTIVE_PARKING_SESSION',
            message: 'Cannot change vehicle details while the vehicle is currently parked.',
          });
        }
        if (changedIdentity || vehicle.reviewStatus === ReviewStatus.REJECTED) {
          data.reviewStatus = ReviewStatus.PENDING;
          data.reviewNote = null;
        }
        return tx.vehicle.update({
          where: { id: vehicleId },
          data,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'VEHICLE_PLATE_ALREADY_EXISTS',
          message: 'An active vehicle with this license plate already exists.',
        });
      }
      throw error;
    }
  }

  async archiveVehicle(vehicleId: string, actor: AuthenticatedUser, context?: AuditContext) {
    return this.prisma.$transaction(async (tx) => {
      await lockVehicle(tx, vehicleId);
      const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context, tx);

      if (vehicle.archivedAt !== null) {
        return { id: vehicle.id, archivedAt: vehicle.archivedAt };
      }

      if (vehicle.parkingSessions.length > 0) {
        throw new ConflictException({
          code: 'VEHICLE_HAS_ACTIVE_PARKING_SESSION',
          message: 'Cannot archive a vehicle while it has an active parking session.',
        });
      }

      return tx.vehicle.update({
        where: { id: vehicleId },
        data: { archivedAt: new Date() },
        select: {
          id: true,
          licensePlateRaw: true,
          licensePlateNormalized: true,
          archivedAt: true,
        },
      });
    });
  }

  async reviewVehicle(
    vehicleId: string,
    actor: AuthenticatedUser,
    dto: ReviewVehicleDto,
    context?: AuditContext,
  ) {
    if (dto.decision === ReviewStatus.APPROVED && !dto.ownershipChecked) {
      throw new BadRequestException('Cần đối chiếu giấy đăng ký xe hoặc giấy ủy quyền.');
    }
    if (dto.decision === ReviewStatus.REJECTED && !dto.note) {
      throw new BadRequestException('Nhập lý do từ chối để cư dân có thể cập nhật thông tin xe.');
    }
    return this.prisma.$transaction(async (tx) => {
      await lockVehicle(tx, vehicleId);
      const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context, tx);
      if (
        vehicle.updatedAt.getTime() !== Date.parse(dto.expectedUpdatedAt) ||
        vehicle.archivedAt ||
        vehicle.reviewStatus !== ReviewStatus.PENDING
      ) {
        throw new ConflictException(
          'Xe đã thay đổi hoặc không còn chờ xác nhận. Tải lại danh sách.',
        );
      }
      const updated = await tx.vehicle.update({
        where: { id: vehicle.id },
        data: { reviewStatus: dto.decision, reviewNote: dto.note || null },
      });
      await this.auditService.recordEvent(
        {
          ...context,
          userId: actor.userId,
          eventType: SecurityEventType.VEHICLE_REVIEWED,
          severity: SecuritySeverity.INFO,
          description: 'An administrator reviewed a vehicle record.',
          metadata: {
            targetUserId: vehicle.userId,
            vehicleId: vehicle.id,
            newStatus: dto.decision,
          },
        },
        tx,
      );
      return updated;
    });
  }
}
