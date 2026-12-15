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
import { SearchVehiclesQueryDto } from './dto/search-vehicles-query.dto';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';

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
  ) {
    const vehicle = await this.prisma.vehicle.findUnique({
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
    const [total, vehicles] = await this.prisma.runWithRlsContext(
      { userId: actor.userId, role: actor.role },
      (tx) =>
        Promise.all([
          tx.vehicle.count({ where }),
          tx.vehicle.findMany({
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
        ]),
    );

    const items = vehicles.map((v) => ({
      id: v.id,
      userId: v.userId,
      licensePlateRaw: v.licensePlateRaw,
      licensePlateNormalized: v.licensePlateNormalized,
      vehicleType: v.vehicleType,
      brand: v.brand,
      color: v.color,
      archivedAt: v.archivedAt,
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
        user: {
          select: {
            id: true,
            fullName: true,
            status: true,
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
      const vehicle = await this.prisma.runWithRlsContext(
        { userId: actor.userId, role: actor.role },
        (tx) =>
          tx.vehicle.create({
            data: {
              userId: targetUserId,
              licensePlateRaw: dto.licensePlate,
              licensePlateNormalized: normalizedPlate,
              vehicleType: dto.vehicleType,
              brand: dto.brand ?? null,
              color: dto.color ?? null,
            },
          }),
      );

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
    const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context);

    if (vehicle.archivedAt !== null) {
      throw new ConflictException({
        code: 'VEHICLE_ARCHIVED',
        message: 'Archived vehicles cannot be modified.',
      });
    }

    const data: Prisma.VehicleUpdateInput = {};
    if (dto.licensePlate !== undefined) {
      const normalizedPlate = this.normalizeAndValidatePlate(dto.licensePlate);
      if (
        normalizedPlate !== vehicle.licensePlateNormalized &&
        vehicle.parkingSessions.length > 0
      ) {
        throw new ConflictException({
          code: 'VEHICLE_HAS_ACTIVE_PARKING_SESSION',
          message: 'Cannot change license plate while the vehicle is currently parked.',
        });
      }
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

    try {
      return await this.prisma.vehicle.update({
        where: { id: vehicleId },
        data,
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
    const vehicle = await this.assertOwnershipOrAdmin(vehicleId, actor, context);

    if (vehicle.archivedAt !== null) {
      return { id: vehicle.id, archivedAt: vehicle.archivedAt };
    }

    if (vehicle.parkingSessions.length > 0) {
      throw new ConflictException({
        code: 'VEHICLE_HAS_ACTIVE_PARKING_SESSION',
        message: 'Cannot archive a vehicle while it has an active parking session.',
      });
    }

    const updated = await this.prisma.vehicle.update({
      where: { id: vehicleId },
      data: { archivedAt: new Date() },
      select: {
        id: true,
        licensePlateRaw: true,
        licensePlateNormalized: true,
        archivedAt: true,
      },
    });

    return updated;
  }
}
