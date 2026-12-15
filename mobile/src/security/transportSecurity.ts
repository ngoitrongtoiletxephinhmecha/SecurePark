export interface TransportSecurityAssessment {
  isHttps: boolean;
  apiOrigin: string;
  riskLevel: 'LOW' | 'ELEVATED';
  label: string;
  note: string;
}

/**
 * Validates that Release builds (`isDev === false`) strictly require `https://` API endpoints.
 * Local `http://` endpoints are permitted strictly in development builds (`__DEV__ === true`).
 */
export function assertProductionHttpsUrl(apiUrl: string, isDev: boolean): string {
  const normalized = apiUrl.trim().replace(/\/+$/, '');
  if (!isDev && !normalized.toLowerCase().startsWith('https://')) {
    throw new Error(
      `[SecurePark Transport Security] Release builds require an https:// API endpoint (received "${normalized}").`,
    );
  }
  return normalized;
}

export function assessTransportSecurity(
  apiUrl: string,
  isDev: boolean = Boolean((globalThis as { __DEV__?: boolean }).__DEV__),
): TransportSecurityAssessment {
  const normalized = apiUrl.trim().replace(/\/+$/, '');
  const isHttps = normalized.toLowerCase().startsWith('https://');

  if (isHttps) {
    return {
      isHttps: true,
      apiOrigin: normalized,
      riskLevel: 'LOW',
      label: 'Kết nối mã hóa HTTPS / TLS',
      note: `Đang kết nối an toàn tới ${normalized}. Bản phát hành hỗ trợ SSL Public Key Pinning (SPKI SHA-256).`,
    };
  }

  return {
    isHttps: false,
    apiOrigin: normalized,
    riskLevel: 'ELEVATED',
    label: isDev ? 'Đường truyền HTTP nội bộ (Chế độ Dev)' : 'Cảnh báo kết nối HTTP không mã hóa',
    note: `Đang dùng ${normalized} cho kiểm thử mạng LAN cục bộ. Khi phát hành Production bắt buộc dùng HTTPS / TLS 1.3 + Certificate Pinning.`,
  };
}

/**
 * Validates whether a candidate string is a properly formatted Base64-encoded SHA-256 SPKI pin
 * (standard 44-char padded Base64 representing 32 raw bytes).
 */
export function isValidSpkiSha256Pin(pin: string): boolean {
  const trimmed = pin.trim();
  return /^[A-Za-z0-9+/]{43}=$/.test(trimmed);
}
