import { LinearGradient } from 'expo-linear-gradient';
import { Fingerprint, Lock, LogOut, ShieldAlert } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, Vibration, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { authenticateWithBiometrics, getBiometricCapability } from '../../security/biometrics';
import { usePreventScreenCapture } from '../../security/deviceSecurity';
import { colors, elevation, gradients, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { getInitials } from '../../utils/formatters';

export function PinUnlockScreen() {
  usePreventScreenCapture('pin-unlock');
  const {
    user,
    pinRecord,
    pinStorageCorrupted,
    verifyPin,
    unlockWithBiometricsSuccess,
    handleForgotOrCorruptedPin,
  } = useAuth();

  const [pinInput, setPinInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [biometricLabel, setBiometricLabel] = useState<string | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    const updateCooldown = () => {
      if (pinRecord?.lockoutUntilMs && pinRecord.lockoutUntilMs > Date.now()) {
        setCooldownLeft(Math.ceil((pinRecord.lockoutUntilMs - Date.now()) / 1000));
      } else {
        setCooldownLeft(0);
      }
    };
    updateCooldown();
    const timer = setInterval(updateCooldown, 500);
    return () => clearInterval(timer);
  }, [pinRecord?.lockoutUntilMs]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      if (!pinRecord?.biometricEnabled) {
        return;
      }
      const cap = await getBiometricCapability();
      if (mounted && cap.available) {
        setBiometricLabel(cap.label);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [pinRecord?.biometricEnabled]);

  const onVerifyPin = async () => {
    if (!/^\d{6}$/.test(pinInput)) {
      setErrorMsg('Vui lòng nhập đủ 6 chữ số mã PIN.');
      return;
    }
    setVerifying(true);
    setErrorMsg(null);
    try {
      const result = await verifyPin(pinInput);
      setPinInput('');
      if (!result.success) {
        if (Platform.OS !== 'web') {
          Vibration.vibrate(80);
        }
        if (result.lockedOut) {
          setErrorMsg(
            `Nhập sai quá 5 lần. Vui lòng thử lại sau ${result.remainingCooldownSeconds} giây.`,
          );
        } else {
          setErrorMsg(`Mã PIN không đúng. Còn ${result.remainingAttempts} lần thử.`);
        }
      }
    } finally {
      setVerifying(false);
    }
  };

  const onBiometricUnlock = async () => {
    setErrorMsg(null);
    const res = await authenticateWithBiometrics('Mở khóa ứng dụng SecurePark');
    if (res.success) {
      await unlockWithBiometricsSuccess();
    } else if (res.error) {
      setErrorMsg(`${res.error} Vui lòng dùng mã PIN.`);
    }
  };

  return (
    <ScreenContainer includeBottomInset>
      <LinearGradient
        colors={gradients.heroNavy}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.heroCard, elevation.floating]}
      >
        <View style={styles.orbAccent} pointerEvents="none" />
        <View style={styles.avatarRing}>
          <Text style={styles.avatarText}>{getInitials(user?.fullName)}</Text>
          <View style={styles.lockMiniBadge}>
            <Lock size={12} color={colors.white} />
          </View>
        </View>
        <Text style={styles.title}>Ứng dụng đã khóa</Text>
        <Text style={styles.subtitle}>{user?.fullName ?? 'Người dùng'}</Text>
        <Text style={styles.emailText}>{user?.email}</Text>
      </LinearGradient>

      {pinStorageCorrupted ? (
        <View style={[styles.card, elevation.card]}>
          <View style={styles.corruptHeader}>
            <ShieldAlert size={22} color={colors.error} />
            <Text style={styles.corruptTitle}>Dữ liệu PIN không khả dụng</Text>
          </View>
          <Text style={styles.corruptText}>
            Dữ liệu khóa PIN cục bộ không hợp lệ hoặc đã bị mất. Vui lòng đăng nhập lại bằng mật khẩu để thiết lập PIN mới.
          </Text>
          <AppButton
            title="Đăng nhập lại"
            onPress={() => void handleForgotOrCorruptedPin()}
            variant="danger"
            icon={<LogOut size={18} color={colors.white} />}
          />
        </View>
      ) : (
        <View style={[styles.card, elevation.card]}>
          <Text style={styles.label}>Nhập mã PIN 6 chữ số để tiếp tục</Text>

          <View style={styles.dotsRow}>
            {Array.from({ length: 6 }).map((_, idx) => {
              const filled = idx < pinInput.length;
              return (
                <View
                  key={idx}
                  style={[
                    styles.pinDotBox,
                    filled && styles.pinDotBoxFilled,
                    errorMsg ? styles.pinDotBoxError : null,
                  ]}
                >
                  <View style={[styles.pinDot, filled && styles.pinDotFilled]} />
                </View>
              );
            })}
          </View>

          <TextInput
            value={pinInput}
            onChangeText={(text) => {
              setPinInput(text.replace(/[^0-9]/g, '').slice(0, 6));
              if (errorMsg) setErrorMsg(null);
            }}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            editable={cooldownLeft === 0}
            placeholder="Nhập 6 số PIN"
            placeholderTextColor={colors.textSubtle}
            style={[styles.pinInput, tabularNumsStyle, errorMsg ? styles.pinInputError : null]}
            accessibilityLabel="Nhập mã PIN 6 chữ số"
          />

          {cooldownLeft > 0 ? (
            <View style={styles.warnBox}>
              <Text style={[styles.warnText, tabularNumsStyle]}>
                Tạm khóa mở khóa trong {cooldownLeft} giây do nhập sai nhiều lần.
              </Text>
            </View>
          ) : null}

          {errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
            </View>
          ) : null}

          <AppButton
            title={cooldownLeft > 0 ? `Chờ ${cooldownLeft}s` : 'Mở khóa'}
            onPress={() => void onVerifyPin()}
            disabled={cooldownLeft > 0}
            loading={verifying}
          />

          {biometricLabel && cooldownLeft === 0 ? (
            <AppButton
              title={`Mở khóa bằng ${biometricLabel}`}
              onPress={() => void onBiometricUnlock()}
              variant="secondary"
              style={styles.secondaryBtn}
              icon={<Fingerprint size={18} color={colors.primaryDark} />}
            />
          ) : null}

          <AppButton
            title="Quên mã PIN? Đăng nhập lại"
            onPress={() => void handleForgotOrCorruptedPin()}
            variant="outline"
            style={styles.secondaryBtn}
            icon={<LogOut size={16} color={colors.primary} />}
          />
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    borderRadius: radius.primaryCard,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.gutter,
    alignItems: 'center',
    marginBottom: spacing.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  orbAccent: {
    position: 'absolute',
    top: -45,
    right: -35,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(59, 130, 246, 0.22)',
  },
  avatarRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1.5,
    borderColor: 'rgba(147, 197, 253, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    position: 'relative',
  },
  avatarText: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
  },
  lockMiniBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.white,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#DBEAFE',
    marginTop: 4,
  },
  emailText: {
    fontSize: 13,
    color: colors.navyTextMuted,
    marginTop: 2,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
    marginBottom: spacing.md,
  },
  pinDotBox: {
    width: 40,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDotBoxFilled: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  pinDotBoxError: {
    borderColor: colors.error,
  },
  pinDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#CBD5E1',
  },
  pinDotFilled: {
    backgroundColor: colors.primary,
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  pinInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    textAlign: 'center',
    fontSize: 18,
    letterSpacing: 8,
    color: colors.text,
    backgroundColor: colors.surfaceMuted,
    marginBottom: spacing.md,
  },
  pinInputError: {
    borderColor: colors.error,
  },
  warnBox: {
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  warnText: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  errorBox: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  secondaryBtn: {
    marginTop: spacing.sm,
  },
  corruptHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  corruptTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.error,
  },
  corruptText: {
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
});
