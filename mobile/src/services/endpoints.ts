import {
  AdminUserListItem,
  AlertStatus,
  ApiSuccessEnvelope,
  AuthResponse,
  DemoAccounts,
  IssuedQrTicket,
  LoginSessionItem,
  PaginationMeta,
  ParkingSessionItem,
  ParkingStatus,
  SecurityAlertItem,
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
  async getDemoAccounts(): Promise<DemoAccounts> {
    const res = await apiClient.get<ApiSuccessEnvelope<DemoAccounts>>('/auth/demo-accounts');
    return res.data.data;
  },

  async register(payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
    roomCode?: string;
  }): Promise<AuthResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<AuthResponse>>('/auth/register', payload);
    return res.data.data;
  },

  async login(payload: { email: string; password: string }): Promise<AuthResponse> {
    const res = await apiClient.post<ApiSuccessEnvelope<AuthResponse>>('/auth/login', payload);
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

  async sendVerification() {
    await apiClient.post('/auth/email/verification');
  },

  async verifyEmail(code: string) {
    await apiClient.post('/auth/email/verify', { code });
  },

  async requestPasswordReset(email: string) {
    await apiClient.post('/auth/password/forgot', { email });
  },

  async resetPassword(code: string, password: string) {
    await apiClient.post('/auth/password/reset', { code, password });
  },
};

export const usersApi = {
  async submitResidentRoom(roomCode: string) {
    await apiClient.patch('/residents/me/room', { roomCode });
  },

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
};
