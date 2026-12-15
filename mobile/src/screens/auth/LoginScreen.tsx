import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { KeyRound, Lock, LogIn, ShieldCheck } from 'lucide-react-native';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { AuthStackParamList } from '../../navigation/types';
import { colors, elevation, gradients, radius, spacing } from '../../theme/tokens';
import { MfaLoginChallenge } from '../../types/api';
import { extractApiError } from '../../utils/formatters';

const loginSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation }: Props) {
  const { login, completeMfaLogin, noticeMessage, clearNotice } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaLoginChallenge | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [verifyingMfa, setVerifyingMfa] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    clearNotice();
    try {
      const result = await login(values.email, values.password);
      if (result.mfaChallenge) {
        setMfaChallenge(result.mfaChallenge);
        setMfaCode('');
        setUseRecoveryCode(false);
      }
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  const onSubmitMfa = async () => {
    if (!mfaChallenge || !mfaCode.trim()) {
      return;
    }
    setVerifyingMfa(true);
    setServerError(null);
    try {
      await completeMfaLogin(mfaChallenge.challengeToken, mfaCode.trim());
    } catch (err) {
      const parsed = extractApiError(err);
      setServerError(parsed.message);
      if (parsed.code === 'MFA_CHALLENGE_EXPIRED') {
        setMfaChallenge(null);
        setMfaCode('');
      }
    } finally {
      setVerifyingMfa(false);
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
        <View style={styles.logoMark}>
          <ShieldCheck size={30} color={colors.white} />
        </View>
        <Text style={styles.brandTitle}>SecurePark</Text>
        <Text style={styles.brandSubtitle}>
          Hệ thống gửi & nhận xe bằng vé QR bảo mật cao
        </Text>
        <View style={styles.trustPill}>
          <Lock size={12} color="#93C5FD" />
          <Text style={styles.trustText}>2FA TOTP · QR dùng 1 lần · Khóa PIN & Sinh trắc học</Text>
        </View>
      </LinearGradient>

      {noticeMessage ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{noticeMessage}</Text>
        </View>
      ) : null}

      {serverError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{serverError}</Text>
        </View>
      ) : null}

      {mfaChallenge ? (
        <View style={[styles.card, elevation.card]}>
          <View style={styles.mfaBadgeRow}>
            <KeyRound size={18} color={colors.primary} />
            <Text style={styles.mfaBadgeText}>Xác thực 2 bước (2FA)</Text>
          </View>
          <Text style={styles.cardHeading}>
            {useRecoveryCode ? 'Nhập mã khôi phục dự phòng' : 'Nhập mã xác thực 6 chữ số'}
          </Text>
          <Text style={styles.cardSubheading}>
            {useRecoveryCode
              ? `Nhập 1 trong 8 mã khôi phục dự phòng (định dạng XXXX-XXXX) của tài khoản ${mfaChallenge.email}.`
              : `Mở ứng dụng Google Authenticator / Microsoft Authenticator và nhập mã 6 số cho ${mfaChallenge.email}.`}
          </Text>

          <AppInput
            label={useRecoveryCode ? 'Mã khôi phục (XXXX-XXXX)' : 'Mã TOTP 6 chữ số'}
            placeholder={useRecoveryCode ? 'ABCD-2345' : '123456'}
            keyboardType={useRecoveryCode ? 'default' : 'number-pad'}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={useRecoveryCode ? 9 : 6}
            value={mfaCode}
            onChangeText={setMfaCode}
          />

          <AppButton
            title={verifyingMfa ? 'Đang xác minh...' : 'Xác nhận đăng nhập'}
            onPress={() => void onSubmitMfa()}
            loading={verifyingMfa}
            disabled={verifyingMfa || mfaCode.trim().length < 6}
            icon={<ShieldCheck size={18} color={colors.white} />}
            style={styles.submitBtn}
          />

          <TouchableOpacity
            style={styles.registerLink}
            disabled={verifyingMfa}
            onPress={() => {
              setUseRecoveryCode((prev) => !prev);
              setMfaCode('');
              setServerError(null);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.registerAccent}>
              {useRecoveryCode
                ? 'Dùng mã 6 số từ ứng dụng Authenticator'
                : 'Mất điện thoại? Dùng mã khôi phục'}
            </Text>
          </TouchableOpacity>

          <AppButton
            title="Quay lại đăng nhập tài khoản khác"
            variant="outline"
            disabled={verifyingMfa}
            onPress={() => {
              setMfaChallenge(null);
              setMfaCode('');
              setServerError(null);
            }}
          />
        </View>
      ) : (
        <View style={[styles.card, elevation.card]}>
          <Text style={styles.cardHeading}>Đăng nhập tài khoản</Text>
          <Text style={styles.cardSubheading}>
            Dành cho Cư dân, Nhân viên cổng và Quản trị viên
          </Text>

          <Controller
            control={control}
            name="email"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Email"
                placeholder="name@securepark.test"
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.email?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="password"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Mật khẩu"
                placeholder="Nhập mật khẩu"
                isPassword
                autoCapitalize="none"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.password?.message}
              />
            )}
          />

          <AppButton
            title={isSubmitting ? 'Đang xác thực...' : 'Đăng nhập'}
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
            disabled={isSubmitting}
            icon={<LogIn size={18} color={colors.white} />}
            style={styles.submitBtn}
          />

          <TouchableOpacity
            style={styles.forgotLink}
            onPress={() => {
              const msg =
                'Để đảm bảo an toàn nội bộ không phụ thuộc Email/SMS, vui lòng liên hệ Quản trị viên bãi xe (đối chiếu thông tin cư dân/nhân viên) để được cấp lại mật khẩu mới và thu hồi toàn bộ phiên cũ.';
              if (Platform.OS === 'web') {
                window.alert(msg);
              } else {
                Alert.alert('Hỗ trợ cấp lại mật khẩu', msg);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="Hướng dẫn khi quên mật khẩu"
          >
            <Text style={styles.forgotText}>Quên mật khẩu?</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.registerLink}
            onPress={() => navigation.navigate('Register')}
            accessibilityRole="button"
            accessibilityLabel="Chuyển sang trang đăng ký tài khoản cư dân"
          >
            <Text style={styles.registerPrompt}>
              Chưa có tài khoản cư dân?{' '}
              <Text style={styles.registerAccent}>Đăng ký ngay</Text>
            </Text>
          </TouchableOpacity>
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
    backgroundColor: 'rgba(59, 130, 246, 0.24)',
  },
  logoMark: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.35)',
  },
  brandTitle: {
    fontSize: 27,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.3,
  },
  brandSubtitle: {
    fontSize: 13,
    color: colors.navyTextMuted,
    marginTop: 4,
    textAlign: 'center',
  },
  trustPill: {
    marginTop: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  trustText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#DBEAFE',
  },
  noticeBox: {
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  noticeText: {
    color: colors.warning,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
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
  mfaBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: spacing.xs,
  },
  mfaBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  cardHeading: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.text,
  },
  cardSubheading: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 2,
    marginBottom: spacing.lg,
    lineHeight: 19,
  },
  submitBtn: {
    marginTop: spacing.xs,
  },
  forgotLink: {
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  forgotText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  registerLink: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  registerPrompt: {
    fontSize: 14,
    color: colors.textMuted,
  },
  registerAccent: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 14,
  },
});
