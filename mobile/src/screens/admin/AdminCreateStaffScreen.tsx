import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, UserPlus } from 'lucide-react-native';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { AdminStackParamList } from '../../navigation/types';
import {
  STRONG_PASSWORD_MESSAGE,
  STRONG_PASSWORD_REGEX,
} from '../../security/passwordPolicy';
import { usersApi } from '../../services/endpoints';
import { colors, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

const staffSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(120),
  email: z.string().trim().email('Email không hợp lệ'),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^\+?[0-9]{8,15}$/.test(val), 'Số điện thoại 8–15 chữ số'),
  password: z
    .string()
    .min(8, 'Mật khẩu tối thiểu 8 ký tự')
    .max(128)
    .regex(STRONG_PASSWORD_REGEX, STRONG_PASSWORD_MESSAGE),
});

type StaffFormValues = z.infer<typeof staffSchema>;
type Props = NativeStackScreenProps<AdminStackParamList, 'CreateStaff'>;

export function AdminCreateStaffScreen({ navigation }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const [createdEmail, setCreatedEmail] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<StaffFormValues>({
    resolver: zodResolver(staffSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '' },
  });

  const onSubmit = async (values: StaffFormValues) => {
    if (isSubmitting) {
      return;
    }
    setServerError(null);
    try {
      const created = await usersApi.createStaff({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
        phone: values.phone || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
      setCreatedEmail(created.email);
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  return (
    <ScreenContainer>
      <PageHeader
        brandLabel="Nhân sự"
        title="Tạo tài khoản nhân viên"
        subtitle="Cấp quyền STAFF cho nhân viên kiểm soát cổng bãi xe"
      />

      {createdEmail ? (
        <View style={styles.successCard}>
          <View style={styles.successHeader}>
            <CheckCircle2 size={22} color={colors.success} />
            <Text style={styles.successTitle}>Tạo tài khoản thành công</Text>
          </View>
          <Text style={styles.successText}>
            Đã tạo tài khoản STAFF cho email: {createdEmail}
          </Text>
          <AppButton title="Quay lại danh sách" onPress={() => navigation.goBack()} />
        </View>
      ) : (
        <View style={styles.card}>
          {serverError ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{serverError}</Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="fullName"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Họ và tên nhân viên"
                placeholder="Trần Văn Bảo Vệ"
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
                label="Email nhân viên"
                placeholder="staff2@securepark.test"
                autoCapitalize="none"
                keyboardType="email-address"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.email?.message}
              />
            )}
          />

          <Controller
            control={control}
            name="phone"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Số điện thoại (tùy chọn)"
                placeholder="+84901000099"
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
                label="Mật khẩu khởi tạo"
                placeholder="Ví dụ: StaffPass#2026"
                helperText="Gồm ≥ 8 ký tự, chữ hoa, chữ thường, số và ký tự đặc biệt. Nhân viên có thể tự đổi sau khi đăng nhập."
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
            title={isSubmitting ? 'Đang tạo tài khoản...' : 'Tạo tài khoản STAFF'}
            onPress={handleSubmit(onSubmit)}
            loading={isSubmitting}
            disabled={isSubmitting}
            icon={<UserPlus size={18} color="#FFFFFF" />}
          />
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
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
  },
  successCard: {
    backgroundColor: colors.successSoft,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    padding: spacing.lg,
    gap: spacing.md,
  },
  successHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  successTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.success,
  },
  successText: {
    fontSize: 14,
    color: colors.success,
    lineHeight: 20,
  },
});
