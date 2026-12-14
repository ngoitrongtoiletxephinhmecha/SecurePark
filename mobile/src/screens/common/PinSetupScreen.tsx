import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ShieldCheck } from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { CustomerStackParamList } from '../../navigation/types';
import { authenticateWithBiometrics, getBiometricCapability } from '../../security/biometrics';
import { usePreventScreenCapture } from '../../security/deviceSecurity';
import { colors, elevation, radius, spacing } from '../../theme/tokens';

type Props = NativeStackScreenProps<CustomerStackParamList, 'PinSetup'>;

export function PinSetupScreen({ navigation }: Props) {
  usePreventScreenCapture('pin-setup');
  const { pinRecord, setupPin, verifyPin } = useAuth();
  const isChanging = Boolean(pinRecord);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState('Sinh trắc học');
  const [enableBiometrics, setEnableBiometrics] = useState(pinRecord?.biometricEnabled ?? false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const cap = await getBiometricCapability();
      if (mounted) {
        setBiometricAvailable(cap.available);
        setBiometricLabel(cap.label);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleSave = async () => {
    setErrorMsg(null);
    if (isChanging) {
      if (!/^\d{6}$/.test(currentPin)) {
        setErrorMsg('Vui lòng nhập mã PIN hiện tại (6 chữ số).');
        return;
      }
      const check = await verifyPin(currentPin);
      if (!check.success) {
        if (check.lockedOut) {
          setErrorMsg(`Đã khóa tạm ${check.remainingCooldownSeconds}s do nhập sai nhiều lần.`);
        } else {
          setErrorMsg(`Mã PIN hiện tại không đúng (còn ${check.remainingAttempts} lần).`);
        }
        return;
      }
    }

    if (!/^\d{6}$/.test(newPin)) {
      setErrorMsg('Mã PIN mới phải gồm đúng 6 chữ số.');
      return;
    }

    if (newPin !== confirmPin) {
      setErrorMsg('Xác nhận mã PIN không khớp.');
      return;
    }

    setSaving(true);
    try {
      let finalBiometrics = enableBiometrics && biometricAvailable;
      if (finalBiometrics && !pinRecord?.biometricEnabled) {
        const bioRes = await authenticateWithBiometrics('Xác nhận bật mở khóa sinh trắc học');
        if (!bioRes.success) {
          finalBiometrics = false;
          setEnableBiometrics(false);
        }
      }

      await setupPin(newPin, finalBiometrics);
      const msg = isChanging ? 'Đã cập nhật mã PIN bảo vệ.' : 'Đã thiết lập mã PIN bảo vệ.';
      if (Platform.OS === 'web') {
        window.alert(msg);
        navigation.goBack();
      } else {
        Alert.alert('Thành công', msg, [{ text: 'OK', onPress: () => navigation.goBack() }]);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu mã PIN.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer includeBottomInset>
      <View style={styles.infoBanner}>
        <ShieldCheck size={20} color={colors.primary} />
        <Text style={styles.infoText}>
          Mã PIN được băm bằng PBKDF2-HMAC-SHA256 (salt ngẫu nhiên) và lưu trong SecureStore.
        </Text>
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      <View style={[styles.card, elevation.card]}>
        {isChanging ? (
          <View style={styles.field}>
            <Text style={styles.label}>Mã PIN hiện tại</Text>
            <TextInput
              value={currentPin}
              onChangeText={(t) => setCurrentPin(t.replace(/[^0-9]/g, '').slice(0, 6))}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={6}
              placeholder="••••••"
              placeholderTextColor={colors.textSubtle}
              style={styles.pinInput}
            />
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Mã PIN mới (6 chữ số)</Text>
          <TextInput
            value={newPin}
            onChangeText={(t) => setNewPin(t.replace(/[^0-9]/g, '').slice(0, 6))}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="••••••"
            placeholderTextColor={colors.textSubtle}
            style={styles.pinInput}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Nhập lại mã PIN mới</Text>
          <TextInput
            value={confirmPin}
            onChangeText={(t) => setConfirmPin(t.replace(/[^0-9]/g, '').slice(0, 6))}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
            placeholder="••••••"
            placeholderTextColor={colors.textSubtle}
            style={styles.pinInput}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchTextWrap}>
            <Text style={styles.label}>Bật {biometricLabel}</Text>
            <Text style={styles.helper}>
              {biometricAvailable
                ? 'Dùng sinh trắc học để mở khóa nhanh, PIN luôn là phương án dự phòng.'
                : 'Thiết bị chưa bật hoặc không hỗ trợ sinh trắc học.'}
            </Text>
          </View>
          <Switch
            value={enableBiometrics && biometricAvailable}
            onValueChange={setEnableBiometrics}
            disabled={!biometricAvailable}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        <AppButton
          title={isChanging ? 'Cập nhật mã PIN' : 'Lưu mã PIN'}
          onPress={() => void handleSave()}
          loading={saving}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    padding: spacing.md,
    borderRadius: radius.secondaryCard,
    marginBottom: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '500',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
  },
  field: {
    marginBottom: spacing.md,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  pinInput: {
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.button,
    textAlign: 'center',
    fontSize: 22,
    letterSpacing: 10,
    color: colors.text,
    backgroundColor: colors.background,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: spacing.md,
    gap: spacing.md,
  },
  switchTextWrap: {
    flex: 1,
  },
  helper: {
    fontSize: 12,
    color: colors.textMuted,
  },
  errorBox: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.button,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
  },
});
