import { useNavigation } from '@react-navigation/native';
import { CheckCircle2, Circle, KeyRound } from 'lucide-react-native';
import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import {
  evaluatePasswordRules,
  STRONG_PASSWORD_MESSAGE,
  STRONG_PASSWORD_REGEX,
} from '../../security/passwordPolicy';
import { authApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

export function ChangePasswordScreen() {
  const navigation = useNavigation();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const rules = evaluatePasswordRules(newPassword);

  const handleSubmit = async () => {
    setErrorMsg(null);
    if (!currentPassword) {
      setErrorMsg('Vui lòng nhập mật khẩu hiện tại.');
      return;
    }
    if (!STRONG_PASSWORD_REGEX.test(newPassword)) {
      setErrorMsg(STRONG_PASSWORD_MESSAGE);
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp với mật khẩu mới.');
      return;
    }

    setBusy(true);
    try {
      const res = await authApi.changePassword({
        currentPassword,
        newPassword,
      });
      const detail =
        res.revokedOtherSessionsCount > 0
          ? `Đã cập nhật mật khẩu mới và tự động đăng xuất ${res.revokedOtherSessionsCount} phiên đăng nhập trên thiết bị khác.`
          : 'Đã cập nhật mật khẩu mới bằng băm Argon2id.';

      if (Platform.OS === 'web') {
        window.alert(detail);
        navigation.goBack();
      } else {
        Alert.alert('Đổi mật khẩu thành công', detail, [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      }
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenContainer includeBottomInset>
      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      <View style={[styles.card, elevation.card]}>
        <View style={styles.headerRow}>
          <View style={styles.iconBox}>
            <KeyRound size={20} color={colors.primary} />
          </View>
          <View style={styles.headerBody}>
            <Text style={styles.title}>Đổi mật khẩu chủ động</Text>
            <Text style={styles.subtitle}>
              Sau khi đổi mật khẩu, mọi phiên đăng nhập trên thiết bị khác sẽ tự động bị thu hồi.
            </Text>
          </View>
        </View>

        <AppInput
          label="Mật khẩu hiện tại"
          placeholder="Nhập mật khẩu đang dùng"
          isPassword
          autoCapitalize="none"
          value={currentPassword}
          onChangeText={setCurrentPassword}
        />

        <AppInput
          label="Mật khẩu mới"
          placeholder="Ví dụ: NewPark#2026"
          isPassword
          autoCapitalize="none"
          value={newPassword}
          onChangeText={setNewPassword}
        />

        <View style={styles.rulesBox}>
          <Text style={styles.rulesHeading}>Yêu cầu độ mạnh mật khẩu:</Text>
          {rules.map((r) => (
            <View key={r.key} style={styles.ruleRow}>
              {r.passed ? (
                <CheckCircle2 size={15} color={colors.success} />
              ) : (
                <Circle size={15} color={colors.textSubtle} />
              )}
              <Text style={[styles.ruleText, r.passed && styles.ruleTextPassed]}>{r.label}</Text>
            </View>
          ))}
        </View>

        <AppInput
          label="Xác nhận mật khẩu mới"
          placeholder="Nhập lại mật khẩu mới"
          isPassword
          autoCapitalize="none"
          value={confirmPassword}
          onChangeText={setConfirmPassword}
        />

        <AppButton
          title={busy ? 'Đang cập nhật...' : 'Cập nhật mật khẩu'}
          onPress={() => void handleSubmit()}
          loading={busy}
          disabled={busy || !currentPassword || !newPassword || !confirmPassword}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  errorBox: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBody: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
  rulesBox: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: 6,
  },
  rulesHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    marginBottom: 2,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ruleText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  ruleTextPassed: {
    color: colors.success,
    fontWeight: '700',
  },
});
