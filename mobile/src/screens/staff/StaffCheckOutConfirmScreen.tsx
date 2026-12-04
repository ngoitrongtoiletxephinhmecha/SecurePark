import { zodResolver } from '@hookform/resolvers/zod';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react-native';
import React, { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { StyleSheet, Text, View } from 'react-native';
import { z } from 'zod';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { StatusBadge } from '../../components/StatusBadge';
import { StaffStackParamList } from '../../navigation/types';
import { parkingApi } from '../../services/endpoints';
import { colors, elevation, gradients, radius, spacing } from '../../theme/tokens';
import { extractApiError, formatUtcToLocal, formatVehicleTypeLabel } from '../../utils/formatters';

const checkOutSchema = z.object({
  observedLicensePlate: z
    .string()
    .trim()
    .min(4, 'Nhập ít nhất 4 ký tự biển số quan sát được')
    .max(32, 'Biển số tối đa 32 ký tự'),
});

type CheckOutFormValues = z.infer<typeof checkOutSchema>;
type Props = NativeStackScreenProps<StaffStackParamList, 'CheckOutConfirm'>;

export function StaffCheckOutConfirmScreen({ navigation, route }: Props) {
  const { qrToken, verification } = route.params;
  const queryClient = useQueryClient();

  const [pendingPlate, setPendingPlate] = useState<string | null>(null);
  const [serverError, setServerError] = useState<{ label: string; message: string } | null>(null);
  const [submittingLock, setSubmittingLock] = useState(false);
  const [completedMessage, setCompletedMessage] = useState<string | null>(null);

  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<CheckOutFormValues>({
    resolver: zodResolver(checkOutSchema),
    defaultValues: { observedLicensePlate: '' },
  });

  const executeCheckOut = async (observedLicensePlate: string) => {
    if (submittingLock) {
      return;
    }
    setSubmittingLock(true);
    setPendingPlate(null);
    setServerError(null);

    try {
      const completed = await parkingApi.checkOut(qrToken, observedLicensePlate);
      await queryClient.invalidateQueries({ queryKey: ['parking'] });
      setCompletedMessage(
        `Lượt gửi xe ${completed.licensePlateAtCheckIn} đã xác nhận ra cổng lúc ${formatUtcToLocal(completed.checkOutAt)}.`,
      );
    } catch (err) {
      const parsed = extractApiError(err);

      // Recovery on lost response / network interruption: reload authoritative server state.
      if (parsed.isNetworkError) {
        try {
          const latestSession = await parkingApi.getById(verification.sessionId);
          if (latestSession.status === 'COMPLETED') {
            await queryClient.invalidateQueries({ queryKey: ['parking'] });
            setCompletedMessage(
              'Kết nối bị gián đoạn nhưng máy chủ đã hoàn tất check-out cho lượt gửi này.',
            );
            return;
          }
          setServerError({
            label: 'MẤT PHẢN HỒI MẠNG',
            message:
              'Mất phản hồi mạng và lượt gửi vẫn đang ở trạng thái PARKING. Bạn có thể kiểm tra lại và xác nhận tiếp.',
          });
          return;
        } catch {
          setServerError({
            label: 'LỖI KẾT NỐI',
            message:
              'Mất kết nối mạng và chưa thể tải lại trạng thái lượt gửi từ máy chủ. Kiểm tra mạng trước khi thử lại.',
          });
          return;
        }
      }

      const errorLabel =
        parsed.code === 'LICENSE_PLATE_MISMATCH'
          ? 'SAI BIỂN SỐ'
          : parsed.code === 'QR_EXPIRED'
            ? 'MÃ HẾT HẠN'
            : parsed.code === 'QR_ALREADY_USED'
              ? 'MÃ ĐÃ DÙNG'
              : 'CHECK-OUT THẤT BẠI';

      setServerError({
        label: errorLabel,
        message: parsed.message,
      });
    } finally {
      setSubmittingLock(false);
    }
  };

  const onSubmit = (values: CheckOutFormValues) => {
    if (submittingLock) {
      return;
    }
    setPendingPlate(values.observedLicensePlate.trim().toUpperCase());
  };

  return (
    <ScreenContainer>
      <PageHeader
        brandLabel="Cổng ra"
        title="Đối chiếu & Xác nhận xe ra"
        subtitle="Kiểm tra biển số hệ thống trước khi cho xe rời bãi"
      />

      <LinearGradient
        colors={gradients.ticketNavy}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.ticketCard, elevation.floating]}
      >
        <View style={styles.rowBetween}>
          <View style={styles.ticketBadgeRow}>
            <ShieldCheck size={18} color="#93C5FD" />
            <Text style={styles.ticketEyebrow}>KẾT QUẢ XÁC MINH QR</Text>
          </View>
          <StatusBadge label="QR HỢP LỆ" tone="success" />
        </View>

        <Text style={styles.recordedLabel}>Biển số ghi nhận lúc vào</Text>
        <LicensePlateBadge
          plate={verification.licensePlateAtCheckIn}
          size="lg"
          tone="dark"
        />

        <View style={styles.ticketDivider} />

        <Text style={styles.ticketMeta}>
          Phương tiện: {formatVehicleTypeLabel(verification.vehicle.vehicleType)}
          {verification.vehicle.brand ? ` · ${verification.vehicle.brand}` : ''}
          {verification.vehicle.color ? ` · ${verification.vehicle.color}` : ''}
        </Text>
        <Text style={styles.ticketMeta}>Giờ vào: {formatUtcToLocal(verification.checkInAt)}</Text>
        <Text style={styles.ticketMetaSub}>Mã lượt: {verification.sessionId.slice(0, 8)}…</Text>
      </LinearGradient>

      {completedMessage ? (
        <View style={styles.successCard}>
          <View style={styles.successHeader}>
            <CheckCircle2 size={22} color={colors.success} />
            <Text style={styles.successTitle}>Xác nhận xe ra thành công</Text>
          </View>
          <Text style={styles.successText}>{completedMessage}</Text>
          <AppButton
            title="Hoàn tất · Quay về màn hình quét"
            onPress={() => navigation.popToTop()}
          />
        </View>
      ) : (
        <View style={styles.formCard}>
          <Text style={styles.stepTitle}>Bước 2 · Đối chiếu thực tế</Text>
          <Text style={styles.stepHint}>
            Quan sát biển số xe đang đứng tại cổng và nhập chính xác vào ô bên dưới.
          </Text>

          {serverError ? (
            <View style={styles.errorBox}>
              <View style={styles.errorHeader}>
                <AlertCircle size={16} color={colors.error} />
                <StatusBadge label={serverError.label} tone="error" />
              </View>
              <Text style={styles.errorText}>{serverError.message}</Text>
            </View>
          ) : null}

          <Controller
            control={control}
            name="observedLicensePlate"
            render={({ field: { onChange, onBlur, value } }) => (
              <AppInput
                label="Biển số quan sát thực tế tại cổng"
                placeholder="VD: 59A1-123.45"
                autoCapitalize="characters"
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                error={errors.observedLicensePlate?.message}
              />
            )}
          />

          <AppButton
            title={submittingLock ? 'Đang xác nhận xe ra...' : 'Xác nhận xe ra'}
            onPress={handleSubmit(onSubmit)}
            loading={submittingLock}
            disabled={submittingLock}
            icon={<CheckCircle2 size={18} color="#FFFFFF" />}
          />
        </View>
      )}

      <ConfirmDialog
        visible={Boolean(pendingPlate)}
        title="Xác nhận cho xe ra cổng"
        message={`So khớp biển số lúc vào (${verification.licensePlateAtCheckIn}) với biển số quan sát thực tế:`}
        detailBadge={pendingPlate ?? undefined}
        confirmLabel="Xác nhận xe ra"
        cancelLabel="Kiểm tra lại"
        loading={submittingLock}
        onCancel={() => setPendingPlate(null)}
        onConfirm={() => {
          if (pendingPlate) {
            void executeCheckOut(pendingPlate);
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  ticketCard: {
    backgroundColor: colors.navy,
    borderRadius: radius.primaryCard,
    padding: spacing.lg,
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  ticketBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ticketEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#93C5FD',
    letterSpacing: 0.7,
  },
  recordedLabel: {
    fontSize: 13,
    color: colors.navyTextMuted,
  },
  plateRecorded: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 1.5,
  },
  ticketDivider: {
    height: 1,
    backgroundColor: colors.navyMuted,
    marginVertical: spacing.xs,
  },
  ticketMeta: {
    fontSize: 14,
    color: colors.white,
  },
  ticketMetaSub: {
    fontSize: 12,
    color: colors.navyTextMuted,
  },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  stepTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  stepHint: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.xs,
    lineHeight: 19,
  },
  errorBox: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: spacing.md,
    gap: spacing.xs,
    marginBottom: spacing.xs,
  },
  errorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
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
