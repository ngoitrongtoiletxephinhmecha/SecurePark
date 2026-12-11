import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Search } from 'lucide-react-native';
import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { parkingApi, vehiclesApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { ParkingSessionItem, StaffSearchVehicleItem } from '../../types/api';
import { extractApiError, formatUtcToLocal, formatVehicleTypeLabel } from '../../utils/formatters';

interface StepFeedback {
  type: 'success' | 'error';
  message: string;
  session?: ParkingSessionItem;
}

export function StaffCheckInScreen() {
  const queryClient = useQueryClient();
  const [plateInput, setPlateInput] = useState('');
  const [submittedPlate, setSubmittedPlate] = useState('');
  const [searchValidationError, setSearchValidationError] = useState<string | null>(null);
  const [selectedVehicle, setSelectedVehicle] = useState<StaffSearchVehicleItem | null>(null);
  const [stepFeedback, setStepFeedback] = useState<StepFeedback | null>(null);

  const searchQuery = useQuery({
    queryKey: ['vehicles', 'staff-search', submittedPlate],
    queryFn: () => vehiclesApi.searchByPlate(submittedPlate),
    enabled: submittedPlate.trim().length >= 2,
  });

  const checkInMutation = useMutation({
    mutationFn: (vehicleId: string) => parkingApi.checkIn(vehicleId),
    onSuccess: (session) => {
      void queryClient.invalidateQueries({ queryKey: ['parking'] });
      void queryClient.invalidateQueries({ queryKey: ['vehicles', 'staff-search'] });
      setStepFeedback({
        type: 'success',
        message: `Đã ghi nhận xe ${session.licensePlateAtCheckIn} vào bãi lúc ${formatUtcToLocal(session.checkInAt)}.`,
        session,
      });
    },
    onError: (err) => {
      setStepFeedback({
        type: 'error',
        message: extractApiError(err).message,
      });
    },
  });

  const handleSearch = () => {
    const cleaned = plateInput.trim();
    if (cleaned.length < 2) {
      setSearchValidationError('Nhập ít nhất 2 ký tự biển số để tìm kiếm.');
      return;
    }
    setSearchValidationError(null);
    setSelectedVehicle(null);
    setStepFeedback(null);
    setSubmittedPlate(cleaned);
  };

  const handleSelectVehicle = (vehicle: StaffSearchVehicleItem) => {
    if (checkInMutation.isPending) {
      return;
    }
    setSelectedVehicle(vehicle);
    setStepFeedback(null);
  };

  const handleConfirmCheckIn = () => {
    if (!selectedVehicle || checkInMutation.isPending) {
      return;
    }
    setStepFeedback(null);
    checkInMutation.mutate(selectedVehicle.id);
  };

  return (
    <ScreenContainer>
      <PageHeader
        brandLabel="Cổng vào"
        title="Xác nhận xe vào"
        subtitle="Tìm theo biển số, chọn xe khớp thực tế và xác nhận vào bãi"
      />

      <View style={styles.searchCard}>
        <View style={styles.searchRow}>
          <TextInput
            value={plateInput}
            onChangeText={(text) => {
              setPlateInput(text);
              if (searchValidationError) {
                setSearchValidationError(null);
              }
            }}
            placeholder="Nhập biển số (VD: 59B2)"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="characters"
            style={[
              styles.searchInput,
              searchValidationError ? styles.searchInputError : null,
            ]}
            onSubmitEditing={handleSearch}
            accessibilityLabel="Nhập biển số xe cần tìm"
          />
          <AppButton
            title="Tìm"
            onPress={handleSearch}
            icon={<Search size={18} color="#FFFFFF" />}
          />
        </View>
        {searchValidationError ? (
          <Text style={styles.fieldError}>{searchValidationError}</Text>
        ) : null}
      </View>

      {selectedVehicle ? (
        <View style={styles.confirmCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.confirmEyebrow}>ĐỐI CHIẾU TRƯỚC KHI XÁC NHẬN</Text>
            <StatusBadge
              label={
                stepFeedback?.type === 'success'
                  ? 'ĐÃ VÀO BÃI'
                  : checkInMutation.isPending
                    ? 'ĐANG XỬ LÝ'
                    : 'CHỜ XÁC NHẬN'
              }
              tone={
                stepFeedback?.type === 'success'
                  ? 'success'
                  : checkInMutation.isPending
                    ? 'primary'
                    : 'warning'
              }
            />
          </View>

          <LicensePlateBadge
            plate={selectedVehicle.licensePlateRaw}
            size="lg"
            style={styles.confirmPlateBadge}
          />
          <Text style={styles.confirmMeta}>
            {formatVehicleTypeLabel(selectedVehicle.vehicleType)}
            {selectedVehicle.brand ? ` · ${selectedVehicle.brand}` : ''}
            {selectedVehicle.color ? ` · ${selectedVehicle.color}` : ''}
          </Text>
          <Text style={styles.confirmOwner}>Chủ xe: {selectedVehicle.ownerName}</Text>

          {checkInMutation.isPending ? (
            <View style={styles.processingBanner}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.processingText}>
                Đang ghi nhận xe {selectedVehicle.licensePlateRaw} vào bãi...
              </Text>
            </View>
          ) : null}

          {stepFeedback?.type === 'success' ? (
            <View style={styles.successBanner}>
              <CheckCircle2 size={18} color={colors.success} />
              <Text style={styles.successText}>{stepFeedback.message}</Text>
            </View>
          ) : null}

          {stepFeedback?.type === 'error' ? (
            <View style={styles.errorBanner}>
              <AlertCircle size={18} color={colors.error} />
              <Text style={styles.errorText}>{stepFeedback.message}</Text>
            </View>
          ) : null}

          <View style={styles.confirmActions}>
            {stepFeedback?.type !== 'success' ? (
              <AppButton
                title={checkInMutation.isPending ? 'Đang xác nhận...' : 'Xác nhận xe vào'}
                onPress={handleConfirmCheckIn}
                loading={checkInMutation.isPending}
                disabled={checkInMutation.isPending}
                icon={<CheckCircle2 size={18} color="#FFFFFF" />}
              />
            ) : null}

            <AppButton
              title={stepFeedback?.type === 'success' ? 'Check-in lượt khác' : 'Chọn xe khác'}
              variant="outline"
              disabled={checkInMutation.isPending}
              onPress={() => {
                setSelectedVehicle(null);
                setStepFeedback(null);
              }}
            />
          </View>
        </View>
      ) : null}

      {submittedPlate.length < 2 ? (
        <EmptyView
          title="Nhập biển số để bắt đầu"
          description="Hệ thống chỉ hiển thị thông tin tối thiểu cần thiết để đối chiếu xe vào bãi."
        />
      ) : searchQuery.isLoading ? (
        <LoadingView message="Đang tìm kiếm phương tiện..." skeletonCount={3} />
      ) : searchQuery.isError ? (
        <ErrorView
          message={extractApiError(searchQuery.error).message}
          onRetry={() => void searchQuery.refetch()}
        />
      ) : (searchQuery.data?.length ?? 0) === 0 ? (
        <EmptyView
          title="Không tìm thấy xe"
          description={`Không có xe đang hoạt động khớp biển số "${submittedPlate.toUpperCase()}".`}
        />
      ) : (
        <View style={styles.resultsGap}>
          <Text style={styles.resultsHeading}>
            Kết quả tìm kiếm ({searchQuery.data?.length ?? 0})
          </Text>
          {searchQuery.data?.map((vehicle) => {
            const isSelected = selectedVehicle?.id === vehicle.id;
            const needsApproval = vehicle.eligibleForParking === false;
            const unavailable = vehicle.isCurrentlyParked || !vehicle.ownerActive || needsApproval;

            return (
              <View
                key={vehicle.id}
                style={[styles.card, elevation.card, isSelected ? styles.cardSelected : null]}
              >
                <View style={styles.rowBetween}>
                  <LicensePlateBadge plate={vehicle.licensePlateRaw} size="sm" />
                  <StatusBadge
                    label={
                      vehicle.isCurrentlyParked
                        ? 'ĐANG TRONG BÃI'
                        : !vehicle.ownerActive
                          ? 'CHỦ XE BỊ KHÓA'
                          : needsApproval ? 'CHƯA ĐƯỢC DUYỆT' : 'SẴN SÀNG'
                    }
                    tone={
                      vehicle.isCurrentlyParked
                        ? 'warning'
                        : !vehicle.ownerActive
                          ? 'error'
                          : needsApproval ? 'warning' : 'success'
                    }
                  />
                </View>

                <Text style={styles.meta}>
                  {formatVehicleTypeLabel(vehicle.vehicleType)}
                  {vehicle.brand ? ` · ${vehicle.brand}` : ''}
                  {vehicle.color ? ` · ${vehicle.color}` : ''}
                </Text>
                <Text style={styles.metaSub}>Chủ xe: {vehicle.ownerName}</Text>

                <AppButton
                  title={
                    vehicle.isCurrentlyParked
                      ? 'Xe đang gửi trong bãi'
                      : !vehicle.ownerActive
                        ? 'Tài khoản chủ xe bị khóa'
                        : needsApproval
                          ? 'Chưa đủ điều kiện gửi xe'
                          : isSelected
                          ? 'Đang chọn để xác nhận'
                          : 'Chọn xe này để check-in'
                  }
                  variant={isSelected ? 'secondary' : 'primary'}
                  disabled={unavailable || checkInMutation.isPending}
                  onPress={() => handleSelectVehicle(vehicle)}
                  style={styles.selectBtn}
                  icon={
                    <CheckCircle2
                      size={18}
                      color={isSelected ? colors.primaryDark : '#FFFFFF'}
                    />
                  }
                />
              </View>
            );
          })}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  searchCard: {
    marginBottom: spacing.lg,
  },
  searchRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 15,
    color: colors.text,
  },
  searchInputError: {
    borderColor: colors.error,
  },
  fieldError: {
    color: colors.error,
    fontSize: 12,
    marginTop: spacing.xs,
    fontWeight: '500',
  },
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 2,
    borderColor: colors.primary,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    gap: spacing.xs,
  },
  confirmEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    letterSpacing: 0.7,
  },
  confirmPlateBadge: {
    marginTop: spacing.xs,
    marginBottom: 4,
  },
  confirmMeta: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  confirmOwner: {
    fontSize: 13,
    color: colors.textMuted,
  },
  processingBanner: {
    marginTop: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  processingText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  successBanner: {
    marginTop: spacing.sm,
    backgroundColor: colors.successSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  successText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.success,
  },
  errorBanner: {
    marginTop: spacing.sm,
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.error,
  },
  confirmActions: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  resultsGap: {
    gap: spacing.sm,
  },
  resultsHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    marginBottom: 2,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: 4,
  },
  cardSelected: {
    borderColor: colors.primary,
    backgroundColor: '#F8FBFF',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  plate: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: 0.8,
  },
  meta: {
    fontSize: 14,
    color: colors.text,
  },
  metaSub: {
    fontSize: 13,
    color: colors.textMuted,
  },
  selectBtn: {
    marginTop: spacing.md,
  },
});
