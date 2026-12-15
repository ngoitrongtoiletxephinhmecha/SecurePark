import axios from 'axios';
import { ApiErrorEnvelope, VehicleType } from '../types/api';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Formats a UTC ISO timestamp from the server into the device's local timezone
 * using the unified `HH:mm · DD/MM/YYYY` format (e.g. `19:29 · 17/11/2026`).
 */
export function formatUtcToLocal(isoString: string | null | undefined): string {
  if (!isoString) {
    return '—';
  }
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '—';
  }
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const year = date.getFullYear();
  return `${hours}:${minutes} · ${day}/${month}/${year}`;
}

/**
 * Formats a human-readable Vietnamese duration between start and end (or current time).
 */
export function formatDurationBetween(
  startIso: string | null | undefined,
  endIso?: string | null,
  nowMs: number = Date.now(),
): string {
  if (!startIso) {
    return '—';
  }
  const startMs = new Date(startIso).getTime();
  const endMs = endIso ? new Date(endIso).getTime() : nowMs;
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return '—';
  }
  const totalMinutes = Math.max(0, Math.floor((endMs - startMs) / 60_000));
  if (totalMinutes < 1) {
    return 'Vừa vào';
  }
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days} ngày ${hours} giờ` : `${days} ngày`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
  }
  return `${minutes} phút`;
}

export function getInitials(fullName: string | null | undefined): string {
  if (!fullName) {
    return 'SP';
  }
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'SP';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatVehicleTypeLabel(type: VehicleType): string {
  switch (type) {
    case 'MOTORBIKE':
      return 'Xe máy';
    case 'CAR':
      return 'Ô tô';
    case 'ELECTRIC_BIKE':
      return 'Xe điện';
    case 'BICYCLE':
      return 'Xe đạp';
    default:
      return 'Khác';
  }
}

export interface ParsedApiError {
  code: string;
  message: string;
  status?: number;
  isNetworkError: boolean;
}

const KNOWN_VIETNAMESE_ERROR_MAP: Record<string, string> = {
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu không đúng.',
  ACCOUNT_LOCKED: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.',
  EMAIL_ALREADY_EXISTS: 'Email này đã được đăng ký trước đó.',
  RATE_LIMIT_EXCEEDED: 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
  VEHICLE_PLATE_ALREADY_EXISTS: 'Biển số xe này đang tồn tại trên hệ thống.',
  VEHICLE_HAS_ACTIVE_PARKING_SESSION: 'Không thể ngừng dùng hoặc đổi biển số khi xe đang gửi trong bãi.',
  VEHICLE_ALREADY_PARKING: 'Xe này hiện đã có lượt đang gửi trong bãi.',
  QR_INVALID: 'Mã QR không hợp lệ hoặc không tồn tại.',
  QR_EXPIRED: 'Mã QR đã hết hạn. Vui lòng yêu cầu khách làm mới vé.',
  QR_REVOKED: 'Mã QR đã bị thu hồi. Vui lòng dùng mã QR mới nhất.',
  QR_ALREADY_USED: 'Mã QR này đã được sử dụng trước đó.',
  PLATE_MISMATCH: 'Biển số quan sát không khớp với biển số lúc vào bãi.',
  SESSION_NOT_ACTIVE: 'Lượt gửi xe này đã kết thúc hoặc không còn hiệu lực.',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này.',
  UNAUTHORIZED: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
  CANNOT_LOCK_SELF: 'Không thể tự khóa tài khoản quản trị đang sử dụng.',
  INVALID_MFA_CODE: 'Mã xác thực 2 bước hoặc mã khôi phục không đúng.',
  MFA_CHALLENGE_EXPIRED:
    'Phiên xác thực bước 2 đã hết hạn hoặc nhập sai quá 5 lần. Vui lòng đăng nhập lại.',
  INVALID_CURRENT_PASSWORD: 'Mật khẩu hiện tại không đúng.',
  MFA_ALREADY_ENABLED: 'Tài khoản này đã bật xác thực 2 bước.',
  MFA_NOT_ENABLED: 'Tài khoản chưa bật xác thực 2 bước.',
  MFA_SETUP_NOT_STARTED: 'Chưa khởi tạo khóa 2FA. Vui lòng tạo mã QR trước.',
  PASSWORD_SAME_AS_OLD: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
  CANNOT_ADMIN_RESET_SELF:
    'Vui lòng dùng mục Đổi mật khẩu trong Cài đặt cho tài khoản của chính bạn.',
  PAYLOAD_TOO_LARGE: 'Dữ liệu gửi lên vượt quá giới hạn an toàn cho phép (16KB).',
  INVALID_JSON: 'Định dạng dữ liệu JSON gửi lên không hợp lệ.',
};

export function extractApiError(err: unknown): ParsedApiError {
  if (axios.isAxiosError<ApiErrorEnvelope>(err)) {
    if (!err.response) {
      return {
        code: 'NETWORK_ERROR',
        message: 'Không thể kết nối máy chủ. Vui lòng kiểm tra mạng và thử lại.',
        isNetworkError: true,
      };
    }
    const payload = err.response.data;
    if (payload?.error) {
      const mapped = KNOWN_VIETNAMESE_ERROR_MAP[payload.error.code];
      return {
        code: payload.error.code,
        message: mapped ?? payload.error.message,
        status: err.response.status,
        isNetworkError: false,
      };
    }
    return {
      code: `HTTP_${err.response.status}`,
      message: 'Máy chủ phản hồi lỗi. Vui lòng thử lại.',
      status: err.response.status,
      isNetworkError: false,
    };
  }

  if (err instanceof Error) {
    return {
      code: 'CLIENT_ERROR',
      message: err.message,
      isNetworkError: false,
    };
  }

  return {
    code: 'UNKNOWN_ERROR',
    message: 'Đã xảy ra lỗi không xác định.',
    isNetworkError: false,
  };
}
