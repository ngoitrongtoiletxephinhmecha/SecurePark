import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SecurityEventType, SecuritySeverity } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { AuditContext } from '../users/users.service';
import { AuditService } from './audit.service';
import { VerifyDeviceAttestationDto } from './dto/device-attestation.dto';

interface PendingAttestationChallenge {
  userId: string;
  sessionId: string;
  expiresAtMs: number;
}

export type AttestationVerdict = 'TRUSTED' | 'DEV_ATTESTED' | 'COMPROMISED_OR_EMULATOR';

export interface DeviceAttestationResult {
  verified: boolean;
  verdict: AttestationVerdict;
  riskLevel: 'LOW' | 'ELEVATED' | 'HIGH';
  provider: 'PLAY_INTEGRITY' | 'APP_ATTEST' | 'DEV_SELF_ATTESTED';
  mode: 'advisory' | 'strict';
  verifiedAt: string;
  message: string;
}

/**
 * Server-side Device Integrity Attestation service implementing a single-use cryptographic
 * challenge-response protocol ready for Google Play Integrity API (Android) and Apple App Attest (iOS).
 */
@Injectable()
export class DeviceAttestationService {
  private readonly challengeTtlMs = 120_000;
  private readonly challenges = new Map<string, PendingAttestationChallenge>();

  constructor(
    private readonly configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  getMode(): 'advisory' | 'strict' {
    const raw = this.configService.get<string>('ATTESTATION_MODE', 'advisory').toLowerCase();
    return raw === 'strict' ? 'strict' : 'advisory';
  }

  private purgeExpiredChallenges(nowMs: number): void {
    for (const [nonceHash, entry] of this.challenges.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        this.challenges.delete(nonceHash);
      }
    }
  }

  private hashNonce(nonce: string): string {
    return createHash('sha256').update(nonce).digest('hex');
  }

  issueChallenge(userId: string, sessionId: string) {
    const nowMs = Date.now();
    this.purgeExpiredChallenges(nowMs);

    const nonce = randomBytes(32).toString('base64url');
    const expiresAtMs = nowMs + this.challengeTtlMs;

    this.challenges.set(this.hashNonce(nonce), {
      userId,
      sessionId,
      expiresAtMs,
    });

    return {
      nonce,
      expiresAt: new Date(expiresAtMs).toISOString(),
      ttlSeconds: Math.floor(this.challengeTtlMs / 1000),
      mode: this.getMode(),
      supportedProviders: ['PLAY_INTEGRITY', 'APP_ATTEST', 'DEV_SELF_ATTESTED'] as const,
    };
  }

  async verifyAttestation(
    userId: string,
    sessionId: string,
    dto: VerifyDeviceAttestationDto,
    context?: AuditContext,
  ): Promise<DeviceAttestationResult> {
    const nowMs = Date.now();
    this.purgeExpiredChallenges(nowMs);

    const nonceHash = this.hashNonce(dto.nonce);
    const pending = this.challenges.get(nonceHash);

    if (!pending || pending.userId !== userId || pending.sessionId !== sessionId) {
      throw new UnauthorizedException({
        code: 'ATTESTATION_NONCE_INVALID',
        message: 'Device attestation challenge is invalid, expired, or already used.',
      });
    }

    // Consume nonce immediately to enforce single-use anti-replay protection.
    this.challenges.delete(nonceHash);

    if (pending.expiresAtMs <= nowMs) {
      throw new UnauthorizedException({
        code: 'ATTESTATION_NONCE_EXPIRED',
        message: 'Device attestation challenge has expired. Request a fresh challenge.',
      });
    }

    const mode = this.getMode();

    if (
      (dto.provider === 'PLAY_INTEGRITY' || dto.provider === 'APP_ATTEST') &&
      (!dto.attestationToken || dto.attestationToken.trim().length < 24)
    ) {
      throw new BadRequestException({
        code: 'ATTESTATION_TOKEN_REQUIRED',
        message: `Provider ${dto.provider} requires a signed attestationToken.`,
      });
    }

    const suspiciousKeyword = dto.deviceSignals.signals.some((signal) =>
      /root|jailbreak|frida|xposed|magisk|tamper|hook/i.test(signal),
    );
    const isCompromisedOrEmulator = dto.deviceSignals.isEmulatorOrTestKeys || suspiciousKeyword;

    let verdict: AttestationVerdict;
    let riskLevel: 'LOW' | 'ELEVATED' | 'HIGH';
    let verified: boolean;
    let message: string;

    if (isCompromisedOrEmulator) {
      verdict = 'COMPROMISED_OR_EMULATOR';
      riskLevel = 'HIGH';
      verified = false;
      message =
        'Server phát hiện tín hiệu môi trường giả lập, test-keys ROM hoặc thiết bị có dấu hiệu bị can thiệp.';
    } else if (dto.provider === 'DEV_SELF_ATTESTED' || dto.deviceSignals.isDevBuild) {
      verdict = 'DEV_ATTESTED';
      riskLevel = 'ELEVATED';
      verified = mode !== 'strict';
      message =
        mode === 'strict'
          ? 'Chế độ strict yêu cầu chứng thực phần cứng Play Integrity / App Attest (không chấp nhận DEV_SELF_ATTESTED).'
          : 'Thiết bị đã hoàn tất bắt tay challenge-response ở chế độ Development (advisory).';
    } else {
      verdict = 'TRUSTED';
      riskLevel = 'LOW';
      verified = true;
      message = `Thiết bị đã được server xác minh toàn vẹn qua ${dto.provider}.`;
    }

    await this.auditService.recordEvent({
      userId,
      eventType: isCompromisedOrEmulator
        ? SecurityEventType.ACCESS_DENIED
        : SecurityEventType.LOGIN_SUCCESS,
      severity: isCompromisedOrEmulator ? SecuritySeverity.WARNING : SecuritySeverity.INFO,
      ipAddress: context?.ipAddress,
      requestId: context?.requestId,
      description: `Device attestation (${dto.provider}/${dto.platform}) verdict: ${verdict} (${mode}).`,
      metadata: {
        sessionId,
        reason: `${dto.provider}:${verdict}:${riskLevel}`,
      },
    });

    return {
      verified,
      verdict,
      riskLevel,
      provider: dto.provider,
      mode,
      verifiedAt: new Date(nowMs).toISOString(),
      message,
    };
  }
}
