import { BottomTabScreenProps } from '@react-navigation/bottom-tabs';
import { CompositeScreenProps } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Settings,
  Trash2,
  Users,
} from 'lucide-react-native';
import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { HeroHeader } from '../../components/HeroHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { AdminStackParamList, AdminTabParamList } from '../../navigation/types';
import { securityApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { AlertStatus, SecuritySeverity } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

type Props = CompositeScreenProps<
  BottomTabScreenProps<AdminTabParamList, 'Overview'>,
  NativeStackScreenProps<AdminStackParamList>
>;

function mapAlertStatusLabel(status: AlertStatus) {
  if (status === 'OPEN') return { label: 'MỞ', tone: 'error' as const };
  if (status === 'ACKNOWLEDGED') return { label: 'ĐÃ GHI NHẬN', tone: 'warning' as const };
  return { label: 'ĐÃ XỬ LÝ', tone: 'success' as const };
}

function mapSeverityBadge(severity: SecuritySeverity) {
  if (severity === 'CRITICAL')
    return { label: 'KHẨN CẤP', tone: 'error' as const, accent: colors.error };
  if (severity === 'HIGH')
    return { label: 'MỨC CAO', tone: 'error' as const, accent: colors.high };
  if (severity === 'WARNING')
    return { label: 'CẢNH BÁO', tone: 'warning' as const, accent: colors.warning };
  return { label: 'THÔNG TIN', tone: 'primary' as const, accent: colors.primary };
}

export function AdminOverviewScreen({ navigation }: Props) {
  const { user } = useAuth();
  const [cleaningUp, setCleaningUp] = useState(false);
  const dashQuery = useQuery({
    queryKey: ['security', 'dashboard', 7],
    queryFn: () => securityApi.getDashboard({ days: 7 }),
  });

  const handleManualCleanup = async () => {
    if (cleaningUp) return;
    setCleaningUp(true);
    try {
      const report = await securityApi.runCleanup();
      const d = report.deleted;
      const summary = `Đã dọn ${d.total} bản ghi quá hạn (QR >${report.retentionDays} ngày: ${d.qrTokens}, Refresh Token: ${d.refreshTokens}, Phiên cũ: ${d.loginSessions}, Thử thách 2FA >${report.challengeRetentionHours}h: ${d.mfaChallenges}).`;
      if (Platform.OS === 'web') {
        window.alert(summary);
      } else {
        Alert.alert('Dọn rác Token hoàn tất', summary);
      }
    } catch (err) {
      const msg = extractApiError(err).message;
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Không thể dọn token', msg);
    } finally {
      setCleaningUp(false);
    }
  };

  const data = dashQuery.data;

  return (
    <ScreenContainer
      refreshing={dashQuery.isRefetching}
      onRefresh={() => void dashQuery.refetch()}
    >
      <HeroHeader
        brandLabel="SecurePark · Quản trị"
        title={user?.fullName || 'Quản trị hệ thống'}
        subtitle="Giám sát vận hành bãi xe và an ninh (7 ngày gần nhất)"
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
        <View style={styles.heroStatsRow}>
          <View style={styles.heroStatTile}>
            <Text style={[styles.heroStatVal, tabularNumsStyle]}>
              {data ? data.summary.activeParkingSessions : '—'}
            </Text>
            <Text style={styles.heroStatLabel}>Xe đang gửi</Text>
          </View>
          <View
            style={[
              styles.heroStatTile,
              data && data.summary.openAlerts > 0 ? styles.heroStatTileDanger : null,
            ]}
          >
            <Text
              style={[
                styles.heroStatVal,
                tabularNumsStyle,
                data && data.summary.openAlerts > 0 ? { color: '#FCA5A5' } : null,
              ]}
            >
              {data ? data.summary.openAlerts : '—'}
            </Text>
            <Text style={styles.heroStatLabel}>Cảnh báo đang mở</Text>
          </View>
        </View>
      </HeroHeader>

      {dashQuery.isLoading && !data ? (
        <LoadingView message="Đang tải tổng quan hệ thống..." skeletonCount={3} />
      ) : dashQuery.isError && !data ? (
        <ErrorView
          message={extractApiError(dashQuery.error).message}
          onRetry={() => void dashQuery.refetch()}
        />
      ) : data ? (
        <>
          {dashQuery.isRefetching ? (
            <Text style={styles.refetchHint}>Đang cập nhật số liệu mới nhất...</Text>
          ) : null}

          <View style={styles.grid}>
            <View style={[styles.statCard, elevation.card, { borderLeftColor: colors.warning }]}>
              <View style={[styles.statIconBox, { backgroundColor: colors.warningSoft }]}>
                <AlertTriangle size={18} color={colors.warning} />
              </View>
              <Text style={[styles.statVal, tabularNumsStyle]}>
                {data.summary.loginFailedCount}
              </Text>
              <Text style={styles.statLabel}>Đăng nhập lỗi (7d)</Text>
            </View>

            <View style={[styles.statCard, elevation.card, { borderLeftColor: colors.primary }]}>
              <View style={[styles.statIconBox, { backgroundColor: colors.primarySoft }]}>
                <BarChart3 size={18} color={colors.primary} />
              </View>
              <Text style={[styles.statVal, tabularNumsStyle]}>{data.summary.totalLogs}</Text>
              <Text style={styles.statLabel}>Sự kiện log (7d)</Text>
            </View>
          </View>

          <View style={[styles.actionsCard, elevation.card]}>
            <AppButton
              title="Mở Security Dashboard"
              onPress={() => navigation.navigate('Dashboard')}
              icon={<BarChart3 size={18} color="#FFFFFF" />}
            />
            <AppButton
              title="Quản lý tài khoản & bãi xe"
              variant="outline"
              onPress={() => navigation.navigate('Manage')}
              icon={<Users size={18} color={colors.primary} />}
            />
            <AppButton
              title={cleaningUp ? 'Đang dọn token quá hạn...' : 'Dọn rác Token quá hạn'}
              variant="secondary"
              loading={cleaningUp}
              disabled={cleaningUp}
              onPress={() => void handleManualCleanup()}
              icon={<Trash2 size={17} color={colors.primaryDark} />}
            />
          </View>

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Cảnh báo gần đây</Text>
            <TouchableOpacity
              style={styles.seeAllBtn}
              onPress={() => navigation.navigate('Alerts')}
              accessibilityLabel="Xem toàn bộ cảnh báo bảo mật"
            >
              <Text style={styles.seeAllText}>Xem tất cả</Text>
              <ArrowRight size={15} color={colors.primary} />
            </TouchableOpacity>
          </View>

          {data.recentAlerts.length === 0 ? (
            <EmptyView
              title="Chưa có cảnh báo nào"
              description="Hệ thống chưa ghi nhận cảnh báo bảo mật cần xử lý."
            />
          ) : (
            <View style={styles.listGap}>
              {data.recentAlerts.map((alert) => {
                const statusBadge = mapAlertStatusLabel(alert.status);
                const severityBadge = mapSeverityBadge(alert.severity);
                return (
                  <TouchableOpacity
                    key={alert.id}
                    style={[
                      styles.alertCard,
                      elevation.card,
                      { borderLeftColor: severityBadge.accent },
                    ]}
                    onPress={() => navigation.navigate('Alerts')}
                    activeOpacity={0.85}
                    accessibilityLabel={`Cảnh báo ${alert.title}`}
                  >
                    <View style={styles.rowBetween}>
                      <StatusBadge label={severityBadge.label} tone={severityBadge.tone} />
                      <StatusBadge label={statusBadge.label} tone={statusBadge.tone} />
                    </View>
                    <Text style={styles.alertTitle}>{alert.title}</Text>
                    <Text style={[styles.alertMeta, tabularNumsStyle]}>
                      {alert.eventCount} sự kiện · Cập nhật: {formatUtcToLocal(alert.lastSeenAt)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}
        </>
      ) : null}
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
  heroStatsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  heroStatTile: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroStatTileDanger: {
    backgroundColor: 'rgba(185, 28, 28, 0.24)',
    borderColor: 'rgba(252, 165, 165, 0.35)',
  },
  heroStatVal: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.white,
  },
  heroStatLabel: {
    fontSize: 12,
    color: colors.navyTextMuted,
    marginTop: 2,
  },
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: 6,
  },
  statIconBox: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statVal: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  statLabel: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '600',
  },
  actionsCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
    marginBottom: spacing.xl,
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
  alertCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  alertMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
