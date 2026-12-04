import { useQuery } from '@tanstack/react-query';
import { Clock, Search, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { parkingApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import {
  extractApiError,
  formatDurationBetween,
  formatUtcToLocal,
  formatVehicleTypeLabel,
} from '../../utils/formatters';

export function StaffParkingListScreen() {
  const [search, setSearch] = useState('');

  const activeQuery = useQuery({
    queryKey: ['parking', 'active', 'staff', search],
    queryFn: () =>
      parkingApi.listActive({
        page: 1,
        limit: 50,
        search: search.trim() || undefined,
      }),
    placeholderData: (previous) => previous,
  });

  const sessions = activeQuery.data?.data ?? [];
  const total = activeQuery.data?.meta?.total ?? sessions.length;

  return (
    <ScreenContainer
      refreshing={activeQuery.isRefetching}
      onRefresh={() => void activeQuery.refetch()}
    >
      <PageHeader
        brandLabel="Bãi xe"
        title="Danh sách xe trong bãi"
        subtitle={activeQuery.data ? `${total} lượt đang gửi` : 'Tra cứu nhanh theo biển số'}
      />

      <View style={[styles.searchBox, elevation.card]}>
        <Search size={18} color={colors.textSubtle} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Tìm theo biển số (VD: 59A1)..."
          placeholderTextColor={colors.textSubtle}
          autoCapitalize="characters"
          style={styles.searchInput}
          accessibilityLabel="Tìm nhanh xe đang gửi theo biển số"
        />
        {search.length > 0 ? (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => setSearch('')}
            accessibilityLabel="Xóa từ khóa tìm kiếm"
          >
            <X size={16} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {activeQuery.isRefetching && activeQuery.data ? (
        <Text style={styles.refetchHint}>Đang cập nhật danh sách...</Text>
      ) : null}

      {activeQuery.isLoading && !activeQuery.data ? (
        <LoadingView message="Đang tải danh sách xe trong bãi..." skeletonCount={4} />
      ) : activeQuery.isError && !activeQuery.data ? (
        <ErrorView
          message={extractApiError(activeQuery.error).message}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : sessions.length === 0 ? (
        <EmptyView
          title="Không có xe phù hợp"
          description={
            search.trim()
              ? `Không tìm thấy xe đang gửi khớp "${search.trim().toUpperCase()}".`
              : 'Hiện không có lượt gửi xe nào đang hoạt động.'
          }
          actionTitle={search.trim() ? 'Xóa bộ lọc' : undefined}
          onAction={search.trim() ? () => setSearch('') : undefined}
        />
      ) : (
        <View style={styles.listGap}>
          {sessions.map((item) => (
            <View key={item.id} style={[styles.card, elevation.card]}>
              <View style={styles.rowBetween}>
                <LicensePlateBadge plate={item.vehicle.licensePlateRaw} size="sm" />
                <StatusBadge label="ĐANG GỬI" tone="success" />
              </View>
              <View style={styles.timeLineRow}>
                <Clock size={13} color={colors.primary} />
                <Text style={[styles.timeRow, tabularNumsStyle]}>
                  Vào {formatUtcToLocal(item.checkInAt)} · {formatDurationBetween(item.checkInAt)}
                </Text>
              </View>
              <Text style={styles.meta}>
                {formatVehicleTypeLabel(item.vehicle.vehicleType)}
                {item.vehicle.brand ? ` · ${item.vehicle.brand}` : ''}
                {item.vehicle.color ? ` · ${item.vehicle.color}` : ''}
                {' · '}
                Chủ xe: {item.customer.fullName}
              </Text>
            </View>
          ))}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  searchBox: {
    minHeight: 48,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  searchInput: {
    flex: 1,
    minHeight: 46,
    fontSize: 15,
    color: colors.text,
  },
  clearBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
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
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  timeLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timeRow: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  meta: {
    fontSize: 13,
    color: colors.textMuted,
  },
});
