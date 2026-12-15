export type UserRole = 'CUSTOMER' | 'STAFF' | 'ADMIN';
export type UserStatus = 'ACTIVE' | 'LOCKED';
export type VehicleType = 'MOTORBIKE' | 'CAR' | 'ELECTRIC_BIKE' | 'BICYCLE' | 'OTHER';
export type ParkingStatus = 'PARKING' | 'COMPLETED' | 'CANCELLED';
export type SecuritySeverity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export type SecurityEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'SESSION_REVOKED'
  | 'ALL_SESSIONS_REVOKED'
  | 'REFRESH_REUSE_DETECTED'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_UNLOCKED'
  | 'STAFF_CREATED'
  | 'QR_ISSUED'
  | 'QR_VERIFY_FAILED'
  | 'QR_EXPIRED'
  | 'QR_REVOKED'
  | 'QR_REPLAY'
  | 'QR_INVALID'
  | 'CHECK_IN_SUCCESS'
  | 'CHECK_OUT_SUCCESS'
  | 'CHECK_OUT_PLATE_MISMATCH'
  | 'ACCESS_DENIED'
  | 'VEHICLE_ACCESS_DENIED'
  | 'RATE_LIMIT_HIT'
  | 'DECRYPTION_FAILED'
  | 'ALERT_STATUS_CHANGED'
  | 'MFA_ENABLED'
  | 'MFA_DISABLED'
  | 'MFA_CHALLENGE_FAILED'
  | 'MFA_RECOVERY_CODE_USED'
  | 'ACCOUNT_TEMP_LOCKED'
  | 'PASSWORD_CHANGED'
  | 'ADMIN_PASSWORD_RESET';

export interface ApiSuccessEnvelope<T, M = PaginationMeta> {
  data: T;
  meta?: M;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
  requestId: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  role: UserRole;
  status: UserStatus;
  totpEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminUserListItem {
  id: string;
  fullName: string;
  email: string;
  phoneMasked: string | null;
  role: UserRole;
  status: UserStatus;
  failedLoginCount?: number;
  lockedUntil?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  accessExpiresIn: string;
  refreshExpiresAt: string;
}

export interface AuthResponse {
  user: UserProfile;
  tokens: AuthTokenPair;
}

export interface MfaLoginChallenge {
  mfaRequired: true;
  challengeToken: string;
  expiresInSeconds: number;
  email: string;
}

export type LoginApiResult = AuthResponse | MfaLoginChallenge;

export interface MfaStatusResponse {
  totpEnabled: boolean;
  remainingBackupCodes: number;
}

export interface MfaSetupResponse {
  secret: string;
  otpauthUrl: string;
  issuer: string;
  accountEmail: string;
  periodSeconds: number;
  digits: number;
}

export interface LoginSessionItem {
  id: string;
  deviceLabel: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
  isActive: boolean;
}

export interface VehicleItem {
  id: string;
  userId: string;
  licensePlateRaw: string;
  licensePlateNormalized: string;
  vehicleType: VehicleType;
  brand: string | null;
  color: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  activeSession?: {
    id: string;
    checkInAt: string;
    status: ParkingStatus;
  } | null;
  owner?: {
    id: string;
    fullName: string;
    email: string;
  };
}

export interface StaffSearchVehicleItem {
  id: string;
  licensePlateRaw: string;
  licensePlateNormalized: string;
  vehicleType: VehicleType;
  brand: string | null;
  color: string | null;
  ownerName: string;
  ownerActive: boolean;
  isCurrentlyParked: boolean;
  activeSessionId: string | null;
}

export interface ParkingSessionItem {
  id: string;
  vehicleId: string;
  customerId: string;
  staffInId: string;
  staffOutId?: string | null;
  licensePlateAtCheckIn: string;
  checkInAt: string;
  checkOutAt?: string | null;
  status: ParkingStatus;
  vehicle: {
    licensePlateRaw: string;
    vehicleType: VehicleType;
    brand: string | null;
    color: string | null;
  };
  customer: {
    id: string;
    fullName: string;
  };
}

export interface IssuedQrTicket {
  sessionId: string;
  qrToken: string;
  expiresAt: string;
  ttlSeconds: number;
  licensePlateAtCheckIn: string;
}

export interface VerifiedExitQr {
  valid: true;
  sessionId: string;
  licensePlateAtCheckIn: string;
  checkInAt: string;
  qrExpiresAt: string;
  vehicle: {
    vehicleType: VehicleType;
    brand: string | null;
    color: string | null;
  };
}

export interface SecurityAlertItem {
  id: string;
  alertType: string;
  severity: SecuritySeverity;
  title: string;
  description: string;
  dedupeKey: string;
  eventCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: AlertStatus;
  handledById: string | null;
  handledAt: string | null;
  resolutionNote: string | null;
  handledBy?: {
    id: string;
    fullName: string;
    email?: string;
  } | null;
}

export interface SecurityLogItem {
  id: string;
  userId: string | null;
  eventType: SecurityEventType;
  severity: SecuritySeverity;
  ipAddress: string | null;
  requestId: string | null;
  metadata: Record<string, unknown> | null;
  description: string;
  createdAt: string;
  user?: {
    id: string;
    fullName: string;
    email: string;
    role: UserRole;
  } | null;
}

export interface SecurityDashboardData {
  range: {
    from: string;
    to: string;
  };
  summary: {
    totalLogs: number;
    openAlerts: number;
    acknowledgedAlerts: number;
    resolvedAlerts: number;
    loginSuccessCount: number;
    loginFailedCount: number;
    invalidQrCount: number;
    qrReplayCount: number;
    accessDeniedCount: number;
    rateLimitHitCount: number;
    refreshReuseCount: number;
    activeParkingSessions: number;
  };
  severityDistribution: Record<SecuritySeverity, number>;
  dailyEvents: Array<{
    date: string;
    total: number;
    loginSuccess: number;
    loginFailed: number;
    qrIssues: number;
    accessDenied: number;
  }>;
  recentAlerts: SecurityAlertItem[];
}

export interface SecurityCleanupReport {
  retentionDays: number;
  challengeRetentionHours: number;
  deleted: {
    mfaChallenges: number;
    qrTokens: number;
    refreshTokens: number;
    loginSessions: number;
    total: number;
  };
  executedAt: string;
}
