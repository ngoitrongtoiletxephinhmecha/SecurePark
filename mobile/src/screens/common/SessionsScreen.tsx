import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, Smartphone, Trash2 } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { InfoTip } from '../../components/InfoTip';
import { ScreenContainer } from '../../components/ScreenContainer';
import { EmptyView, ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { sessionsApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing } from '../../theme/tokens';
import { LoginSessionItem } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

export function SessionsScreen() {
  const queryClient = useQueryClient();
  const [confirmTarget, setConfirmTarget] = useState<LoginSessionItem | 'ALL_OTHERS' | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );

  const sessionsQuery = useQuery({
    queryKey: ['sessions'],
    queryFn: () => sessionsApi.listOwn(),
  });

  const revokeOneMutation = useMutation({
    mutationFn: (sessionId: string) => sessionsApi.revokeOne(sessionId),
    onSuccess: () => {
      setConfirmTarget(null);
      setFeedback({ tone: 'success', text: 'Đã thu hồi phiên đăng nhập thành công.' });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => {
      setConfirmTarget(null);
      setFeedback({ tone: 'error', text: extractApiError(err).message });
    },
  });

  const revokeOthersMutation = useMutation({
    mutationFn: () => sessionsApi.revokeAll(true),
    onSuccess: (res) => {
      setConfirmTarget(null);
      setFeedback({
        tone: 'success',
        text: `Đã thu hồi ${res.revokedCount} phiên đăng nhập trên thiết bị khác.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
    onError: (err) => {
      setConfirmTarget(null);
      setFeedback({ tone: 'error', text: extractApiError(err).message });
    },
  });

  const sessions = sessionsQuery.data ?? [];
  const otherActiveCount = sessions.filter((s) => s.isActive && !s.isCurrent).length;
  const isMutating = revokeOneMutation.isPending || revokeOthersMutation.isPending;

  return (
    <ScreenContainer
      includeBottomInset
      refreshing={sessionsQuery.isRefetching}
      onRefresh={() => void sessionsQuery.refetch()}
    >
      {feedback ? (
        <View
          style={[
            styles.feedbackBox,
            feedback.tone === 'success' ? styles.feedbackSuccess : styles.feedbackError,
          ]}
        >
          <Text
            style={feedback.tone === 'success' ? styles.feedbackSuccessText : styles.feedbackErrorText}
          >
            {feedback.text}
          </Text>
        </View>
      ) : null}

      <View style={styles.topAction}>
        <AppButton
          title={`Thu hồi tất cả phiên khác (${otherActiveCount})`}
          variant="outline"
          disabled={otherActiveCount === 0 || isMutating}
          onPress={() => setConfirmTarget('ALL_OTHERS')}
        />
        <InfoTip
          title="Thu hồi phiên là gì?"
          description="Thiết bị có phiên bị thu hồi sẽ phải đăng nhập lại. Nút thu hồi tất cả phiên khác giữ phiên trên thiết bị bạn đang dùng."
        />
      </View>

      {sessionsQuery.isLoading && !sessionsQuery.data ? (
        <LoadingView message="Đang tải danh sách phiên đăng nhập..." />
      ) : sessionsQuery.isError && !sessionsQuery.data ? (
        <ErrorView
          message={extractApiError(sessionsQuery.error).message}
          onRetry={() => void sessionsQuery.refetch()}
        />
      ) : sessions.length === 0 ? (
        <EmptyView title="Không có phiên nào" description="Chưa ghi nhận phiên đăng nhập nào." />
      ) : (
        sessions.map((item) => (
          <View key={item.id} style={[styles.card, elevation.card]}>
            <View style={styles.rowBetween}>
              <View style={styles.deviceRow}>
                {item.deviceLabel.toLowerCase().includes('android') ||
                item.deviceLabel.toLowerCase().includes('ios') ? (
                  <Smartphone size={20} color={colors.primary} />
                ) : (
                  <Laptop size={20} color={colors.primary} />
                )}
                <Text style={styles.deviceTitle} numberOfLines={1}>
                  {item.deviceLabel}
                </Text>
              </View>
              <StatusBadge
                label={
                  item.isCurrent ? 'Hiện tại' : item.isActive ? 'Đang hoạt động' : 'Đã thu hồi'
                }
                tone={item.isCurrent ? 'primary' : item.isActive ? 'success' : 'neutral'}
              />
            </View>

            <Text style={styles.meta}>Hoạt động gần nhất: {formatUtcToLocal(item.lastSeenAt)}</Text>
            <Text style={styles.meta}>Hết hạn: {formatUtcToLocal(item.expiresAt)}</Text>

            {item.isActive && !item.isCurrent ? (
              <AppButton
                title="Thu hồi phiên này"
                variant="danger"
                style={styles.revokeBtn}
                disabled={isMutating}
                onPress={() => setConfirmTarget(item)}
                icon={<Trash2 size={16} color={colors.white} />}
              />
            ) : null}
          </View>
        ))
      )}

      <ConfirmDialog
        visible={confirmTarget !== null}
        title={
          confirmTarget === 'ALL_OTHERS'
            ? 'Thu hồi tất cả phiên khác'
            : 'Thu hồi phiên đăng nhập'
        }
        detailBadge={
          confirmTarget === 'ALL_OTHERS'
            ? `${otherActiveCount} phiên trên thiết bị khác`
            : confirmTarget?.deviceLabel
        }
        message={
          confirmTarget === 'ALL_OTHERS'
            ? 'Mọi thiết bị khác ngoài thiết bị hiện tại sẽ bị đăng xuất ngay lập tức.'
            : 'Thiết bị này sẽ mất quyền truy cập ngay sau khi thu hồi.'
        }
        confirmLabel="Thu hồi"
        destructive
        loading={isMutating}
        onCancel={() => setConfirmTarget(null)}
        onConfirm={() => {
          if (confirmTarget === 'ALL_OTHERS') {
            revokeOthersMutation.mutate();
          } else if (confirmTarget) {
            revokeOneMutation.mutate(confirmTarget.id);
          }
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  feedbackBox: {
    borderRadius: radius.button,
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
  topAction: {
    marginBottom: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
  },
  deviceTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    flex: 1,
  },
  meta: {
    fontSize: 13,
    color: colors.textMuted,
  },
  revokeBtn: {
    marginTop: spacing.sm,
  },
});
