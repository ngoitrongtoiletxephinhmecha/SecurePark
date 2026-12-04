import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { ArrowRight, CheckCircle2, Clock, QrCode, Settings } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HeroHeader } from '../../components/HeroHeader';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { StaffStackParamList, StaffTabParamList } from '../../navigation/types';
import { parkingApi } from '../../services/endpoints';
import {
  colors,
  elevation,
  gradients,
  radius,
  spacing,
  tabularNumsStyle,
} from '../../theme/tokens';
import {
  extractApiError,
  formatDurationBetween,
  formatUtcToLocal,
  formatVehicleTypeLabel,
} from '../../utils/formatters';

type Props = CompositeScreenProps<
  BottomTabScreenProps<StaffTabParamList, 'Overview'>,
  NativeStackScreenProps<StaffStackParamList>
>;

export function StaffOverviewScreen({ navigation }: Props) {
  const { user } = useAuth();

  const activeQuery = useQuery({
    queryKey: ['parking', 'active', 'staff'],
    queryFn: () => parkingApi.listActive({ page: 1, limit: 20 }),
  });

  const activeList = activeQuery.data?.data ?? [];
  const totalActive = activeQuery.data?.meta?.total ?? activeList.length;

  return (
    <ScreenContainer
      refreshing={activeQuery.isRefetching}
      onRefresh={() => void activeQuery.refetch()}
    >
      <HeroHeader
        brandLabel="SecurePark · Nhân viên"
        title={user?.fullName ? `Xin chào, ${user.fullName}` : 'Nhân viên trực bãi'}
        subtitle="Điều phối xe vào/ra và kiểm soát cổng bãi xe"
        rightAction={
          <TouchableOpacity
            style={styles.settingsBtn}
            onPress={() => navigation.navigate('Settings')}
            accessibilityLabel="Mở Cài đặt tài khoản và bảo mật"
          >
            <Settings size={17} color={colors.white} />
            <Text style={styles.settingsBtnText}>Cài đặt</Text>
          </TouchableOpacity>
        }
      >
        <View style={styles.heroKpiRow}>
          <View>
            <Text style={styles.heroKpiLabel}>Xe đang gửi trong bãi</Text>
            <Text style={[styles.heroKpiValue, tabularNumsStyle]}>
              {activeQuery.isLoading && !activeQuery.data ? '—' : totalActive}
            </Text>
          </View>
          <View style={styles.onlinePill}>
            <View style={styles.onlineDot} />
            <Text style={styles.onlineText}>ĐANG TRỰC CỔNG</Text>
          </View>
        </View>
      </HeroHeader>

      <View style={styles.gateRow}>
        <TouchableOpacity
          style={[styles.gateCardWrap, elevation.primaryGlow]}
          activeOpacity={0.86}
          onPress={() => navigation.navigate('CheckIn')}
          accessibilityRole="button"
          accessibilityLabel="Xác nhận xe vào bãi"
        >
          <LinearGradient
            colors={gradients.staffCheckIn}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.gateCard}
          >
            <View style={styles.gateIconCircle}>
              <CheckCircle2 size={24} color={colors.white} />
            </View>
            <Text style={styles.gateTitle}>Xác nhận xe vào</Text>
            <Text style={styles.gateSub}>Tìm biển số & Check-in</Text>
          </LinearGradient>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.gateCardWrap, elevation.floating]}
          activeOpacity={0.86}
          onPress={() => navigation.navigate('ScanQr')}
          accessibilityRole="button"
          accessibilityLabel="Quét QR xác nhận xe ra"
        >
          <LinearGradient
            colors={gradients.staffScanQr}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.gateCard}
          >
            <View style={styles.gateIconCircle}>
              <QrCode size={24} color={colors.white} />
            </View>
            <Text style={styles.gateTitle}>Quét QR</Text>
            <Text style={styles.gateSub}>Đối chiếu & Check-out</Text>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Xe vào gần đây</Text>
        <TouchableOpacity
          style={styles.seeAllBtn}
          onPress={() => navigation.navigate('ParkingList')}
          accessibilityLabel="Xem toàn bộ xe trong bãi"
        >
          <Text style={styles.seeAllText}>Tất cả</Text>
          <ArrowRight size={15} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {activeQuery.isLoading && !activeQuery.data ? (
        <LoadingView message="Đang tải danh sách xe trong bãi..." skeletonCount={3} />
      ) : activeQuery.isError && !activeQuery.data ? (
        <ErrorView
          message={extractApiError(activeQuery.error).message}
          onRetry={() => void activeQuery.refetch()}
        />
      ) : activeList.length === 0 ? (
        <EmptyView
          title="Bãi xe hiện đang trống"
          description="Chưa có xe nào đang gửi. Chọn Xác nhận xe vào để ghi nhận lượt mới."
          actionTitle="Xác nhận xe vào"
          onAction={() => navigation.navigate('CheckIn')}
        />
      ) : (
        <View style={styles.listGap}>
          {activeQuery.isRefetching ? (
            <Text style={styles.refetchHint}>Đang cập nhật dữ liệu mới nhất...</Text>
          ) : null}

          {activeList.slice(0, 6).map((item) => (
            <View key={item.id} style={[styles.itemCard, elevation.card]}>
              <View style={styles.rowBetween}>
                <LicensePlateBadge plate={item.vehicle.licensePlateRaw} size="sm" />
                <StatusBadge label="ĐANG GỬI" tone="success" />
              </View>
              <View style={styles.metaRow}>
                <Clock size={13} color={colors.textMuted} />
                <Text style={[styles.meta, tabularNumsStyle]}>
                  Vào {formatUtcToLocal(item.checkInAt)} · {formatDurationBetween(item.checkInAt)}
                </Text>
              </View>
              <Text style={styles.metaSub}>
                {formatVehicleTypeLabel(item.vehicle.vehicleType)}
                {item.vehicle.brand ? ` · ${item.vehicle.brand}` : ''}
                {' · '}
                {item.customer.fullName}
              </Text>
            </View>
          ))}
        </View>
      )}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  settingsBtn: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  settingsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.white,
  },
  heroKpiRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroKpiLabel: {
    fontSize: 12,
    color: colors.navyTextMuted,
    fontWeight: '500',
  },
  heroKpiValue: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.white,
    marginTop: 2,
  },
  onlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(22, 163, 74, 0.22)',
    borderWidth: 1,
    borderColor: 'rgba(134, 239, 172, 0.3)',
  },
  onlineDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#4ADE80',
  },
  onlineText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DCFCE7',
    letterSpacing: 0.4,
  },
  gateRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  gateCardWrap: {
    flex: 1,
    borderRadius: radius.primaryCard,
  },
  gateCard: {
    borderRadius: radius.primaryCard,
    padding: spacing.lg,
    minHeight: 132,
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  gateIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gateTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  gateSub: {
    fontSize: 12,
    color: '#DBEAFE',
    fontWeight: '500',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  seeAllBtn: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
  },
  seeAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.primary,
  },
  listGap: {
    gap: spacing.sm,
  },
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  itemCard: {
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
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  meta: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  metaSub: {
    fontSize: 13,
    color: colors.textMuted,
  },
});
