import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { CustomerStackParamList } from '../../navigation/types';
import { vehiclesApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { VehicleType } from '../../types/api';
import { extractApiError, formatVehicleTypeLabel } from '../../utils/formatters';

const VEHICLE_TYPES: VehicleType[] = ['MOTORBIKE', 'CAR', 'ELECTRIC_BIKE', 'BICYCLE', 'OTHER'];

const vehicleSchema = z.object({
  licensePlate: z
    .string()
    .trim()
    .min(4, 'Biển số tối thiểu 4 ký tự')
    .max(32)
    .regex(/^[a-zA-Z0-9\s.-]+$/, 'Chỉ cho phép chữ, số, dấu cách, chấm và gạch ngang'),
  vehicleType: z.enum(['MOTORBIKE', 'CAR', 'ELECTRIC_BIKE', 'BICYCLE', 'OTHER']),
  brand: z.string().trim().max(60).optional(),
  color: z.string().trim().max(40).optional(),
});

type VehicleFormValues = z.infer<typeof vehicleSchema>;
type Props = NativeStackScreenProps<CustomerStackParamList, 'VehicleForm'>;

export function VehicleFormScreen({ navigation, route }: Props) {
  const editing = route.params?.vehicle;
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VehicleFormValues>({
    resolver: zodResolver(vehicleSchema),
    defaultValues: {
      licensePlate: editing?.licensePlateRaw ?? '',
      vehicleType: editing?.vehicleType ?? 'MOTORBIKE',
      brand: editing?.brand ?? '',
      color: editing?.color ?? '',
    },
  });

  const onSubmit = async (values: VehicleFormValues) => {
    setServerError(null);
    try {
      if (editing) {
        await vehiclesApi.update(editing.id, {
          licensePlate: values.licensePlate,
          vehicleType: values.vehicleType,
          brand: values.brand ? values.brand : null,
          color: values.color ? values.color : null,
        });
      } else {
        await vehiclesApi.create({
          licensePlate: values.licensePlate,
          vehicleType: values.vehicleType,
          brand: values.brand || undefined,
          color: values.color || undefined,
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['vehicles'] });
      const msg = editing ? 'Đã cập nhật phương tiện.' : 'Đã đăng ký phương tiện.';
      if (Platform.OS === 'web') {
        window.alert(msg);
        navigation.goBack();
      } else {
        Alert.alert('Thành công', msg, [{ text: 'OK', onPress: () => navigation.goBack() }]);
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
        <Controller
          control={control}
          name="licensePlate"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Biển số xe"
              placeholder="59A1-12345"
              autoCapitalize="characters"
              value={value}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.licensePlate?.message}
            />
          )}
        />

        <Text style={styles.label}>Loại xe</Text>
        <Controller
          control={control}
          name="vehicleType"
          render={({ field: { onChange, value } }) => (
            <View style={styles.typeGrid}>
              {VEHICLE_TYPES.map((type) => {
                const selected = value === type;
                return (
                  <TouchableOpacity
                    key={type}
                    onPress={() => onChange(type)}
                    style={[styles.typeChip, selected && styles.typeChipSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.typeText, selected && styles.typeTextSelected]}>
                      {formatVehicleTypeLabel(type)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        />

        <Controller
          control={control}
          name="brand"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Hãng / Dòng xe (tùy chọn)"
              placeholder="Honda AirBlade"
              value={value ?? ''}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.brand?.message}
            />
          )}
        />

        <Controller
          control={control}
          name="color"
          render={({ field: { onChange, onBlur, value } }) => (
            <AppInput
              label="Màu sắc (tùy chọn)"
              placeholder="Đen"
              value={value ?? ''}
              onBlur={onBlur}
              onChangeText={onChange}
              error={errors.color?.message}
            />
          )}
        />

        <AppButton
          title={editing ? 'Lưu thay đổi' : 'Đăng ký phương tiện'}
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
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  typeChip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  typeChipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  typeText: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '600',
  },
  typeTextSelected: {
    color: colors.primaryDark,
    fontWeight: '700',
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
