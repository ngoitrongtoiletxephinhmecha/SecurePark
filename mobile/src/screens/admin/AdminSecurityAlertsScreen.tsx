import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCheck, CheckCircle2, Eye } from 'lucide-react-native';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { securityApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { AlertStatus, SecuritySeverity } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

const STATUSES: Array<AlertStatus | 'ALL'> = ['ALL', 'OPEN', 'ACKNOWLEDGED', 'RESOLVED'];
const SEVERITIES: Array<SecuritySeverity | 'ALL'> = ['ALL', 'WARNING', 'HIGH', 'CRITICAL'];

function mapStatusBadge(status: AlertStatus) {
  if (status === 'OPEN') return { label: 'MỞ', tone: 'error' as const };
  if (status === 'ACKNOWLEDGED') return { label: 'ĐÃ GHI NHẬN', tone: 'warning' as const };
  return { label: 'ĐÃ XỬ LÝ', tone: 'success' as const };
}

function mapSeverityBadge(severity: SecuritySeverity) {
  if (severity === 'CRITICAL')
    return { label: 'KHẨN CẤP', tone: 'error' as const, accent: colors.error };
  if (severity === 'HIGH')
    return { label: 'CAO', tone: 'error' as const, accent: colors.high };
  if (severity === 'WARNING')
    return { label: 'CẢNH BÁO', tone: 'warning' as const, accent: colors.warning };
  return { label: 'THÔNG TIN', tone: 'primary' as const, accent: colors.primary };
}

interface PendingAlertAction {
  id: string;
  title: string;
  nextStatus: AlertStatus;
}

export function AdminSecurityAlertsScreen() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<AlertStatus | 'ALL'>('ALL');
  const [severity, setSeverity] = useState<SecuritySeverity | 'ALL'>('ALL');
  const [pendingAction, setPendingAction] = useState<PendingAlertAction | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const alertsQuery = useQuery({
    queryKey: ['security', 'alerts', page, status, severity],
    queryFn: () =>
      securityApi.listAlerts({
        page,
        limit: 15,
        status: status === 'ALL' ? undefined : status,
        severity: severity === 'ALL' ? undefined : severity,
      }),
    placeholderData: (previous) => previous,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, nextStatus }: PendingAlertAction) =>
      securityApi.updateAlertStatus(id, {
        status: nextStatus,
        resolutionNote: `Updated to ${nextStatus} via Admin mobile`,
      }),
    onSuccess: (_updated, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['security'] });
      setPendingAction(null);
      setBanner({
        type: 'success',
        message: `Đã chuyển cảnh báo "${variables.title}" sang trạng thái ${mapStatusBadge(variables.nextStatus).label}.`,
      });
    },
    onError: (err) => {
      setPendingAction(null);
      setBanner({
        type: 'error',
        message: extractApiError(err).message,
      });
    },
  });

  const alerts = alertsQuery.data?.data ?? [];
  const meta = alertsQuery.data?.meta;

  return (
    <ScreenContainer
      refreshing={alertsQuery.isRefetching}
      onRefresh={() => void alertsQuery.refetch()}
    >
      <PageHeader
        brandLabel="An ninh"
        title="Cảnh báo bảo mật"
        subtitle="Theo dõi và cập nhật trạng thái xử lý sự cố"
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
        {STATUSES.map((st) => (
          <TouchableOpacity
            key={st}
            onPress={() => {
              setStatus(st);
              setPage(1);
            }}
            style={[styles.chip, status === st && styles.chipActive]}
          >
            <Text style={[styles.chipText, status === st && styles.chipTextActive]}>
              {st === 'ALL' ? 'Mọi trạng thái' : mapStatusBadge(st).label}
            </Text>
          </TouchableOpacity>
        ))}
        {SEVERITIES.map((sev) => (
          <TouchableOpacity
            key={sev}
            onPress={() => {
              setSeverity(sev);
              setPage(1);
            }}
            style={[styles.chip, severity === sev && styles.chipActive]}
          >
            <Text style={[styles.chipText, severity === sev && styles.chipTextActive]}>
              {sev === 'ALL' ? 'Mọi mức' : mapSeverityBadge(sev).label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {banner ? (
        <View
          style={[
            styles.feedbackBanner,
            banner.type === 'success' ? styles.bannerSuccess : styles.bannerError,
          ]}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 size={18} color={colors.success} />
          ) : (
            <AlertCircle size={18} color={colors.error} />
          )}
          <Text
            style={[
              styles.bannerText,
              { color: banner.type === 'success' ? colors.success : colors.error },
            ]}
          >
            {banner.message}
          </Text>
        </View>
      ) : null}

      {alertsQuery.isRefetching && alertsQuery.data ? (
        <Text style={styles.refetchHint}>Đang cập nhật danh sách cảnh báo...</Text>
      ) : null}

      {alertsQuery.isLoading && !alertsQuery.data ? (
        <LoadingView message="Đang tải cảnh báo..." skeletonCount={4} />
      ) : alertsQuery.isError && !alertsQuery.data ? (
        <ErrorView
          message={extractApiError(alertsQuery.error).message}
          onRetry={() => void alertsQuery.refetch()}
        />
      ) : alerts.length === 0 ? (
        <EmptyView
          title="Không có cảnh báo"
          description="Không có cảnh báo bảo mật khớp bộ lọc hiện tại."
        />
      ) : (
        <View style={styles.listGap}>
          {alerts.map((item) => {
            const stBadge = mapStatusBadge(item.status);
            const sevBadge = mapSeverityBadge(item.severity);

            return (
              <View
                key={item.id}
                style={[styles.card, elevation.card, { borderLeftColor: sevBadge.accent }]}
              >
                <View style={styles.badgesRow}>
                  <StatusBadge label={sevBadge.label} tone={sevBadge.tone} />
                  <StatusBadge label={stBadge.label} tone={stBadge.tone} />
                </View>

                <Text style={styles.alertTitle}>{item.title}</Text>
                <Text style={styles.desc}>{item.description}</Text>

                <Text style={[styles.meta, tabularNumsStyle]}>
                  {item.alertType} · {item.eventCount} sự kiện · Gần nhất:{' '}
                  {formatUtcToLocal(item.lastSeenAt)}
                </Text>

                {item.handledBy ? (
                  <Text style={styles.metaSub}>
                    Xử lý bởi {item.handledBy.fullName} ({formatUtcToLocal(item.handledAt)})
                  </Text>
                ) : null}

                <View style={styles.actionsRow}>
                  {item.status === 'OPEN' ? (
                    <AppButton
                      title="Ghi nhận"
                      variant="outline"
                      style={styles.actionBtn}
                      disabled={updateMutation.isPending}
                      onPress={() =>
                        setPendingAction({
                          id: item.id,
                          title: item.title,
                          nextStatus: 'ACKNOWLEDGED',
                        })
                      }
                      icon={<Eye size={15} color={colors.primary} />}
                    />
                  ) : null}

                  {item.status !== 'RESOLVED' ? (
                    <AppButton
                      title="Đã xử lý"
                      variant="primary"
                      style={styles.actionBtn}
                      disabled={updateMutation.isPending}
                      onPress={() =>
                        setPendingAction({
                          id: item.id,
                          title: item.title,
                          nextStatus: 'RESOLVED',
                        })
                      }
                      icon={<CheckCheck size={15} color="#FFFFFF" />}
                    />
                  ) : (
                    <AppButton
                      title="Mở lại"
                      variant="secondary"
                      style={styles.actionBtn}
                      disabled={updateMutation.isPending}
                      onPress={() =>
                        setPendingAction({
                          id: item.id,
                          title: item.title,
                          nextStatus: 'OPEN',
                        })
                      }
                    />
                  )}
                </View>
              </View>
            );
          })}

          {meta && meta.totalPages > 1 ? (
            <View style={styles.pagination}>
              <AppButton
                title="Trước"
                variant="outline"
                disabled={page <= 1 || alertsQuery.isFetching}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
                style={styles.pageBtn}
              />
              <Text style={styles.pageText}>
                Trang {page} / {meta.totalPages}
              </Text>
              <AppButton
                title="Sau"
                variant="outline"
                disabled={page >= meta.totalPages || alertsQuery.isFetching}
                onPress={() => setPage((p) => p + 1)}
                style={styles.pageBtn}
              />
            </View>
          ) : null}
        </View>
      )}

      <ConfirmDialog
        visible={Boolean(pendingAction)}
        title="Cập nhật trạng thái cảnh báo"
        message={
          pendingAction
            ? `Chuyển cảnh báo "${pendingAction.title}" sang trạng thái ${mapStatusBadge(pendingAction.nextStatus).label}?`
            : ''
        }
        confirmLabel="Xác nhận"
        loading={updateMutation.isPending}
        onCancel={() => {
          if (!updateMutation.isPending) {
            setPendingAction(null);
          }
        }}
        onConfirm={() => {
          if (pendingAction && !updateMutation.isPending) {
            updateMutation.mutate(pendingAction);
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  chipScroll: {
    marginBottom: spacing.md,
  },
  chip: {
    minHeight: 38,
    paddingHorizontal: spacing.md,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  chipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  chipTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  feedbackBanner: {
    borderRadius: radius.md,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  bannerSuccess: {
    backgroundColor: colors.successSoft,
  },
  bannerError: {
    backgroundColor: colors.errorSoft,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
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
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: 6,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  desc: {
    fontSize: 13,
    color: colors.text,
    lineHeight: 19,
  },
  meta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  metaSub: {
    fontSize: 12,
    color: colors.textSubtle,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionBtn: {
    flex: 1,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
  },
  pageBtn: {
    minWidth: 92,
  },
  pageText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
});
