import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { Bike, Car, ChevronRight, History, ShieldAlert } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HeroHeader } from '../../components/HeroHeader';
import { ListRow } from '../../components/ListRow';
import { ParkingTicketCard } from '../../components/ParkingTicketCard';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { CustomerStackParamList, CustomerTabParamList } from '../../navigation/types';
import { parkingApi, vehiclesApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle, typography } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

type Props = CompositeScreenProps<
  BottomTabScreenProps<CustomerTabParamList, 'Home'>,
  NativeStackScreenProps<CustomerStackParamList>
>;

export function CustomerHomeScreen({ navigation }: Props) {
  const { user, pinRecord } = useAuth();

  const activeQuery = useQuery({
    queryKey: ['parking', 'active', 'customer'],
    queryFn: () => parkingApi.listActive({ page: 1, limit: 20 }),
  });

  const vehiclesQuery = useQuery({
    queryKey: ['vehicles', 'customer', 'summary'],
    queryFn: () => vehiclesApi.list({ page: 1, limit: 50 }),
  });

  const onRefresh = () => {
    void activeQuery.refetch();
    void vehiclesQuery.refetch();
  };

  const activeSessions = activeQuery.data?.data ?? [];
  const vehicleTotal = vehiclesQuery.data?.meta?.total ?? vehiclesQuery.data?.data.length ?? 0;

  return (
    <ScreenContainer
      refreshing={activeQuery.isRefetching || vehiclesQuery.isRefetching}
      onRefresh={onRefresh}
    >
      <HeroHeader
        brandLabel="SecurePark"
        title={`Xin chào, ${user?.fullName ?? 'Cư dân'}`}
        subtitle="Theo dõi lượt xe đang gửi và mở vé QR ra cổng an toàn"
      >
        <View style={styles.heroStatsRow}>
          <View style={styles.heroStatTile}>
            <Text style={[styles.heroStatValue, tabularNumsStyle]}>
              {activeQuery.isLoading && !activeQuery.data ? '—' : activeSessions.length}
            </Text>
            <Text style={styles.heroStatLabel}>Xe đang trong bãi</Text>
          </View>
          <View style={styles.heroStatTile}>
            <Text style={[styles.heroStatValue, tabularNumsStyle]}>
              {vehiclesQuery.isLoading && !vehiclesQuery.data ? '—' : vehicleTotal}
            </Text>
            <Text style={styles.heroStatLabel}>Xe đã đăng ký</Text>
          </View>
        </View>
      </HeroHeader>

      {!pinRecord ? (
        <TouchableOpacity
          style={[styles.pinBanner, elevation.card]}
          onPress={() => navigation.navigate('PinSetup')}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Thiết lập mã PIN khóa ứng dụng"
        >
          <View style={styles.pinIconBox}>
            <ShieldAlert size={20} color={colors.warning} />
          </View>
          <View style={styles.pinBody}>
            <Text style={styles.pinTitle}>Chưa bật khóa PIN bảo vệ</Text>
            <Text style={styles.pinDesc}>
              Thiết lập PIN 6 chữ số để bảo vệ vé QR lấy xe khi rời màn hình.
            </Text>
          </View>
          <ChevronRight size={18} color={colors.warning} />
        </TouchableOpacity>
      ) : null}

      <View style={styles.sectionHeader}>
        <Text style={typography.sectionTitle}>Xe trong bãi</Text>
        <StatusBadge
          label={`${activeSessions.length} lượt`}
          tone={activeSessions.length > 0 ? 'primary' : 'neutral'}
        />
      </View>

      {activeQuery.isLoading && !activeQuery.data ? (
        <LoadingView message="Đang kiểm tra lượt xe đang gửi..." skeletonCount={1} />
      ) : activeQuery.isError && !activeQuery.data ? (
        <ErrorView
          message={extractApiError(activeQuery.error).message}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : activeSessions.length === 0 ? (
        <EmptyView
          icon={<Car size={28} color={colors.textMuted} />}
          title="Chưa có xe nào trong bãi"
          description="Khi nhân viên cổng xác nhận check-in, thẻ vé điện tử và nút mở QR sẽ hiển thị tại đây."
          actionTitle="Xem danh sách xe"
          onAction={() => navigation.navigate('Vehicles')}
        />
      ) : (
        <View>
          {activeQuery.isRefetching ? (
            <Text style={styles.refetchHint}>Đang đồng bộ trạng thái bãi xe...</Text>
          ) : null}
          {activeSessions.map((session) => (
            <ParkingTicketCard
              key={session.id}
              session={session}
              onOpenQr={() =>
                navigation.navigate('QrTicket', {
                  sessionId: session.id,
                  licensePlate: session.vehicle.licensePlateRaw,
                })
              }
            />
          ))}
        </View>
      )}

      <Text style={[typography.sectionTitle, styles.shortcutsTitle]}>Truy cập nhanh</Text>

      <View style={styles.shortcutsGap}>
        <ListRow
          title="Xe của tôi"
          subtitle={
            vehiclesQuery.isLoading && !vehiclesQuery.data
              ? 'Đang tải danh sách xe...'
              : `${vehicleTotal} phương tiện đã đăng ký`
          }
          leftIcon={<Bike size={20} color={colors.primary} />}
          trailing={
            <StatusBadge
              label={`${vehicleTotal} xe`}
              tone={vehicleTotal > 0 ? 'primary' : 'neutral'}
            />
          }
          onPress={() => navigation.navigate('Vehicles')}
          accessibilityLabel={`Xe của tôi, ${vehicleTotal} phương tiện đã đăng ký`}
        />

        <ListRow
          title="Lịch sử gửi xe"
          subtitle="Xem lại các lượt xe vào và ra bãi trước đây"
          leftIcon={<History size={20} color={colors.navy} />}
          onPress={() => navigation.navigate('History')}
          accessibilityLabel="Mở lịch sử gửi xe"
        />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  heroStatsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStatTile: {
    flex: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroStatValue: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.white,
  },
  heroStatLabel: {
    fontSize: 12,
    color: colors.navyTextMuted,
    marginTop: 2,
  },
  pinBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.warningSoft,
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: radius.secondaryCard,
    padding: spacing.md,
    marginBottom: spacing.xl,
  },
  pinIconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinBody: {
    flex: 1,
    gap: 2,
  },
  pinTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.warning,
  },
  pinDesc: {
    fontSize: 12,
    color: colors.warning,
    lineHeight: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  shortcutsTitle: {
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  shortcutsGap: {
    gap: spacing.sm,
  },
});
