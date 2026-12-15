import { apiClient } from '../services/apiClient';
import { DeviceIntegrityReport } from './deviceSecurity';

export interface AttestationChallengeResponse {
  nonce: string;
  expiresAt: string;
  ttlSeconds: number;
  mode: 'advisory' | 'strict';
  supportedProviders: Array<'PLAY_INTEGRITY' | 'APP_ATTEST' | 'DEV_SELF_ATTESTED'>;
}

export interface ServerDeviceAttestationResult {
  verified: boolean;
  verdict: 'TRUSTED' | 'DEV_ATTESTED' | 'COMPROMISED_OR_EMULATOR';
  riskLevel: 'LOW' | 'ELEVATED' | 'HIGH';
  provider: 'PLAY_INTEGRITY' | 'APP_ATTEST' | 'DEV_SELF_ATTESTED';
  mode: 'advisory' | 'strict';
  verifiedAt: string;
  message: string;
}

function normalizePlatform(platform: string): 'android' | 'ios' | 'web' {
  if (platform === 'android' || platform === 'ios') {
    return platform;
  }
  return 'web';
}

/**
 * Performs the 2-step server-side device integrity attestation handshake:
 * 1. Requests a single-use 256-bit cryptographic nonce from `POST /security/attestation/challenge`.
 * 2. Submits device posture signals (and hardware Play Integrity / App Attest token when available)
 *    to `POST /security/attestation/verify`.
 */
export async function performServerDeviceAttestation(
  integrity: DeviceIntegrityReport,
  hardwareToken?: string,
): Promise<ServerDeviceAttestationResult> {
  const challengeRes = await apiClient.post<{ data: AttestationChallengeResponse }>(
    '/security/attestation/challenge',
  );
  const challenge = challengeRes.data.data;

  const platform = normalizePlatform(integrity.platform);
  const provider: 'PLAY_INTEGRITY' | 'APP_ATTEST' | 'DEV_SELF_ATTESTED' = hardwareToken
    ? platform === 'ios'
      ? 'APP_ATTEST'
      : 'PLAY_INTEGRITY'
    : 'DEV_SELF_ATTESTED';

  const isEmulatorOrTestKeys = integrity.signals.some((signal) =>
    /giả lập|emulator|test-keys|root|jailbreak|frida/i.test(signal),
  );

  const verifyRes = await apiClient.post<{ data: ServerDeviceAttestationResult }>(
    '/security/attestation/verify',
    {
      nonce: challenge.nonce,
      platform,
      provider,
      attestationToken: hardwareToken,
      deviceSignals: {
        isDevBuild: integrity.isDevBuild,
        isEmulatorOrTestKeys,
        signals: integrity.signals,
      },
    },
  );

  return verifyRes.data.data;
}
