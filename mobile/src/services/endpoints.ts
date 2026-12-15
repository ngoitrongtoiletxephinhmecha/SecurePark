import {
  AdminUserListItem,
  AlertStatus,
  ApiSuccessEnvelope,
  AuthResponse,
  IssuedQrTicket,
  LoginApiResult,
  LoginSessionItem,
  MfaSetupResponse,
  MfaStatusResponse,
  PaginationMeta,
  ParkingSessionItem,
  ParkingStatus,
  SecurityAlertItem,
  SecurityCleanupReport,
  SecurityDashboardData,
  SecurityEventType,
  SecurityLogItem,
  SecuritySeverity,
  StaffSearchVehicleItem,
  UserProfile,
  UserRole,
  UserStatus,
  VehicleItem,
  VehicleType,
  VerifiedExitQr,
} from '../types/api';
import { apiClient } from './apiClient';

export const authApi = {
  async register(payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
  }): Promise<AuthResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<AuthResponse>>('/auth/register', payload);
    return res.data.data;
  },

  async login(payload: { email: string; password: string }): Promise<LoginApiResult> {
    const res = await apiClient.post<ApiSuccessEnvelope<LoginApiResult>>('/auth/login', payload);
    return res.data.data;
  },

  async verifyMfaLogin(payload: {
    challengeToken: string;
    code: string;
  }): Promise<AuthResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<AuthResponse>>(
      '/auth/mfa/verify-login',
      payload,
    );
    return res.data.data;
  },

  async getMfaStatus(): Promise<MfaStatusResponse> {
    const res = await apiClient.get<ApiSuccessEnvelope<MfaStatusResponse>>('/auth/mfa/status');
    return res.data.data;
  },

  async setupMfa(currentPassword: string): Promise<MfaSetupResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<MfaSetupResponse>>('/auth/mfa/setup', {
      currentPassword,
    });
    return res.data.data;
  },

  async enableMfa(code: string): Promise<{ enabled: true; backupCodes: string[] }> {
    const res = await apiClient.post<
      ApiSuccessEnvelope<{ enabled: true; backupCodes: string[] }>
    >('/auth/mfa/enable', { code });
    return res.data.data;
  },

  async regenerateMfaBackupCodes(payload: {
    currentPassword: string;
    code: string;
  }): Promise<{ backupCodes: string[] }> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ backupCodes: string[] }>>(
      '/auth/mfa/backup-codes/regenerate',
      payload,
    );
    return res.data.data;
  },

  async disableMfa(payload: {
    currentPassword: string;
    code: string;
  }): Promise<{ disabled: true }> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ disabled: true }>>(
      '/auth/mfa/disable',
      payload,
    );
    return res.data.data;
  },

  async refresh(refreshToken: string): Promise<AuthResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<AuthResponse>>('/auth/refresh', {
      refreshToken,
    });
    return res.data.data;
  },

  async logout(): Promise<{ loggedOut: boolean }> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ loggedOut: boolean }>>('/auth/logout');
    return res.data.data;
  },

  async getMe(): Promise<UserProfile> {
    const res = await apiClient.get<ApiSuccessEnvelope<UserProfile>>('/auth/me');
    return res.data.data;
  },

  async changePassword(payload: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ changed: true; revokedOtherSessionsCount: number }> {
    const res = await apiClient.post<
      ApiSuccessEnvelope<{ changed: true; revokedOtherSessionsCount: number }>
    >('/auth/change-password', payload);
    return res.data.data;
  },
};

export const usersApi = {
  async updateMe(payload: { fullName?: string; phone?: string | null }): Promise<UserProfile> {
    const res = await apiClient.patch<ApiSuccessEnvelope<UserProfile>>('/users/me', payload);
    return res.data.data;
  },

  async list(params?: {
    page?: number;
    limit?: number;
    role?: UserRole;
    status?: UserStatus;
    search?: string;
  }): Promise<{ data: AdminUserListItem[]; meta?: PaginationMeta }> {
    const res = await apiClient.get<ApiSuccessEnvelope<AdminUserListItem[]>>('/users', { params });
    return res.data;
  },

  async updateStatus(
    userId: string,
    payload: { status: UserStatus; reason?: string },
  ): Promise<UserProfile> {
    const res = await apiClient.patch<ApiSuccessEnvelope<UserProfile>>(
      `/users/${userId}/status`,
      payload,
    );
    return res.data.data;
  },

  async createStaff(payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
  }): Promise<UserProfile> {
    const res = await apiClient.post<ApiSuccessEnvelope<UserProfile>>('/users/staff', payload);
    return res.data.data;
  },

  async adminResetPassword(
    userId: string,
    payload: { newPassword: string; reason?: string },
  ): Promise<{ reset: true; targetUserId: string; revokedSessionsCount: number }> {
    const res = await apiClient.post<
      ApiSuccessEnvelope<{ reset: true; targetUserId: string; revokedSessionsCount: number }>
    >(`/users/${userId}/reset-password`, payload);
    return res.data.data;
  },
};

export const sessionsApi = {
  async listOwn(): Promise<LoginSessionItem[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<LoginSessionItem[]>>('/sessions');
    return res.data.data;
  },

  async revokeOne(id: string): Promise<{ revoked: boolean; sessionId: string }> {
    const res = await apiClient.delete<ApiSuccessEnvelope<{ revoked: boolean; sessionId: string }>>(
      `/sessions/${id}`,
    );
    return res.data.data;
  },

  async revokeAll(keepCurrent = false): Promise<{ revokedCount: number }> {
    const res = await apiClient.post<ApiSuccessEnvelope<{ revokedCount: number }>>(
      '/sessions/revoke-all',
      { keepCurrent },
    );
    return res.data.data;
  },

  async adminRevokeUser(userId: string): Promise<{ targetUserId: string; revokedCount: number }> {
    const res = await apiClient.post<
      ApiSuccessEnvelope<{ targetUserId: string; revokedCount: number }>
    >(`/sessions/users/${userId}/revoke-all`);
    return res.data.data;
  },
};

export const vehiclesApi = {
  async list(params?: {
    page?: number;
    limit?: number;
    includeArchived?: boolean;
    search?: string;
  }): Promise<{
    data: VehicleItem[];
    meta?: PaginationMeta;
  }> {
    const res = await apiClient.get<ApiSuccessEnvelope<VehicleItem[]>>('/vehicles', { params });
    return res.data;
  },

  async searchByPlate(plate: string): Promise<StaffSearchVehicleItem[]> {
    const res = await apiClient.get<ApiSuccessEnvelope<StaffSearchVehicleItem[]>>(
      '/vehicles/search',
      { params: { plate } },
    );
    return res.data.data;
  },

  async create(payload: {
    licensePlate: string;
    vehicleType: VehicleType;
    brand?: string;
    color?: string;
  }): Promise<VehicleItem> {
    const res = await apiClient.post<ApiSuccessEnvelope<VehicleItem>>('/vehicles', payload);
    return res.data.data;
  },

  async update(
    id: string,
    payload: {
      licensePlate?: string;
      vehicleType?: VehicleType;
      brand?: string | null;
      color?: string | null;
    },
  ): Promise<VehicleItem> {
    const res = await apiClient.patch<ApiSuccessEnvelope<VehicleItem>>(`/vehicles/${id}`, payload);
    return res.data.data;
  },

  async archive(id: string): Promise<{ id: string; archivedAt: string }> {
    const res = await apiClient.delete<ApiSuccessEnvelope<{ id: string; archivedAt: string }>>(
      `/vehicles/${id}`,
    );
    return res.data.data;
  },
};

export const parkingApi = {
  async checkIn(vehicleId: string): Promise<ParkingSessionItem> {
    const res = await apiClient.post<ApiSuccessEnvelope<ParkingSessionItem>>('/parking/check-in', {
      vehicleId,
    });
    return res.data.data;
  },

  async checkOut(qrToken: string, observedLicensePlate: string): Promise<ParkingSessionItem> {
    const res = await apiClient.post<ApiSuccessEnvelope<ParkingSessionItem>>('/parking/check-out', {
      qrToken,
      observedLicensePlate,
    });
    return res.data.data;
  },

  async listActive(params?: {
    page?: number;
    limit?: number;
    search?: string;
  }): Promise<{
    data: ParkingSessionItem[];
    meta?: PaginationMeta;
  }> {
    const res = await apiClient.get<ApiSuccessEnvelope<ParkingSessionItem[]>>('/parking/active', {
      params,
    });
    return res.data;
  },

  async listHistory(params?: {
    page?: number;
    limit?: number;
    status?: ParkingStatus;
    search?: string;
  }): Promise<{
    data: ParkingSessionItem[];
    meta?: PaginationMeta;
  }> {
    const res = await apiClient.get<ApiSuccessEnvelope<ParkingSessionItem[]>>('/parking/history', {
      params,
    });
    return res.data;
  },

  async getById(id: string): Promise<ParkingSessionItem> {
    const res = await apiClient.get<ApiSuccessEnvelope<ParkingSessionItem>>(`/parking/${id}`);
    return res.data.data;
  },
};

export const qrApi = {
  async issueForSession(sessionId: string): Promise<IssuedQrTicket> {
    const res = await apiClient.post<ApiSuccessEnvelope<IssuedQrTicket>>(
      `/qr/issue/${sessionId}`,
      undefined,
      {
        headers: {
          'Cache-Control': 'no-store',
          Pragma: 'no-cache',
        },
      },
    );
    return res.data.data;
  },

  async verifyExit(qrToken: string): Promise<VerifiedExitQr> {
    const res = await apiClient.post<ApiSuccessEnvelope<VerifiedExitQr>>('/qr/verify-exit', {
      qrToken,
    });
    return res.data.data;
  },
};

export const securityApi = {
  async getDashboard(params?: { days?: number; from?: string; to?: string }): Promise<SecurityDashboardData> {
    const res = await apiClient.get<ApiSuccessEnvelope<SecurityDashboardData>>(
      '/security/dashboard',
      { params },
    );
    return res.data.data;
  },

  async listLogs(params?: {
    page?: number;
    limit?: number;
    eventType?: SecurityEventType;
    severity?: SecuritySeverity;
    from?: string;
    to?: string;
    search?: string;
  }): Promise<{ data: SecurityLogItem[]; meta?: PaginationMeta }> {
    const res = await apiClient.get<ApiSuccessEnvelope<SecurityLogItem[]>>('/security/logs', {
      params,
    });
    return res.data;
  },

  async listAlerts(params?: {
    page?: number;
    limit?: number;
    status?: AlertStatus;
    severity?: SecuritySeverity;
    from?: string;
    to?: string;
  }): Promise<{ data: SecurityAlertItem[]; meta?: PaginationMeta }> {
    const res = await apiClient.get<ApiSuccessEnvelope<SecurityAlertItem[]>>('/security/alerts', {
      params,
    });
    return res.data;
  },

  async updateAlertStatus(
    alertId: string,
    payload: { status: AlertStatus; resolutionNote?: string },
  ): Promise<SecurityAlertItem> {
    const res = await apiClient.patch<ApiSuccessEnvelope<SecurityAlertItem>>(
      `/security/alerts/${alertId}/status`,
      payload,
    );
    return res.data.data;
  },

  async runCleanup(): Promise<SecurityCleanupReport> {
    const res = await apiClient.post<ApiSuccessEnvelope<SecurityCleanupReport>>(
      '/security/cleanup',
    );
    return res.data.data;
  },
};
