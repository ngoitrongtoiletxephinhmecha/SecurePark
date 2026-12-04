import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { Lock, LogIn, ShieldCheck } from 'lucide-react-native';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { AuthStackParamList } from '../../navigation/types';
import { colors, elevation, gradients, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

const loginSchema = z.object({
  email: z.string().trim().email('Email không hợp lệ'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu'),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type Props = NativeStackScreenProps<AuthStackParamList, 'Login'>;

export function LoginScreen({ navigation }: Props) {
  const { login, noticeMessage, clearNotice } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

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
      await login(values.email, values.password);
    } catch (err) {
      setServerError(extractApiError(err).message);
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
          <Text style={styles.trustText}>QR dùng 1 lần · Khóa PIN & Sinh trắc học</Text>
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
  },
  submitBtn: {
    marginTop: spacing.xs,
  },
  registerLink: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  registerPrompt: {
    fontSize: 14,
    color: colors.textMuted,
  },
  registerAccent: {
    color: colors.primary,
    fontWeight: '700',
  },
});
