import { Injectable, Logger } from '@nestjs/common';
import {
  AlertStatus,
  Prisma,
  SecurityEventType,
  SecurityLog,
  SecuritySeverity,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

interface RuleMatchConfig {
  alertType: string;
  severity: SecuritySeverity;
  title: string;
  description: string;
  dedupeKey: string;
  threshold: number;
  countWhere: Prisma.SecurityLogWhereInput;
}

const SEVERITY_RANK: Record<SecuritySeverity, number> = {
  INFO: 1,
  WARNING: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const QR_ABUSE_EVENTS: SecurityEventType[] = [
  SecurityEventType.QR_INVALID,
  SecurityEventType.QR_EXPIRED,
  SecurityEventType.QR_REVOKED,
  SecurityEventType.QR_VERIFY_FAILED,
  SecurityEventType.CHECK_OUT_PLATE_MISMATCH,
];

const ACCESS_DENIED_EVENTS: SecurityEventType[] = [
  SecurityEventType.ACCESS_DENIED,
  SecurityEventType.VEHICLE_ACCESS_DENIED,
];

/**
 * Evaluates configurable threshold-based security rules and aggregates repeated
 * incidents into deduplicated `security_alerts` rows within a sliding time window.
 */
@Injectable()
export class AlertEngineService {
  private readonly logger = new Logger(AlertEngineService.name);

  constructor(private readonly prisma: PrismaService) {}

  async evaluateForEvent(log: SecurityLog, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    const windowMinutes = Number(process.env.ALERT_WINDOW_MINUTES || 15);
    const windowStart = new Date(log.createdAt.getTime() - windowMinutes * 60_000);

    const rule = this.buildRuleForLog(log, windowStart);
    if (!rule) {
      return;
    }

    try {
      const eventCountInWindow =
        rule.threshold <= 1
          ? 1
          : await client.securityLog.count({
              where: rule.countWhere,
            });

      if (eventCountInWindow < rule.threshold) {
        return;
      }

      const existingAlert = await client.securityAlert.findFirst({
        where: {
          dedupeKey: rule.dedupeKey,
          status: { in: [AlertStatus.OPEN, AlertStatus.ACKNOWLEDGED] },
          lastSeenAt: { gte: windowStart },
        },
        orderBy: { lastSeenAt: 'desc' },
      });

      if (existingAlert) {
        const nextSeverity =
          SEVERITY_RANK[rule.severity] > SEVERITY_RANK[existingAlert.severity]
            ? rule.severity
            : existingAlert.severity;

        await client.securityAlert.update({
          where: { id: existingAlert.id },
          data: {
            eventCount: existingAlert.eventCount + 1,
            lastSeenAt: log.createdAt,
            severity: nextSeverity,
            description: rule.description,
          },
        });
        return;
      }

      await client.securityAlert.create({
        data: {
          alertType: rule.alertType,
          severity: rule.severity,
          title: rule.title,
          description: rule.description,
          dedupeKey: rule.dedupeKey,
          eventCount: eventCountInWindow,
          firstSeenAt: log.createdAt,
          lastSeenAt: log.createdAt,
          status: AlertStatus.OPEN,
        },
      });
    } catch (error) {
      if (tx) {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Alert evaluation failed for ${log.eventType}: ${message}`);
    }
  }

  private buildRuleForLog(log: SecurityLog, windowStart: Date): RuleMatchConfig | null {
    const actorScope = log.userId ?? log.ipAddress ?? 'unknown';
    const meta = (log.metadata as Record<string, unknown> | null) ?? {};
    const sessionId = typeof meta.sessionId === 'string' ? meta.sessionId : undefined;

    switch (log.eventType) {
      case SecurityEventType.REFRESH_REUSE_DETECTED:
        return {
          alertType: 'REFRESH_TOKEN_REUSE',
          severity: SecuritySeverity.CRITICAL,
          title: 'Refresh Token Reuse Detected',
          description: log.description,
          dedupeKey: `REFRESH_REUSE:${actorScope}`,
          threshold: 1,
          countWhere: {
            eventType: SecurityEventType.REFRESH_REUSE_DETECTED,
            createdAt: { gte: windowStart },
          },
        };

      case SecurityEventType.DECRYPTION_FAILED:
        return {
          alertType: 'DATA_DECRYPTION_FAILURE',
          severity: SecuritySeverity.HIGH,
          title: 'AES-GCM Decryption Failure Detected',
          description: log.description,
          dedupeKey: `DECRYPTION_FAILED:${actorScope}`,
          threshold: 1,
          countWhere: {
            eventType: SecurityEventType.DECRYPTION_FAILED,
            createdAt: { gte: windowStart },
          },
        };

      case SecurityEventType.QR_REPLAY:
        return {
          alertType: 'QR_REPLAY_ATTEMPT',
          severity: SecuritySeverity.HIGH,
          title: 'Used QR Ticket Replay Attempt',
          description: log.description,
          dedupeKey: `QR_REPLAY:${sessionId ?? actorScope}`,
          threshold: Number(process.env.ALERT_QR_REPLAY_THRESHOLD || 1),
          countWhere: {
            eventType: SecurityEventType.QR_REPLAY,
            createdAt: { gte: windowStart },
            ...(log.userId ? { userId: log.userId } : { ipAddress: log.ipAddress }),
          },
        };

      case SecurityEventType.LOGIN_FAILED: {
        const ipFilter = log.ipAddress ? { ipAddress: log.ipAddress } : { userId: log.userId };
        return {
          alertType: 'LOGIN_BRUTE_FORCE_THRESHOLD',
          severity: SecuritySeverity.HIGH,
          title: 'Repeated Failed Login Attempts',
          description: `Multiple failed login attempts detected from ${log.ipAddress ?? 'unknown source'}.`,
          dedupeKey: `LOGIN_FAILED:${log.ipAddress ?? actorScope}`,
          threshold: Number(process.env.ALERT_LOGIN_FAILED_THRESHOLD || 5),
          countWhere: {
            eventType: SecurityEventType.LOGIN_FAILED,
            createdAt: { gte: windowStart },
            ...ipFilter,
          },
        };
      }

      case SecurityEventType.MFA_CHALLENGE_FAILED: {
        const scopeFilter = log.userId ? { userId: log.userId } : { ipAddress: log.ipAddress };
        return {
          alertType: 'MFA_BRUTE_FORCE_THRESHOLD',
          severity: SecuritySeverity.HIGH,
          title: 'Repeated Failed 2FA Verification Attempts',
          description: `Multiple failed 2FA verification attempts detected for actor ${actorScope}.`,
          dedupeKey: `MFA_FAILED:${actorScope}`,
          threshold: Number(process.env.ALERT_LOGIN_FAILED_THRESHOLD || 5),
          countWhere: {
            eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
            createdAt: { gte: windowStart },
            ...scopeFilter,
          },
        };
      }

      case SecurityEventType.ACCOUNT_TEMP_LOCKED:
        return {
          alertType: 'ACCOUNT_TEMP_LOCKOUT',
          severity: SecuritySeverity.HIGH,
          title: 'Account Temporarily Locked (Password Brute-Force)',
          description: log.description,
          dedupeKey: `ACCOUNT_TEMP_LOCKED:${actorScope}`,
          threshold: 1,
          countWhere: {
            eventType: SecurityEventType.ACCOUNT_TEMP_LOCKED,
            createdAt: { gte: windowStart },
            ...(log.userId ? { userId: log.userId } : {}),
          },
        };

      case SecurityEventType.QR_INVALID:
      case SecurityEventType.QR_EXPIRED:
      case SecurityEventType.QR_REVOKED:
      case SecurityEventType.QR_VERIFY_FAILED:
      case SecurityEventType.CHECK_OUT_PLATE_MISMATCH: {
        const scopeFilter = log.userId ? { userId: log.userId } : { ipAddress: log.ipAddress };
        return {
          alertType: 'QR_ABUSE_PATTERN',
          severity:
            log.eventType === SecurityEventType.CHECK_OUT_PLATE_MISMATCH
              ? SecuritySeverity.HIGH
              : SecuritySeverity.WARNING,
          title: 'Repeated Invalid or Mismatched Exit QR Attempts',
          description: `Repeated QR verification/check-out anomalies detected for actor ${actorScope}.`,
          dedupeKey: `QR_ABUSE:${actorScope}`,
          threshold: Number(process.env.ALERT_QR_ABUSE_THRESHOLD || 3),
          countWhere: {
            eventType: { in: QR_ABUSE_EVENTS },
            createdAt: { gte: windowStart },
            ...scopeFilter,
          },
        };
      }

      case SecurityEventType.ACCESS_DENIED:
      case SecurityEventType.VEHICLE_ACCESS_DENIED: {
        const scopeFilter = log.userId ? { userId: log.userId } : { ipAddress: log.ipAddress };
        return {
          alertType: 'UNAUTHORIZED_ACCESS_PROBING',
          severity: SecuritySeverity.HIGH,
          title: 'Repeated Unauthorized Access Attempts',
          description: `Repeated RBAC or resource ownership denials detected for actor ${actorScope}.`,
          dedupeKey: `ACCESS_DENIED:${actorScope}`,
          threshold: Number(process.env.ALERT_ACCESS_DENIED_THRESHOLD || 3),
          countWhere: {
            eventType: { in: ACCESS_DENIED_EVENTS },
            createdAt: { gte: windowStart },
            ...scopeFilter,
          },
        };
      }

      case SecurityEventType.RATE_LIMIT_HIT: {
        const scopeFilter = log.userId ? { userId: log.userId } : { ipAddress: log.ipAddress };
        return {
          alertType: 'RATE_LIMIT_BURST',
          severity: SecuritySeverity.WARNING,
          title: 'Repeated Rate Limit Violations',
          description: `Repeated rate limit hits detected for ${actorScope}.`,
          dedupeKey: `RATE_LIMIT:${actorScope}`,
          threshold: Number(process.env.ALERT_RATE_LIMIT_THRESHOLD || 2),
          countWhere: {
            eventType: SecurityEventType.RATE_LIMIT_HIT,
            createdAt: { gte: windowStart },
            ...scopeFilter,
          },
        };
      }

      default:
        return null;
    }
  }
}
