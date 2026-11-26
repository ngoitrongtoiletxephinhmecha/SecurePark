import { BadRequestException, Injectable } from '@nestjs/common';
import { AlertStatus, ParkingStatus, SecurityEventType, SecuritySeverity } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DashboardQueryDto } from './dto/dashboard-query.dto';

interface DailyBucketRow {
  day: Date;
  event_type: SecurityEventType;
  cnt: bigint;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSecurityDashboard(query: DashboardQueryDto) {
    const now = new Date();
    const toDate = query.to ? new Date(query.to) : now;
    const fromDate = query.from
      ? new Date(query.from)
      : new Date(
          Date.UTC(
            toDate.getUTCFullYear(),
            toDate.getUTCMonth(),
            toDate.getUTCDate() - (query.days - 1),
            0,
            0,
            0,
            0,
          ),
        );

    if (fromDate > toDate) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: '"from" timestamp must be earlier than or equal to "to".',
      });
    }

    const logWhere = {
      createdAt: {
        gte: fromDate,
        lte: toDate,
      },
    };

    const [
      eventGroups,
      severityGroups,
      alertStatusGroups,
      dailyRows,
      recentAlerts,
      activeParkingSessions,
    ] = await Promise.all([
      this.prisma.securityLog.groupBy({
        by: ['eventType'],
        where: logWhere,
        _count: { _all: true },
      }),
      this.prisma.securityLog.groupBy({
        by: ['severity'],
        where: logWhere,
        _count: { _all: true },
      }),
      this.prisma.securityAlert.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.$queryRaw<DailyBucketRow[]>`
        SELECT
          DATE_TRUNC('day', created_at AT TIME ZONE 'UTC') AS day,
          event_type,
          COUNT(*)::bigint AS cnt
        FROM security_logs
        WHERE created_at >= ${fromDate} AND created_at <= ${toDate}
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `,
      this.prisma.securityAlert.findMany({
        orderBy: [{ lastSeenAt: 'desc' }],
        take: 5,
        include: {
          handledBy: {
            select: { id: true, fullName: true },
          },
        },
      }),
      this.prisma.parkingSession.count({
        where: { status: ParkingStatus.PARKING },
      }),
    ]);

    const eventCounts = new Map<SecurityEventType, number>();
    let totalLogs = 0;
    for (const row of eventGroups) {
      eventCounts.set(row.eventType, row._count._all);
      totalLogs += row._count._all;
    }

    const severityDistribution: Record<SecuritySeverity, number> = {
      INFO: 0,
      WARNING: 0,
      HIGH: 0,
      CRITICAL: 0,
    };
    for (const row of severityGroups) {
      severityDistribution[row.severity] = row._count._all;
    }

    const alertCounts: Record<AlertStatus, number> = {
      OPEN: 0,
      ACKNOWLEDGED: 0,
      RESOLVED: 0,
    };
    for (const row of alertStatusGroups) {
      alertCounts[row.status] = row._count._all;
    }

    // Build zero-filled daily buckets in UTC
    const dailyMap = new Map<
      string,
      {
        date: string;
        total: number;
        loginSuccess: number;
        loginFailed: number;
        qrIssues: number;
        accessDenied: number;
      }
    >();

    const cursor = new Date(
      Date.UTC(fromDate.getUTCFullYear(), fromDate.getUTCMonth(), fromDate.getUTCDate()),
    );
    const endDay = new Date(
      Date.UTC(toDate.getUTCFullYear(), toDate.getUTCMonth(), toDate.getUTCDate()),
    );

    while (cursor <= endDay) {
      const key = cursor.toISOString().slice(0, 10);
      dailyMap.set(key, {
        date: key,
        total: 0,
        loginSuccess: 0,
        loginFailed: 0,
        qrIssues: 0,
        accessDenied: 0,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    for (const row of dailyRows) {
      const dayKey = new Date(row.day).toISOString().slice(0, 10);
      const bucket = dailyMap.get(dayKey);
      if (!bucket) {
        continue;
      }
      const count = Number(row.cnt);
      bucket.total += count;

      if (row.event_type === SecurityEventType.LOGIN_SUCCESS) {
        bucket.loginSuccess += count;
      } else if (row.event_type === SecurityEventType.LOGIN_FAILED) {
        bucket.loginFailed += count;
      } else if (
        row.event_type === SecurityEventType.QR_INVALID ||
        row.event_type === SecurityEventType.QR_EXPIRED ||
        row.event_type === SecurityEventType.QR_REVOKED ||
        row.event_type === SecurityEventType.QR_REPLAY ||
        row.event_type === SecurityEventType.QR_VERIFY_FAILED
      ) {
        bucket.qrIssues += count;
      } else if (
        row.event_type === SecurityEventType.ACCESS_DENIED ||
        row.event_type === SecurityEventType.VEHICLE_ACCESS_DENIED
      ) {
        bucket.accessDenied += count;
      }
    }

    const countOf = (type: SecurityEventType): number => eventCounts.get(type) ?? 0;

    return {
      range: {
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      },
      summary: {
        totalLogs,
        openAlerts: alertCounts.OPEN,
        acknowledgedAlerts: alertCounts.ACKNOWLEDGED,
        resolvedAlerts: alertCounts.RESOLVED,
        loginSuccessCount: countOf(SecurityEventType.LOGIN_SUCCESS),
        loginFailedCount: countOf(SecurityEventType.LOGIN_FAILED),
        invalidQrCount:
          countOf(SecurityEventType.QR_INVALID) +
          countOf(SecurityEventType.QR_EXPIRED) +
          countOf(SecurityEventType.QR_REVOKED) +
          countOf(SecurityEventType.QR_VERIFY_FAILED),
        qrReplayCount: countOf(SecurityEventType.QR_REPLAY),
        accessDeniedCount:
          countOf(SecurityEventType.ACCESS_DENIED) +
          countOf(SecurityEventType.VEHICLE_ACCESS_DENIED),
        rateLimitHitCount: countOf(SecurityEventType.RATE_LIMIT_HIT),
        refreshReuseCount: countOf(SecurityEventType.REFRESH_REUSE_DETECTED),
        activeParkingSessions,
      },
      severityDistribution,
      dailyEvents: Array.from(dailyMap.values()),
      recentAlerts,
    };
  }
}
