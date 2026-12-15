import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SecurityEventType, SecuritySeverity } from '@prisma/client';
import {
  normalizeIpForAudit,
  sanitizeAuditMetadata,
} from '../common/utils/security-sanitizer.util';
import { PrismaService } from '../prisma/prisma.service';
import { AlertEngineService } from './alert-engine.service';

export interface RecordSecurityEventInput {
  userId?: string | null;
  eventType: SecurityEventType;
  severity: SecuritySeverity;
  ipAddress?: string;
  requestId?: string;
  description: string;
  metadata?: Record<string, unknown>;
  allowedMetadataKeys?: readonly string[];
}

const DEFAULT_ALLOWED_METADATA_KEYS = [
  'role',
  'targetUserId',
  'sessionId',
  'vehicleId',
  'licensePlate',
  'emailMasked',
  'reason',
  'path',
  'method',
  'requiredRoles',
  'alertId',
  'newStatus',
  'keyId',
  'revokedCount',
  'mfaMethod',
  'failedLoginCount',
  'lockoutMinutes',
] as const;

/**
 * Persists structured, secret-free security audit events into `security_logs`
 * and triggers threshold-based alert aggregation.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly alertEngineService: AlertEngineService,
  ) {}

  async recordEvent(input: RecordSecurityEventInput, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    const allowedKeys = input.allowedMetadataKeys ?? DEFAULT_ALLOWED_METADATA_KEYS;
    const sanitizedMetadata = sanitizeAuditMetadata(input.metadata, allowedKeys);

    try {
      const created = await client.securityLog.create({
        data: {
          userId: input.userId ?? null,
          eventType: input.eventType,
          severity: input.severity,
          ipAddress: normalizeIpForAudit(input.ipAddress),
          requestId: input.requestId?.slice(0, 64) ?? null,
          metadata: sanitizedMetadata as Prisma.InputJsonValue | undefined,
          description: input.description,
        },
      });

      await this.alertEngineService.evaluateForEvent(created, tx);
    } catch (error) {
      if (tx) {
        throw error;
      }
      const message = error instanceof Error ? error.message : 'Unknown error';
      this.logger.error(`Failed to write security log (${input.eventType}): ${message}`);
    }
  }
}
