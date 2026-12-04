import * as LocalAuthentication from 'expo-local-authentication';

export interface BiometricCapability {
  available: boolean;
  enrolled: boolean;
  label: string;
}

export async function getBiometricCapability(): Promise<BiometricCapability> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const enrolled = await LocalAuthentication.isEnrolledAsync();
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();

    let label = 'Sinh trắc học';
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) {
      label = 'Nhận diện khuôn mặt';
    } else if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) {
      label = 'Vân tay';
    }

    return {
      available: hasHardware && enrolled,
      enrolled,
      label,
    };
  } catch {
    return { available: false, enrolled: false, label: 'Sinh trắc học' };
  }
}

export async function authenticateWithBiometrics(
  promptMessage = 'Xác thực để mở khóa SecurePark',
): Promise<{ success: boolean; error?: string }> {
  try {
    const capability = await getBiometricCapability();
    if (!capability.available) {
      return { success: false, error: 'Thiết bị chưa bật hoặc không hỗ trợ sinh trắc học.' };
    }

    const result = await LocalAuthentication.authenticateAsync({
      promptMessage,
      cancelLabel: 'Dùng mã PIN',
      disableDeviceFallback: true,
    });

    if (result.success) {
      return { success: true };
    }

    return {
      success: false,
      error: result.error === 'user_cancel' ? 'Đã hủy xác thực sinh trắc học.' : 'Xác thực thất bại.',
    };
  } catch {
    return { success: false, error: 'Không thể khởi chạy xác thực sinh trắc học.' };
  }
}
