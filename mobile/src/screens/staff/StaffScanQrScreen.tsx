import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps, useIsFocused } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';
import { AlertCircle, CameraOff, QrCode, RefreshCw, Settings } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import { AppButton } from '../../components/AppButton';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { StatusBadge } from '../../components/StatusBadge';
import { StaffStackParamList, StaffTabParamList } from '../../navigation/types';
import { qrApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

type Props = CompositeScreenProps<
  BottomTabScreenProps<StaffTabParamList, 'ScanQr'>,
  NativeStackScreenProps<StaffStackParamList>
>;

interface QrErrorState {
  code?: string;
  badgeLabel: string;
  message: string;
}

function mapQrError(err: unknown): QrErrorState {
  const parsed = extractApiError(err);
  switch (parsed.code) {
    case 'QR_EXPIRED':
      return {
        code: parsed.code,
        badgeLabel: 'MÃ HẾT HẠN',
        message: 'Mã QR đã hết hạn. Yêu cầu khách hàng làm mới mã trên màn hình vé QR.',
      };
    case 'QR_ALREADY_USED':
      return {
        code: parsed.code,
        badgeLabel: 'MÃ ĐÃ DÙNG',
        message: 'Mã QR này đã được sử dụng cho lượt ra cổng trước đó.',
      };
    case 'QR_REVOKED':
      return {
        code: parsed.code,
        badgeLabel: 'MÃ ĐÃ THU HỒI',
        message: 'Mã QR cũ đã bị thu hồi khi khách tạo mã mới. Yêu cầu khách đưa mã mới nhất.',
      };
    case 'QR_INVALID':
      return {
        code: parsed.code,
        badgeLabel: 'MÃ KHÔNG HỢP LỆ',
        message: parsed.message,
      };
    default:
      return {
        code: parsed.code,
        badgeLabel: parsed.isNetworkError ? 'LỖI MẠNG' : 'XÁC MINH THẤT BẠI',
        message: parsed.message,
      };
  }
}

export function StaffScanQrScreen({ navigation }: Props) {
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();

  const [verifying, setVerifying] = useState(false);
  const [scanLocked, setScanLocked] = useState(false);
  const [errorState, setErrorState] = useState<QrErrorState | null>(null);
  const [manualToken, setManualToken] = useState('');
  const scanLockRef = useRef(false);
  const laserAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isFocused || scanLocked || !permission?.granted) {
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(laserAnim, {
          toValue: 1,
          duration: 1800,
          useNativeDriver: true,
        }),
        Animated.timing(laserAnim, {
          toValue: 0,
          duration: 1800,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isFocused, scanLocked, permission?.granted, laserAnim]);

  const verifyScannedToken = useCallback(
    async (rawToken: string) => {
      const cleaned = rawToken.trim();
      if (!cleaned || scanLockRef.current) {
        return;
      }

      scanLockRef.current = true;
      setScanLocked(true);
      setVerifying(true);
      setErrorState(null);

      if (Platform.OS !== 'web') {
        Vibration.vibrate(40);
      }

      try {
        const verification = await qrApi.verifyExit(cleaned);
        navigation.navigate('CheckOutConfirm', {
          qrToken: cleaned,
          verification,
        });
      } catch (err) {
        setErrorState(mapQrError(err));
      } finally {
        setVerifying(false);
      }
    },
    [navigation],
  );

  const handleBarCodeScanned = (result: BarcodeScanningResult) => {
    if (scanLockRef.current || verifying) {
      return;
    }
    void verifyScannedToken(result.data);
  };

  const resetScanner = () => {
    scanLockRef.current = false;
    setScanLocked(false);
    setErrorState(null);
  };

  const laserTranslateY = laserAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [12, 198],
  });

  return (
    <ScreenContainer>
      <PageHeader
        brandLabel="Cổng ra"
        title="Quét QR xác nhận ra"
        subtitle="Đưa mã QR trên điện thoại khách hàng vào khung ngắm"
      />

      {!permission ? (
        <View style={[styles.stateCard, elevation.card]}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.meta}>Đang kiểm tra quyền camera...</Text>
        </View>
      ) : !permission.granted ? (
        <View style={[styles.permissionCard, elevation.card]}>
          <View style={styles.permissionHeader}>
            <View style={styles.warnIconBox}>
              <CameraOff size={22} color={colors.warning} />
            </View>
            <View style={styles.permissionTitleWrap}>
              <Text style={styles.permTitle}>Chưa có quyền Camera</Text>
              <StatusBadge label="CẦN CẤP QUYỀN" tone="warning" />
            </View>
          </View>
          <Text style={styles.meta}>
            Ứng dụng cần quyền truy cập camera để quét vé QR lấy xe tại cổng ra.
          </Text>
          {permission.canAskAgain ? (
            <AppButton title="Cấp quyền Camera" onPress={() => void requestPermission()} />
          ) : (
            <AppButton
              title="Mở Cài đặt thiết bị"
              variant="outline"
              onPress={() => void Linking.openSettings()}
              icon={<Settings size={18} color={colors.primary} />}
            />
          )}
        </View>
      ) : isFocused ? (
        <View style={styles.scannerSection}>
          <View style={[styles.cameraContainer, elevation.floating]}>
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={scanLocked ? undefined : handleBarCodeScanned}
            />
            <View style={styles.viewfinderWrap} pointerEvents="none">
              <View style={styles.viewfinder}>
                <View style={[styles.corner, styles.cornerTL]} />
                <View style={[styles.corner, styles.cornerTR]} />
                <View style={[styles.corner, styles.cornerBL]} />
                <View style={[styles.corner, styles.cornerBR]} />
                {!scanLocked ? (
                  <Animated.View
                    style={[
                      styles.laserLine,
                      { transform: [{ translateY: laserTranslateY }] },
                    ]}
                  />
                ) : null}
              </View>
            </View>
            {verifying ? (
              <View style={styles.verifyingOverlay}>
                <ActivityIndicator size="large" color="#FFFFFF" />
                <Text style={styles.verifyingText}>Đang xác minh mã QR...</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.oneLineGuide} numberOfLines={1}>
            Đặt mã QR vào giữa khung ngắm để tự động kiểm tra
          </Text>
        </View>
      ) : null}

      {errorState ? (
        <View style={styles.errorCard}>
          <View style={styles.errorHeader}>
            <View style={styles.errorTitleRow}>
              <AlertCircle size={18} color={colors.error} />
              <Text style={styles.errorTitle}>Xác minh QR thất bại</Text>
            </View>
            <StatusBadge label={errorState.badgeLabel} tone="error" />
          </View>
          <Text style={styles.errorText}>{errorState.message}</Text>
          <AppButton
            title="Quét lại mã QR"
            onPress={resetScanner}
            variant="outline"
            icon={<RefreshCw size={16} color={colors.primary} />}
          />
        </View>
      ) : scanLocked && !verifying ? (
        <View style={[styles.lockedBanner, elevation.card]}>
          <Text style={styles.lockedText}>
            Bộ quét đã tạm khóa sau khi đọc mã để tránh quét lặp.
          </Text>
          <AppButton
            title="Sẵn sàng quét lượt tiếp theo"
            onPress={resetScanner}
            variant="secondary"
            icon={<RefreshCw size={16} color={colors.primaryDark} />}
          />
        </View>
      ) : null}

      <View style={[styles.manualCard, elevation.card]}>
        <Text style={styles.manualTitle}>Nhập mã QR dự phòng</Text>
        <Text style={styles.manualHint}>
          Dùng khi thiết bị giả lập hoặc camera bị hạn chế quyền.
        </Text>
        <TextInput
          value={manualToken}
          onChangeText={setManualToken}
          placeholder="Dán mã QR token..."
          placeholderTextColor={colors.textSubtle}
          autoCapitalize="none"
          style={styles.manualInput}
          accessibilityLabel="Nhập mã QR dự phòng"
        />
        <AppButton
          title={verifying ? 'Đang xác minh...' : 'Xác minh mã QR'}
          variant="secondary"
          loading={verifying}
          disabled={verifying || manualToken.trim().length < 16}
          onPress={() => {
            scanLockRef.current = false;
            setScanLocked(false);
            void verifyScannedToken(manualToken);
          }}
          icon={<QrCode size={18} color={colors.primaryDark} />}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  stateCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  permissionCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  permissionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  warnIconBox: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionTitleWrap: {
    flex: 1,
    gap: 4,
    alignItems: 'flex-start',
  },
  permTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  meta: {
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
  },
  scannerSection: {
    marginBottom: spacing.lg,
    gap: spacing.sm,
  },
  cameraContainer: {
    height: 310,
    borderRadius: radius.primaryCard,
    overflow: 'hidden',
    backgroundColor: colors.navy,
    position: 'relative',
  },
  camera: {
    flex: 1,
  },
  viewfinderWrap: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewfinder: {
    width: 220,
    height: 220,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(16, 32, 60, 0.14)',
    position: 'relative',
    overflow: 'hidden',
  },
  laserLine: {
    position: 'absolute',
    left: 12,
    right: 12,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#60A5FA',
  },
  corner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: '#93C5FD',
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: radius.md,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: radius.md,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: radius.md,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: radius.md,
  },
  verifyingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(11, 23, 46, 0.78)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  verifyingText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  oneLineGuide: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  errorCard: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  errorTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.error,
  },
  errorText: {
    fontSize: 14,
    color: colors.error,
    lineHeight: 20,
  },
  lockedBanner: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  lockedText: {
    fontSize: 13,
    color: colors.textMuted,
  },
  manualCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  manualTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  manualHint: {
    fontSize: 13,
    color: colors.textMuted,
  },
  manualInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surfaceMuted,
    color: colors.text,
    fontSize: 14,
  },
});
