const FIVE_MINUTES_MS = 5 * 60 * 1000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const THIRTY_MINUTES_MS = 30 * 60 * 1000;

export interface ProgressiveLockoutDecision {
  shouldLock: boolean;
  lockDurationMs: number;
  lockoutMinutes: number;
}

/**
 * Evaluates progressive temporary lockout tiers for a single account (`email`):
 * - Reach `threshold` (default 5) consecutive failures -> Tier 1: lock 5 minutes
 * - Reach `threshold * 2` (default 10) failures -> Tier 2: lock 15 minutes
 * - Reach `>= threshold * 3` (default >= 15) failures -> Tier 3: lock 30 minutes on every subsequent failure
 */
export function evaluateProgressiveAccountLockout(
  failedLoginCount: number,
  baseThreshold = 5,
): ProgressiveLockoutDecision {
  const threshold = Math.max(2, baseThreshold);

  if (failedLoginCount >= threshold * 3) {
    return {
      shouldLock: true,
      lockDurationMs: THIRTY_MINUTES_MS,
      lockoutMinutes: 30,
    };
  }

  if (failedLoginCount === threshold * 2) {
    return {
      shouldLock: true,
      lockDurationMs: FIFTEEN_MINUTES_MS,
      lockoutMinutes: 15,
    };
  }

  if (failedLoginCount === threshold) {
    return {
      shouldLock: true,
      lockDurationMs: FIVE_MINUTES_MS,
      lockoutMinutes: 5,
    };
  }

  return {
    shouldLock: false,
    lockDurationMs: 0,
    lockoutMinutes: 0,
  };
}

/**
 * Formats remaining lockout duration in natural Vietnamese (e.g. "4 phút 52 giây" or "45 giây").
 */
export function formatLockoutRetryVi(retryAfterSeconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  if (minutes > 0 && seconds > 0) {
    return `${minutes} phút ${seconds} giây`;
  }
  if (minutes > 0) {
    return `${minutes} phút`;
  }
  return `${seconds} giây`;
}
