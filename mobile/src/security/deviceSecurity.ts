import { useFocusEffect } from '@react-navigation/native';
import * as ScreenCapture from 'expo-screen-capture';
import { useCallback } from 'react';
import { Platform } from 'react-native';

/**
 * Prevents OS screenshots and screen recordings while the sensitive screen is focused.
 */
export function usePreventScreenCapture(screenKey = 'secure-screen'): void {
  useFocusEffect(
    useCallback(() => {
      let active = true;
      if (Platform.OS !== 'web') {
        void ScreenCapture.preventScreenCaptureAsync(screenKey).catch(() => undefined);
      }

      return () => {
        if (active && Platform.OS !== 'web') {
          active = false;
          void ScreenCapture.allowScreenCaptureAsync(screenKey).catch(() => undefined);
        }
      };
    }, [screenKey]),
  );
}

export interface DeviceIntegrityReport {
  platform: string;
  isDevBuild: boolean;
  riskLevel: 'LOW' | 'ELEVATED';
  signals: string[];
  note: string;
}

/**
 * Collects lightweight client-side device posture signals.
 * Note: Client-side checks can be bypassed on compromised devices and only supplement
 * server-side session, RBAC, and Play Integrity / App Attest verification.
 */
export function assessDeviceIntegrity(): DeviceIntegrityReport {
  const signals: string[] = [];

  if (__DEV__) {
    signals.push('Ứng dụng đang chạy ở chế độ Development (__DEV__ = true)');
  }

  if (Platform.OS === 'android') {
    const constants = Platform.constants as Record<string, unknown> | undefined;
    const brand = String(constants?.Brand ?? '').toLowerCase();
    const model = String(constants?.Model ?? '').toLowerCase();
    const fingerprint = String(constants?.Fingerprint ?? '').toLowerCase();

    if (
      brand.includes('generic') ||
      model.includes('sdk') ||
      model.includes('emulator') ||
      fingerprint.includes('test-keys')
    ) {
      signals.push('Phát hiện môi trường giả lập hoặc test-keys ROM');
    }
  }

  return {
    platform: Platform.OS,
    isDevBuild: __DEV__,
    riskLevel: signals.length > 0 ? 'ELEVATED' : 'LOW',
    signals,
    note: 'Tín hiệu thiết bị phía client mang tính cảnh báo bổ trợ; quyền và trạng thái vé luôn được kiểm chứng tại server.',
  };
}
