import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { BarChart, PieChart } from 'react-native-gifted-charts';
import { InfoTip } from '../../components/InfoTip';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { securityApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { AlertStatus, SecuritySeverity } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

const DAY_OPTIONS = [7, 14, 30] as const;

function mapSeverityLabel(severity: SecuritySeverity): string {
  switch (severity) {
    case 'CRITICAL':
      return 'KHẨN CẤP';
    case 'HIGH':
      return 'CAO';
    case 'WARNING':
      return 'CẢNH BÁO';
    default:
      return 'THÔNG TIN';
  }
}

function mapStatusBadge(status: AlertStatus) {
  if (status === 'OPEN') return { label: 'MỞ', tone: 'error' as const };
  if (status === 'ACKNOWLEDGED') return { label: 'ĐÃ GHI NHẬN', tone: 'warning' as const };
  return { label: 'ĐÃ XỬ LÝ', tone: 'success' as const };
}

export function AdminSecurityDashboardScreen() {
  const [days, setDays] = useState<number>(7);

  const dashQuery = useQuery({
    queryKey: ['security', 'dashboard', days],
    queryFn: () => securityApi.getDashboard({ days }),
    placeholderData: (previous) => previous,
  });

  const data = dashQuery.data;

  const dailyBars =
    data?.dailyEvents.map((bucket) => ({
      value: bucket.total,
      label: bucket.date.slice(5),
      frontColor: bucket.qrIssues + bucket.loginFailed > 0 ? colors.warning : colors.primary,
    })) ?? [];

  const loginBars = data
    ? [
        {
          value: data.summary.loginSuccessCount,
          label: 'Thành công',
          frontColor: colors.success,
        },
        {
          value: data.summary.loginFailedCount,
          label: 'Thất bại',
          frontColor: colors.error,
        },
      ]
    : [];

  const pieData = data
    ? [
        {
          value: data.severityDistribution.INFO,
          color: colors.primary,
          text: String(data.severityDistribution.INFO),
          label: 'INFO',
        },
        {
          value: data.severityDistribution.WARNING,
          color: colors.warning,
          text: String(data.severityDistribution.WARNING),
          label: 'WARNING',
        },
        {
          value: data.severityDistribution.HIGH,
          color: colors.high,
          text: String(data.severityDistribution.HIGH),
          label: 'HIGH',
        },
        {
          value: data.severityDistribution.CRITICAL,
          color: colors.error,
          text: String(data.severityDistribution.CRITICAL),
          label: 'CRITICAL',
        },
      ].filter((slice) => slice.value > 0)
    : [];

  return (
    <ScreenContainer
      refreshing={dashQuery.isRefetching}
      onRefresh={() => void dashQuery.refetch()}
    >
      <PageHeader
        brandLabel="Phân tích an ninh"
        title="Security Dashboard"
        subtitle={`Thống kê sự kiện và cảnh báo trong ${days} ngày gần nhất`}
      />

      <View style={styles.dayPills}>
        {DAY_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt}
            onPress={() => setDays(opt)}
            style={[styles.dayChip, days === opt && styles.dayChipActive]}
            accessibilityLabel={`Lọc dữ liệu ${opt} ngày`}
          >
            <Text style={[styles.dayText, days === opt && styles.dayTextActive]}>
              {opt} ngày
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {dashQuery.isRefetching && data ? (
        <Text style={styles.refetchHint}>Đang cập nhật biểu đồ và số liệu...</Text>
      ) : null}

      {dashQuery.isLoading && !data ? (
        <LoadingView message="Đang tổng hợp số liệu bảo mật..." skeletonCount={4} />
      ) : dashQuery.isError && !data ? (
        <ErrorView
          message={extractApiError(dashQuery.error).message}
          onRetry={() => void dashQuery.refetch()}
        />
      ) : data ? (
        <>
          <Text style={styles.sectionTitle}>Chỉ số trọng yếu</Text>
          <View style={styles.kpiGrid}>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.error }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle]}>{data.summary.openAlerts}</Text>
              <Text style={styles.kpiLabel}>Cảnh báo đang mở</Text>
            </View>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.warning }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle]}>{data.summary.loginFailedCount}</Text>
              <Text style={styles.kpiLabel}>Đăng nhập lỗi</Text>
            </View>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.primary }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle]}>{data.summary.invalidQrCount}</Text>
              <Text style={styles.kpiLabel}>QR không hợp lệ</Text>
            </View>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.error }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle, { color: colors.error }]}>
                {data.summary.qrReplayCount}
              </Text>
              <Text style={styles.kpiLabel}>QR dùng lại</Text>
            </View>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.warning }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle, { color: colors.warning }]}>
                {data.summary.accessDeniedCount}
              </Text>
              <Text style={styles.kpiLabel}>Từ chối truy cập</Text>
            </View>
            <View style={[styles.kpiBox, elevation.card, { borderTopColor: colors.error }]}>
              <Text style={[styles.kpiNum, tabularNumsStyle, { color: colors.error }]}>
                {data.summary.refreshReuseCount}
              </Text>
              <Text style={styles.kpiLabel}>Dùng lại Refresh</Text>
            </View>
          </View>

          <InfoTip
            title="QR dùng lại là gì?"
            description="Hệ thống từ chối vé QR đã dùng để trả xe nếu vé đó được quét thêm lần nữa."
          />

          <Text style={styles.sectionTitle}>Cảnh báo gần đây</Text>
          <View style={styles.recentCard}>
            {data.recentAlerts.length === 0 ? (
              <Text style={styles.emptyChart}>Chưa có cảnh báo gần đây trong chu kỳ này.</Text>
            ) : (
              data.recentAlerts.slice(0, 4).map((alert, index) => {
                const st = mapStatusBadge(alert.status);
                return (
                  <View
                    key={alert.id}
                    style={[styles.alertRow, index > 0 ? styles.alertRowBorder : null]}
                  >
                    <View style={styles.alertRowTop}>
                      <Text style={styles.alertTitle} numberOfLines={1}>
                        {alert.title}
                      </Text>
                      <StatusBadge label={st.label} tone={st.tone} />
                    </View>
                    <Text style={styles.alertMeta}>
                      Mức {mapSeverityLabel(alert.severity)} · {alert.eventCount} sự kiện ·{' '}
                      {formatUtcToLocal(alert.lastSeenAt)}
                    </Text>
                  </View>
                );
              })
            )}
          </View>

          <Text style={styles.sectionTitle}>Biểu đồ xu hướng</Text>

          <View style={styles.chartCard}>
            <Text style={styles.chartTitle}>Sự kiện bảo mật theo ngày (UTC)</Text>
            <Text style={styles.chartSubtitle}>Số sự kiện ghi nhận trên mỗi ngày</Text>
            <View style={styles.chartLegendRow}>
              <View style={styles.legendInline}>
                <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                <Text style={styles.legendSmall}>Bình thường</Text>
              </View>
              <View style={styles.legendInline}>
                <View style={[styles.dot, { backgroundColor: colors.warning }]} />
                <Text style={styles.legendSmall}>Có lỗi đăng nhập / QR</Text>
              </View>
            </View>
            <BarChart
              data={dailyBars}
              barWidth={days <= 7 ? 24 : 14}
              spacing={days <= 7 ? 14 : 9}
              roundedTop
              noOfSections={4}
              yAxisThickness={0}
              xAxisThickness={1}
              xAxisColor={colors.border}
              yAxisTextStyle={styles.axisLabel}
              xAxisLabelTextStyle={styles.axisLabel}
              height={160}
            />
          </View>

          <View style={styles.chartCard}>
            <Text style={styles.chartTitle}>Đăng nhập thành công vs thất bại</Text>
            <Text style={styles.chartSubtitle}>
              Thành công: {data.summary.loginSuccessCount} · Thất bại:{' '}
              {data.summary.loginFailedCount} · Rate limit: {data.summary.rateLimitHitCount}
            </Text>
            <BarChart
              data={loginBars}
              barWidth={48}
              spacing={44}
              roundedTop
              noOfSections={4}
              yAxisThickness={0}
              xAxisThickness={1}
              xAxisColor={colors.border}
              yAxisTextStyle={styles.axisLabel}
              xAxisLabelTextStyle={styles.axisLabel}
              height={140}
            />
          </View>

          <View style={styles.chartCard}>
            <Text style={styles.chartTitle}>Phân bố mức độ nghiêm trọng</Text>
            <Text style={styles.chartSubtitle}>Tổng cộng {data.summary.totalLogs} bản ghi log</Text>
            {pieData.length === 0 ? (
              <Text style={styles.emptyChart}>Chưa có sự kiện trong khoảng thời gian này.</Text>
            ) : (
              <View style={styles.pieRow}>
                <PieChart
                  data={pieData}
                  donut
                  radius={66}
                  innerRadius={36}
                  showText
                  textColor="#FFFFFF"
                  textSize={11}
                />
                <View style={styles.legendCol}>
                  {(['INFO', 'WARNING', 'HIGH', 'CRITICAL'] as const).map((sev) => (
                    <View key={sev} style={styles.legendRow}>
                      <View
                        style={[
                          styles.dot,
                          {
                            backgroundColor:
                              sev === 'INFO'
                                ? colors.primary
                                : sev === 'WARNING'
                                  ? colors.warning
                                  : sev === 'HIGH'
                                    ? colors.high
                                    : colors.error,
                          },
                        ]}
                      />
                      <Text style={styles.legendText}>
                        {mapSeverityLabel(sev)}: {data.severityDistribution[sev]}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            )}
          </View>
        </>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  dayPills: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  dayChip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
  },
  dayChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  dayTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  kpiBox: {
    width: '48.5%',
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    borderTopWidth: 3,
    padding: spacing.md,
    gap: 2,
  },
  kpiNum: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  kpiLabel: {
    fontSize: 12,
    color: colors.textMuted,
    fontWeight: '500',
  },
  recentCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  alertRow: {
    paddingVertical: spacing.sm,
    gap: 4,
  },
  alertRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  alertRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  alertTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  alertMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  chartCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  chartTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  chartSubtitle: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
    marginBottom: spacing.md,
  },
  chartLegendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  legendInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendSmall: {
    fontSize: 12,
    color: colors.textMuted,
  },
  axisLabel: {
    color: colors.textMuted,
    fontSize: 11,
  },
  emptyChart: {
    fontSize: 13,
    color: colors.textMuted,
    paddingVertical: spacing.sm,
  },
  pieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  legendCol: {
    flex: 1,
    gap: spacing.xs,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
});
