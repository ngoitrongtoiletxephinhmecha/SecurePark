import { AlertTriangle, Inbox } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, elevation, radius, spacing } from '../theme/tokens';
import { AppButton } from './AppButton';
import { SkeletonCard } from './SkeletonCard';

export function LoadingView({
  message = 'Đang tải dữ liệu...',
  skeletonCount = 2,
}: {
  message?: string;
  skeletonCount?: number;
}) {
  return (
    <View style={styles.loadingWrap}>
      <Text style={styles.loadingText}>{message}</Text>
      {Array.from({ length: skeletonCount }).map((_, idx) => (
        <SkeletonCard key={idx} />
      ))}
    </View>
  );
}

export function EmptyView({
  title,
  description,
  actionTitle,
  onAction,
  icon,
}: {
  title: string;
  description: string;
  actionTitle?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
}) {
  return (
    <View style={[styles.card, elevation.card]}>
      <View style={styles.iconCircle}>
        {icon ?? <Inbox size={28} color={colors.textMuted} />}
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={1.35}>
        {title}
      </Text>
      <Text style={styles.description} maxFontSizeMultiplier={1.3}>
        {description}
      </Text>
      {actionTitle && onAction ? (
        <AppButton title={actionTitle} onPress={onAction} style={styles.button} />
      ) : null}
    </View>
  );
}

export function ErrorView({
  message,
  onRetry,
  title = 'Không thể tải dữ liệu',
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <View style={[styles.card, styles.errorCard, elevation.card]}>
      <View style={[styles.iconCircle, styles.errorCircle]}>
        <AlertTriangle size={28} color={colors.error} />
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={1.35}>
        {title}
      </Text>
      <Text style={styles.description} maxFontSizeMultiplier={1.3}>
        {message}
      </Text>
      {onRetry ? (
        <AppButton title="Thử lại" onPress={onRetry} variant="outline" style={styles.button} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  loadingWrap: {
    gap: spacing.xs,
  },
  loadingText: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  errorCard: {
    borderColor: '#FECACA',
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  errorCircle: {
    backgroundColor: colors.errorSoft,
  },
  title: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  description: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  button: {
    marginTop: spacing.sm,
    minWidth: 160,
  },
});
