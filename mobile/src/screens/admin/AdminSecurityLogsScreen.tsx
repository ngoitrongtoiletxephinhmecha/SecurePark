import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react-native';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { PageHeader } from '../../components/PageHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { securityApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { SecurityEventType, SecuritySeverity } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

const SEVERITIES: Array<SecuritySeverity | 'ALL'> = ['ALL', 'INFO', 'WARNING', 'HIGH', 'CRITICAL'];
const EVENT_FILTERS: Array<SecurityEventType | 'ALL'> = [
  'ALL',
  'LOGIN_FAILED',
  'ACCOUNT_TEMP_LOCKED',
  'PASSWORD_CHANGED',
  'ADMIN_PASSWORD_RESET',
  'MFA_ENABLED',
  'MFA_DISABLED',
  'MFA_CHALLENGE_FAILED',
  'MFA_RECOVERY_CODE_USED',
  'QR_INVALID',
  'QR_REPLAY',
  'CHECK_OUT_PLATE_MISMATCH',
  'ACCESS_DENIED',
  'RATE_LIMIT_HIT',
  'REFRESH_REUSE_DETECTED',
];

function mapSeverityBadge(severity: SecuritySeverity) {
  switch (severity) {
    case 'CRITICAL':
      return { label: 'KHẨN CẤP', tone: 'error' as const, accent: colors.error };
    case 'HIGH':
      return { label: 'CAO', tone: 'error' as const, accent: colors.high };
    case 'WARNING':
      return { label: 'CẢNH BÁO', tone: 'warning' as const, accent: colors.warning };
    default:
      return { label: 'THÔNG TIN', tone: 'primary' as const, accent: colors.primary };
  }
}

export function AdminSecurityLogsScreen() {
  const [page, setPage] = useState(1);
  const [severity, setSeverity] = useState<SecuritySeverity | 'ALL'>('ALL');
  const [eventType, setEventType] = useState<SecurityEventType | 'ALL'>('ALL');
  const [daysWindow, setDaysWindow] = useState<number | null>(7);
  const [search, setSearch] = useState('');

  const fromIso = daysWindow
    ? new Date(Date.now() - daysWindow * 24 * 60 * 60 * 1000).toISOString()
    : undefined;

  const logsQuery = useQuery({
    queryKey: ['security', 'logs', page, severity, eventType, daysWindow, search],
    queryFn: () =>
      securityApi.listLogs({
        page,
        limit: 15,
        severity: severity === 'ALL' ? undefined : severity,
        eventType: eventType === 'ALL' ? undefined : eventType,
        from: fromIso,
        search: search.trim() || undefined,
      }),
    placeholderData: (previous) => previous,
  });

  const logs = logsQuery.data?.data ?? [];
  const meta = logsQuery.data?.meta;

  return (
    <ScreenContainer
      refreshing={logsQuery.isRefetching}
      onRefresh={() => void logsQuery.refetch()}
    >
      <PageHeader
        brandLabel="Giám sát"
        title="Nhật ký bảo mật"
        subtitle="Theo dõi sự kiện xác thực, vé QR và kiểm soát truy cập"
      />

      <View style={styles.searchBox}>
        <Search size={18} color={colors.textSubtle} />
        <TextInput
          value={search}
          onChangeText={(text) => {
            setSearch(text);
            setPage(1);
          }}
          placeholder="Tìm theo mô tả hoặc requestId..."
          placeholderTextColor={colors.textSubtle}
          style={styles.searchInput}
        />
        {search.length > 0 ? (
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => {
              setSearch('');
              setPage(1);
            }}
            accessibilityLabel="Xóa từ khóa tìm kiếm"
          >
            <X size={16} color={colors.textMuted} />
          </TouchableOpacity>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
        {([7, 30, null] as const).map((d) => (
          <TouchableOpacity
            key={String(d)}
            onPress={() => {
              setDaysWindow(d);
              setPage(1);
            }}
            style={[styles.chip, daysWindow === d && styles.chipActive]}
          >
            <Text style={[styles.chipText, daysWindow === d && styles.chipTextActive]}>
              {d ? `${d} ngày` : 'Tất cả ngày'}
            </Text>
          </TouchableOpacity>
        ))}
        {SEVERITIES.map((s) => (
          <TouchableOpacity
            key={s}
            onPress={() => {
              setSeverity(s);
              setPage(1);
            }}
            style={[styles.chip, severity === s && styles.chipActive]}
          >
            <Text style={[styles.chipText, severity === s && styles.chipTextActive]}>
              {s === 'ALL' ? 'Mọi mức' : mapSeverityBadge(s).label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
        {EVENT_FILTERS.map((ev) => (
          <TouchableOpacity
            key={ev}
            onPress={() => {
              setEventType(ev);
              setPage(1);
            }}
            style={[styles.chip, eventType === ev && styles.chipActive]}
          >
            <Text style={[styles.chipText, eventType === ev && styles.chipTextActive]}>
              {ev === 'ALL' ? 'Mọi loại sự kiện' : ev}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {logsQuery.isRefetching && logsQuery.data ? (
        <Text style={styles.refetchHint}>Đang cập nhật nhật ký...</Text>
      ) : null}

      {logsQuery.isLoading && !logsQuery.data ? (
        <LoadingView message="Đang tải nhật ký bảo mật..." skeletonCount={4} />
      ) : logsQuery.isError && !logsQuery.data ? (
        <ErrorView
          message={extractApiError(logsQuery.error).message}
          onRetry={() => void logsQuery.refetch()}
        />
      ) : logs.length === 0 ? (
        <EmptyView
          title="Không có bản ghi phù hợp"
          description="Thử thay đổi bộ lọc ngày, loại sự kiện hoặc mức độ."
        />
      ) : (
        <View style={styles.listGap}>
          {logs.map((log) => {
            const sevBadge = mapSeverityBadge(log.severity);
            return (
              <View
                key={log.id}
                style={[styles.card, elevation.card, { borderLeftColor: sevBadge.accent }]}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.eventType} numberOfLines={1}>
                    {log.eventType}
                  </Text>
                  <StatusBadge label={sevBadge.label} tone={sevBadge.tone} />
                </View>
                <Text style={styles.desc}>{log.description}</Text>
                <Text style={styles.meta}>
                  {log.user ? `${log.user.email} (${log.user.role})` : 'Ẩn danh'} · IP{' '}
                  {log.ipAddress ?? '—'}
                </Text>
                <Text style={[styles.metaSub, tabularNumsStyle]}>
                  {formatUtcToLocal(log.createdAt)} · Req: {log.requestId?.slice(0, 8) ?? '—'}
                </Text>
              </View>
            );
          })}

          {meta && meta.totalPages > 1 ? (
            <View style={styles.pagination}>
              <AppButton
                title="Trước"
                variant="outline"
                disabled={page <= 1 || logsQuery.isFetching}
                onPress={() => setPage((p) => Math.max(1, p - 1))}
                style={styles.pageBtn}
              />
              <Text style={styles.pageText}>
                Trang {page} / {meta.totalPages} ({meta.total})
              </Text>
              <AppButton
                title="Sau"
                variant="outline"
                disabled={page >= meta.totalPages || logsQuery.isFetching}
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
  chipScroll: {
    marginBottom: spacing.sm,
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
  refetchHint: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600',
    marginBottom: spacing.sm,
  },
  listGap: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    padding: spacing.md,
    gap: 4,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  eventType: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: colors.navy,
  },
  desc: {
    fontSize: 14,
    color: colors.text,
    lineHeight: 20,
  },
  meta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  metaSub: {
    fontSize: 12,
    color: colors.textSubtle,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    gap: spacing.sm,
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
