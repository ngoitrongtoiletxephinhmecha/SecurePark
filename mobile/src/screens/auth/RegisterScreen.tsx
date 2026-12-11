import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { UserPlus } from 'lucide-react-native';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { HeroHeader } from '../../components/HeroHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { AuthStackParamList } from '../../navigation/types';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(120),
  email: z.string().trim().email('Email không hợp lệ'),
  roomCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,39}$/, 'Mã phòng không hợp lệ'),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^\+?[0-9]{8,15}$/.test(val), 'Số điện thoại gồm 8–15 chữ số'),
  password: z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(128),
});

type RegisterFormValues = z.infer<typeof registerSchema>;
type Props = NativeStackScreenProps<AuthStackParamList, 'Register'>;

export function RegisterScreen({ navigation }: Props) {
  const { register } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', roomCode: '', phone: '', password: '' },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      await register({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
        roomCode: values.roomCode,
        phone: values.phone ? values.phone : undefined,
      });
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  return (
    <ScreenContainer includeBottomInset>
      <HeroHeader
        brandLabel="SecurePark · Cư dân"
        title="Đăng ký tài khoản"
        subtitle="Xác minh email và chờ ban quản lý duyệt hồ sơ trước khi đăng ký xe"
      />

      {serverError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{serverError}</Text>
        </View>
      ) : null}

      <View style={[styles.card, elevation.card]}>
        <Controller
          control={control}
          name="fullName"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Họ và tên"
              placeholder="Nguyễn Văn A"
              value={value}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.fullName?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="email"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Email"
              placeholder="cudan@securepark.test"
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
          name="roomCode"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Mã phòng"
              placeholder="Ví dụ A101"
              autoCapitalize="characters"
              value={value}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.roomCode?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="phone"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Số điện thoại (tùy chọn)"
              placeholder="0901234567"
              keyboardType="phone-pad"
              value={value ?? ''}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.phone?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="password"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Mật khẩu"
              placeholder="Tối thiểu 8 ký tự"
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
          title={isSubmitting ? 'Đang tạo tài khoản...' : 'Tạo tài khoản'}
          onPress={handleSubmit(onSubmit)}
          loading={isSubmitting}
          disabled={isSubmitting}
          icon={<UserPlus size={18} color={colors.white} />}
          style={styles.submitBtn}
        />

        <TouchableOpacity
          style={styles.loginLink}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Quay lại trang đăng nhập"
        >
          <Text style={styles.loginPrompt}>
            Đã có tài khoản? <Text style={styles.loginAccent}>Đăng nhập</Text>
          </Text>
        </TouchableOpacity>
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
  submitBtn: {
    marginTop: spacing.xs,
  },
  loginLink: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
  },
  loginPrompt: {
    fontSize: 14,
    color: colors.textMuted,
  },
  loginAccent: {
    color: colors.primary,
    fontWeight: '700',
  },
});
