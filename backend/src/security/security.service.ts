import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SecurityEventType, SecuritySeverity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditContext } from '../users/users.service';
import { AuditService } from './audit.service';
import { ListSecurityAlertsQueryDto } from './dto/list-security-alerts-query.dto';
import { ListSecurityLogsQueryDto } from './dto/list-security-logs-query.dto';
import { UpdateAlertStatusDto } from './dto/update-alert-status.dto';

@Injectable()
export class SecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private buildDateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    if (!from && !to) {
      return undefined;
    }
    const filter: Prisma.DateTimeFilter = {};
    if (from) {
      filter.gte = new Date(from);
    }
    if (to) {
      filter.lte = new Date(to);
    }
    if (filter.gte && filter.lte && filter.gte > filter.lte) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: '"from" timestamp must be earlier than or equal to "to".',
      });
    }
    return filter;
  }

  async listLogs(query: ListSecurityLogsQueryDto) {
    const where: Prisma.SecurityLogWhereInput = {};
    if (query.eventType) {
      where.eventType = query.eventType;
    }
    if (query.severity) {
      where.severity = query.severity;
    }
    if (query.userId) {
      where.userId = query.userId;
    }

    const createdAtFilter = this.buildDateRange(query.from, query.to);
    if (createdAtFilter) {
      where.createdAt = createdAtFilter;
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { description: { contains: term, mode: 'insensitive' } },
        { requestId: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, logs] = await Promise.all([
      this.prisma.securityLog.count({ where }),
      this.prisma.securityLog.findMany({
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
              role: true,
            },
          },
        },
      }),
    ]);

    return {
      data: logs,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async listAlerts(query: ListSecurityAlertsQueryDto) {
    const where: Prisma.SecurityAlertWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.severity) {
      where.severity = query.severity;
    }
    if (query.alertType) {
      where.alertType = query.alertType;
    }

    const lastSeenFilter = this.buildDateRange(query.from, query.to);
    if (lastSeenFilter) {
      where.lastSeenAt = lastSeenFilter;
    }

    const skip = (query.page - 1) * query.limit;
    const [total, alerts] = await Promise.all([
      this.prisma.securityAlert.count({ where }),
      this.prisma.securityAlert.findMany({
        where,
        orderBy: [{ lastSeenAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          handledBy: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      }),
    ]);

    return {
      data: alerts,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async updateAlertStatus(
    alertId: string,
    dto: UpdateAlertStatusDto,
    adminUserId: string,
    context?: AuditContext,
  ) {
    const existing = await this.prisma.securityAlert.findUnique({ where: { id: alertId } });
    if (!existing) {
      throw new NotFoundException({
        code: 'ALERT_NOT_FOUND',
        message: 'Security alert not found.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const alert = await tx.securityAlert.update({
        where: { id: alertId },
        data: {
          status: dto.status,
          handledById: adminUserId,
          handledAt: now,
          resolutionNote: dto.resolutionNote ?? existing.resolutionNote,
        },
        include: {
          handledBy: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      });

      await this.auditService.recordEvent(
        {
          userId: adminUserId,
          eventType: SecurityEventType.ALERT_STATUS_CHANGED,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Admin ${adminUserId} updated alert ${alertId} status from ${existing.status} to ${dto.status}.`,
          metadata: {
            alertId,
            newStatus: dto.status,
          },
        },
        tx,
      );

      return alert;
    });

    return updated;
  }
}
