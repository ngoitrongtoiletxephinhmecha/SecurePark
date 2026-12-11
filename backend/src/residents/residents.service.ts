import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  ReviewStatus,
  SecurityEventType,
  SecuritySeverity,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../common/types/auth-user.type';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { CreateRoomDto, ReviewResidentDto, RoomCodeDto, UpdateRoomDto } from './resident.dto';

@Injectable()
export class ResidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listRooms() {
    return this.prisma.room.findMany({
      orderBy: { code: 'asc' },
      include: { _count: { select: { residents: true } } },
    });
  }

  async createRoom(dto: CreateRoomDto, actor: AuthenticatedUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const room = await tx.room.create({ data: { code: dto.roomCode, name: dto.name } });
        await this.auditRoom(tx, actor, room.id, 'created');
        return room;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('Mã phòng đã tồn tại.');
      }
      throw error;
    }
  }

  async updateRoom(id: string, dto: UpdateRoomDto, actor: AuthenticatedUser) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockRoom(tx, id);
      if (!dto.active && (await tx.user.count({ where: { roomId: id } }))) {
        throw new ConflictException(
          'Cần chuyển cư dân sang phòng khác trước khi ngừng sử dụng phòng.',
        );
      }
      const room = await tx.room.update({ where: { id }, data: dto });
      await this.auditRoom(tx, actor, id, dto.active ? 'updated' : 'deactivated');
      return room;
    });
  }

  async submitRoom(actor: AuthenticatedUser, dto: RoomCodeDto) {
    const result = await this.prisma.user.updateMany({
      where: {
        id: actor.userId,
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: { not: null },
        residentStatus: { in: [ReviewStatus.PENDING, ReviewStatus.REJECTED] },
      },
      data: {
        requestedRoomCode: dto.roomCode,
        residentStatus: ReviewStatus.PENDING,
        residentReviewNote: null,
      },
    });
    if (result.count !== 1) {
      throw new ConflictException('Cần xác minh email và có hồ sơ chưa được duyệt để nộp lại.');
    }
    return { submitted: true };
  }

  async review(id: string, dto: ReviewResidentDto, actor: AuthenticatedUser) {
    if (dto.decision === ReviewStatus.APPROVED && (!dto.roomId || !dto.residencyChecked)) {
      throw new BadRequestException('Chọn phòng và xác nhận đã đối chiếu hồ sơ cư trú.');
    }
    if (dto.decision === ReviewStatus.REJECTED && !dto.note) {
      throw new BadRequestException('Nhập lý do từ chối để cư dân có thể cập nhật hồ sơ.');
    }

    return this.prisma.$transaction(async (tx) => {
      const room =
        dto.decision === ReviewStatus.APPROVED && dto.roomId
          ? await this.lockRoom(tx, dto.roomId)
          : null;
      if (room && !room.active) {
        throw new ConflictException('Phòng đã ngừng sử dụng.');
      }
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
      const user = await tx.user.findUnique({ where: { id } });
      if (!user || user.role !== UserRole.CUSTOMER) {
        throw new NotFoundException('Không tìm thấy cư dân.');
      }
      if (user.updatedAt.getTime() !== Date.parse(dto.expectedUpdatedAt)) {
        throw new ConflictException('Hồ sơ đã thay đổi. Tải lại thông tin trước khi duyệt.');
      }
      if (user.status !== UserStatus.ACTIVE) {
        throw new ConflictException('Cần mở khóa tài khoản trước khi duyệt hồ sơ.');
      }
      const isNewReview = user.residentStatus === ReviewStatus.PENDING;
      const isRoomAssignment =
        dto.decision === ReviewStatus.APPROVED &&
        (user.residentStatus === ReviewStatus.APPROVED || user.residentStatus === null);
      if (!isNewReview && !isRoomAssignment) {
        throw new ConflictException('Hồ sơ không còn chờ duyệt.');
      }
      if (dto.decision === ReviewStatus.APPROVED && !user.emailVerifiedAt) {
        throw new ConflictException('Cư dân chưa xác minh email.');
      }

      const updated = await tx.user.update({
        where: { id },
        data: {
          roomId: room?.id ?? null,
          residentStatus: dto.decision,
          residentReviewNote: dto.note || null,
        },
        select: { id: true, residentStatus: true, roomId: true, residentReviewNote: true },
      });
      await this.audit.recordEvent(
        {
          userId: actor.userId,
          eventType: SecurityEventType.RESIDENT_REVIEWED,
          severity: SecuritySeverity.INFO,
          description: 'An administrator reviewed a resident record.',
          metadata: { targetUserId: id, roomId: room?.id, decision: dto.decision },
          allowedMetadataKeys: ['targetUserId', 'roomId', 'decision'],
        },
        tx,
      );
      return updated;
    });
  }

  private async lockRoom(tx: Prisma.TransactionClient, id: string) {
    const [room] = await tx.$queryRaw<{ id: string; active: boolean }[]>`
      SELECT id, active FROM rooms WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (!room) {
      throw new NotFoundException('Không tìm thấy phòng.');
    }
    return room;
  }

  private auditRoom(
    tx: Prisma.TransactionClient,
    actor: AuthenticatedUser,
    roomId: string,
    action: string,
  ) {
    return this.audit.recordEvent(
      {
        userId: actor.userId,
        eventType: SecurityEventType.ROOM_UPDATED,
        severity: SecuritySeverity.INFO,
        description: 'An administrator changed a room.',
        metadata: { roomId, action },
        allowedMetadataKeys: ['roomId', 'action'],
      },
      tx,
    );
  }
}
