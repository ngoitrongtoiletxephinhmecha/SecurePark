import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { CustomerStackParamList } from '../../navigation/types';
import { usersApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự').max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((val) => !val || /^\+?[0-9]{8,15}$/.test(val), 'Số điện thoại 8–15 chữ số'),
});

type ProfileFormValues = z.infer<typeof profileSchema>;
type Props = NativeStackScreenProps<CustomerStackParamList, 'EditProfile'>;

export function EditProfileScreen({ navigation }: Props) {
  const { user, refreshUserProfile } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      phone: user?.phone ?? '',
    },
  });

  const onSubmit = async (values: ProfileFormValues) => {
    setServerError(null);
    try {
      await usersApi.updateMe({
        fullName: values.fullName,
        phone: values.phone ? values.phone : null,
      });
      await refreshUserProfile();
      if (Platform.OS === 'web') {
        window.alert('Đã cập nhật thông tin hồ sơ.');
        navigation.goBack();
      } else {
        Alert.alert('Thành công', 'Đã cập nhật thông tin hồ sơ.', [
          { text: 'OK', onPress: () => navigation.goBack() },
        ]);
      }
    } catch (err) {
      setServerError(extractApiError(err).message);
    }
  };

  return (
    <ScreenContainer includeBottomInset>
      {serverError ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{serverError}</Text>
        </View>
      ) : null}

      <View style={[styles.card, elevation.card]}>
        <Text style={styles.emailReadOnly}>Email tài khoản: {user?.email}</Text>

        <Controller
          control={control}
          name="fullName"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Họ và tên"
              value={value}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.fullName?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="phone"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Số điện thoại"
              keyboardType="phone-pad"
              placeholder="+84901234567"
              helperText="Số điện thoại được mã hóa AES-256-GCM tại máy chủ."
              value={value ?? ''}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.phone?.message}
            />
          )}
        />

        <AppButton
          title="Lưu thay đổi"
          onPress={handleSubmit(onSubmit)}
          loading={isSubmitting}
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
  },
  emailReadOnly: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
    marginBottom: spacing.md,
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
