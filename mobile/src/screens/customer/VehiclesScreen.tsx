import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Bike, Car, ChevronRight, Pencil, Plus, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { CustomerStackParamList, CustomerTabParamList } from '../../navigation/types';
import { vehiclesApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { VehicleItem } from '../../types/api';
import { extractApiError, formatUtcToLocal, formatVehicleTypeLabel } from '../../utils/formatters';

type Props = CompositeScreenProps<
  BottomTabScreenProps<CustomerTabParamList, 'Vehicles'>,
  NativeStackScreenProps<CustomerStackParamList>
>;

function reviewBadge(vehicle: VehicleItem) {
  if (vehicle.activeSession) return { label: 'ĐANG GỬI', tone: 'primary' } as const;
  if (vehicle.reviewStatus === 'PENDING') return { label: 'CHỜ XÁC NHẬN', tone: 'warning' } as const;
  if (vehicle.reviewStatus === 'REJECTED') return { label: 'CẦN CẬP NHẬT', tone: 'error' } as const;
  return { label: 'SẴN SÀNG', tone: 'success' } as const;
}

export function VehiclesScreen({ navigation }: Props) {
  const queryClient = useQueryClient();
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleItem | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<VehicleItem | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles', 'customer'],
    queryFn: () => vehiclesApi.list({ page: 1, limit: 50 }),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => vehiclesApi.archive(id),
    onSuccess: () => {
      setArchiveTarget(null);
      setSelectedVehicle(null);
      setFeedback({
        tone: 'success',
        text: 'Đã chuyển phương tiện sang ngừng sử dụng. Lịch sử gửi xe vẫn được giữ nguyên.',
      });
      void queryClient.invalidateQueries({ queryKey: ['vehicles'] });
    },
    onError: (err) => {
      setArchiveTarget(null);
      setFeedback({ tone: 'error', text: extractApiError(err).message });
    },
  });

  const vehicles = vehiclesQuery.data?.data ?? [];

  return (
    <ScreenContainer
      refreshing={vehiclesQuery.isRefetching}
      onRefresh={() => void vehiclesQuery.refetch()}
    >
      <PageHeader
        brandLabel="Phương tiện"
        title="Xe của tôi"
        subtitle="Chạm vào xe để xem chi tiết, sửa hoặc ngừng sử dụng"
        rightAction={
          <AppButton
            title="Thêm xe"
            onPress={() => navigation.navigate('VehicleForm', {})}
            icon={<Plus size={18} color={colors.white} />}
          />
        }
      />

      {feedback ? (
        <View
          style={[
            styles.feedbackBox,
            feedback.tone === 'success' ? styles.feedbackSuccess : styles.feedbackError,
          ]}
        >
          <Text
            style={
              feedback.tone === 'success'
                ? styles.feedbackSuccessText
                : styles.feedbackErrorText
            }
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}

      {vehiclesQuery.isLoading && !vehiclesQuery.data ? (
        <LoadingView message="Đang tải danh sách phương tiện..." skeletonCount={3} />
      ) : vehiclesQuery.isError && !vehiclesQuery.data ? (
        <ErrorView
          message={extractApiError(vehiclesQuery.error).message}
          onRetry={() => void vehiclesQuery.refetch()}
        />
      ) : vehicles.length === 0 ? (
        <EmptyView
          icon={<Bike size={28} color={colors.textMuted} />}
          title="Chưa đăng ký phương tiện"
          description="Thêm biển số xe của bạn để nhân viên bãi xe đối chiếu nhanh khi gửi xe."
          actionTitle="Thêm xe ngay"
          onAction={() => navigation.navigate('VehicleForm', {})}
        />
      ) : (
        <View style={styles.listGap}>
          {vehicles.map((vehicle) => {
            const isCar = vehicle.vehicleType === 'CAR';
            const isParked = Boolean(vehicle.activeSession);
            const details = [
              formatVehicleTypeLabel(vehicle.vehicleType),
              vehicle.brand,
              vehicle.color,
            ]
              .filter(Boolean)
              .join(' · ');

            return (
              <TouchableOpacity
                key={vehicle.id}
                style={[styles.card, elevation.card]}
                activeOpacity={0.82}
                onPress={() => setSelectedVehicle(vehicle)}
                accessibilityRole="button"
                accessibilityLabel={`Xem chi tiết xe ${vehicle.licensePlateRaw}`}
              >
                <View style={styles.cardRow}>
                  <View
                    style={[
                      styles.vehicleIconBox,
                      isParked && styles.vehicleIconBoxActive,
                    ]}
                  >
                    {isCar ? (
                      <Car size={22} color={isParked ? colors.white : colors.primary} />
                    ) : (
                      <Bike size={22} color={isParked ? colors.white : colors.primary} />
                    )}
                  </View>

                  <View style={styles.cardContent}>
                    <View style={styles.topRow}>
                      <LicensePlateBadge plate={vehicle.licensePlateRaw} size="sm" />
                      <StatusBadge {...reviewBadge(vehicle)} />
                    </View>
                    <Text style={styles.vehicleMeta} numberOfLines={1}>
                      {details}
                    </Text>
                  </View>

                  <ChevronRight size={18} color={colors.textSubtle} />
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <Modal
        visible={Boolean(selectedVehicle)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedVehicle(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setSelectedVehicle(null)}>
          <Pressable style={styles.modalSheet} onPress={() => undefined}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Chi tiết phương tiện</Text>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => setSelectedVehicle(null)}
                accessibilityLabel="Đóng chi tiết phương tiện"
              >
                <X size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            {selectedVehicle ? (
              <View style={styles.detailBody}>
                <LicensePlateBadge plate={selectedVehicle.licensePlateRaw} size="lg" />
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Loại xe</Text>
                  <Text style={styles.detailValue}>
                    {formatVehicleTypeLabel(selectedVehicle.vehicleType)}
                  </Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Hãng xe</Text>
                  <Text style={styles.detailValue}>{selectedVehicle.brand || '—'}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Màu sắc</Text>
                  <Text style={styles.detailValue}>{selectedVehicle.color || '—'}</Text>
                </View>
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Trạng thái</Text>
                  <StatusBadge {...reviewBadge(selectedVehicle)} />
                </View>
                {selectedVehicle.reviewNote ? <Text style={styles.detailValue}>{selectedVehicle.reviewNote}</Text> : null}
                <View style={styles.detailRow}>
                  <Text style={styles.detailLabel}>Đăng ký lúc</Text>
                  <Text style={styles.detailValue}>
                    {formatUtcToLocal(selectedVehicle.createdAt)}
                  </Text>
                </View>

                <View style={styles.modalActions}>
                  <AppButton
                    title="Chỉnh sửa thông tin"
                    variant="outline"
                    onPress={() => {
                      const target = selectedVehicle;
                      setSelectedVehicle(null);
                      navigation.navigate('VehicleForm', { vehicle: target });
                    }}
                    icon={<Pencil size={16} color={colors.primary} />}
                  />
                  <AppButton
                    title="Ngừng sử dụng xe này"
                    variant="danger"
                    disabled={Boolean(selectedVehicle.activeSession) || archiveMutation.isPending}
                    onPress={() => setArchiveTarget(selectedVehicle)}
                    icon={<Archive size={16} color={colors.white} />}
                  />
                  {selectedVehicle.activeSession ? (
                    <Text style={styles.lockNote}>
                      Không thể ngừng sử dụng khi xe đang có lượt gửi trong bãi.
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>

      <ConfirmDialog
        visible={Boolean(archiveTarget)}
        title="Ngừng sử dụng phương tiện"
        message="Xe sẽ được ẩn khỏi danh sách hoạt động, nhưng toàn bộ lịch sử gửi xe trước đây vẫn được giữ nguyên."
        detailBadge={archiveTarget?.licensePlateRaw}
        confirmLabel="Ngừng sử dụng"
        destructive
        loading={archiveMutation.isPending}
        onCancel={() => {
          if (!archiveMutation.isPending) setArchiveTarget(null);
        }}
        onConfirm={() => {
          if (archiveTarget && !archiveMutation.isPending) {
            archiveMutation.mutate(archiveTarget.id);
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  feedbackBox: {
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  feedbackSuccess: {
    backgroundColor: colors.successSoft,
  },
  feedbackError: {
    backgroundColor: colors.errorSoft,
  },
  feedbackSuccessText: {
    color: colors.success,
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackErrorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
  },
  listGap: {
    gap: spacing.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  vehicleIconBox: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vehicleIconBoxActive: {
    backgroundColor: colors.primary,
  },
  cardContent: {
    flex: 1,
    gap: 6,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  vehicleMeta: {
    fontSize: 13,
    color: colors.textMuted,
    fontWeight: '500',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(11, 23, 46, 0.55)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBody: {
    gap: spacing.md,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF2F8',
  },
  detailLabel: {
    fontSize: 13,
    color: colors.textMuted,
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  modalActions: {
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  lockNote: {
    fontSize: 12,
    color: colors.warning,
    textAlign: 'center',
  },
});
