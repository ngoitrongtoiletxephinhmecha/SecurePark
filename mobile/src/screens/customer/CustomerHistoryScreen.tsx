import { useQuery } from '@tanstack/react-query';
import { Clock } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { parkingApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { ParkingStatus } from '../../types/api';
import {
  extractApiError,
  formatDurationBetween,
  formatUtcToLocal,
  formatVehicleTypeLabel,
} from '../../utils/formatters';

const STATUS_FILTERS: Array<{ key: ParkingStatus | 'ALL'; label: string }> = [
  { key: 'ALL', label: 'Tất cả' },
  { key: 'PARKING', label: 'Đang gửi' },
  { key: 'COMPLETED', label: 'Đã lấy xe' },
];

export function CustomerHistoryScreen() {
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<ParkingStatus | 'ALL'>('ALL');

  const historyQuery = useQuery({
    queryKey: ['parking', 'history', 'customer', page, statusFilter],
    queryFn: () =>
      parkingApi.listHistory({
        page,
        limit: 15,
        status: statusFilter === 'ALL' ? undefined : statusFilter,
      }),
    placeholderData: (previous) => previous,
  });

  const sessions = historyQuery.data?.data ?? [];
  const meta = historyQuery.data?.meta;

  return (
    <ScreenContainer
      refreshing={historyQuery.isRefetching}
      onRefresh={() => void historyQuery.refetch()}
    >
      <PageHeader
        brandLabel="Nhật ký gửi xe"
        title="Lịch sử gửi xe"
        subtitle="Theo dõi chi tiết thời gian vào, ra và thời lượng gửi"
      />

      <View style={styles.filterRow}>
        {STATUS_FILTERS.map((f) => {
          const active = statusFilter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              onPress={() => {
                setStatusFilter(f.key);
                setPage(1);
              }}
              style={[styles.filterPill, active && styles.filterPillActive]}
              accessibilityLabel={`Lọc theo ${f.label}`}
            >
              <Text style={[styles.filterText, active && styles.filterTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {historyQuery.isRefetching && historyQuery.data ? (
        <Text style={styles.refetchHint}>Đang cập nhật lịch sử...</Text>
      ) : null}

      {historyQuery.isLoading && !historyQuery.data ? (
        <LoadingView message="Đang tải lịch sử gửi xe..." skeletonCount={4} />
      ) : historyQuery.isError && !historyQuery.data ? (
        <ErrorView
          message={extractApiError(historyQuery.error).message}
          onRetry={() => void historyQuery.refetch()}
        />
      ) : sessions.length === 0 ? (
        <EmptyView
          title="Chưa có lượt gửi xe"
          description="Không có lượt gửi nào khớp bộ lọc hiện tại."
        />
      ) : (
        <View style={styles.listGap}>
          {sessions.map((item) => {
            const isParking = item.status === 'PARKING';
            const duration = formatDurationBetween(item.checkInAt, item.checkOutAt);

            return (
              <View key={item.id} style={[styles.card, elevation.card]}>
                <View style={styles.cardHeader}>
                  <LicensePlateBadge plate={item.vehicle.licensePlateRaw} size="sm" />
                  <StatusBadge
                    label={
                      isParking
                        ? 'ĐANG GỬI'
                        : item.status === 'COMPLETED'
                          ? 'ĐÃ LẤY XE'
                          : 'ĐÃ HỦY'
                    }
                    tone={
                      isParking
                        ? 'primary'
                        : item.status === 'COMPLETED'
                          ? 'success'
                          : 'error'
                    }
                  />
                </View>

                <View style={styles.timeline}>
                  <View style={styles.timelineRow}>
                    <View style={styles.dotColumn}>
                      <View style={[styles.dot, styles.dotIn]} />
                      <View style={styles.verticalLine} />
                    </View>
                    <View style={styles.timeContent}>
                      <Text style={styles.timeLabel}>Vào bãi</Text>
                      <Text style={[styles.timeValue, tabularNumsStyle]}>
                        {formatUtcToLocal(item.checkInAt)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.timelineRow}>
                    <View style={styles.dotColumn}>
                      <View
                        style={[
                          styles.dot,
                          isParking ? styles.dotPending : styles.dotOut,
                        ]}
                      />
                    </View>
                    <View style={styles.timeContent}>
                      <Text style={styles.timeLabel}>Ra bãi</Text>
                      <Text style={[styles.timeValue, tabularNumsStyle]}>
                        {item.checkOutAt ? formatUtcToLocal(item.checkOutAt) : 'Chưa rời bãi'}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.cardFooter}>
                  <Text style={styles.vehicleLabel}>
                    {formatVehicleTypeLabel(item.vehicle.vehicleType)}
                    {item.vehicle.brand ? ` · ${item.vehicle.brand}` : ''}
                  </Text>
                  <View style={styles.durationChip}>
                    <Clock size={12} color={colors.textMuted} />
                    <Text style={[styles.durationText, tabularNumsStyle]}>{duration}</Text>
                  </View>
                </View>
              </View>
            );
          })}

          {meta && meta.totalPages > 1 ? (
            <View style={styles.pagination}>
              <AppButton
                title="Trước"
                variant="outline"
                disabled={page <= 1 || historyQuery.isFetching}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
                style={styles.pageBtn}
              />
              <Text style={[styles.pageText, tabularNumsStyle]}>
                Trang {page} / {meta.totalPages}
              </Text>
              <AppButton
                title="Sau"
                variant="outline"
                disabled={page >= meta.totalPages || historyQuery.isFetching}
                onPress={() => setPage((p) => p + 1)}
                style={styles.pageBtn}
              />
            </View>
          ) : null}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  filterPill: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  filterText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  filterTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.sm,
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
    gap: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  timeline: {
    gap: 2,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  dotColumn: {
    width: 14,
    alignItems: 'center',
    paddingTop: 4,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  dotIn: {
    backgroundColor: colors.primary,
  },
  dotOut: {
    backgroundColor: colors.success,
  },
  dotPending: {
    backgroundColor: colors.white,
    borderWidth: 2,
    borderColor: colors.primary,
  },
  verticalLine: {
    width: 1.5,
    height: 18,
    backgroundColor: colors.border,
    marginVertical: 2,
  },
  timeContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeLabel: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '500',
  },
  timeValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: '#EEF2F8',
  },
  vehicleLabel: {
    fontSize: 12,
    color: colors.textMuted,
  },
  durationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
  },
  durationText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  pageBtn: {
    minWidth: 96,
  },
  pageText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
});
