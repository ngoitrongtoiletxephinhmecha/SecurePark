import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing, typography } from '../theme/tokens';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  brandLabel?: string;
  rightAction?: React.ReactNode;
}

export function PageHeader({ title, subtitle, brandLabel, rightAction }: PageHeaderProps) {
  return (
    <View style={styles.container}>
      <View style={styles.left}>
        {brandLabel ? (
          <View style={styles.brandBadge}>
            <Text style={styles.brandText}>{brandLabel}</Text>
          </View>
        ) : null}
        <Text style={typography.screenTitle} maxFontSizeMultiplier={1.4}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} maxFontSizeMultiplier={1.35}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightAction ? <View style={styles.right}>{rightAction}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  left: {
    flex: 1,
    gap: spacing.xs,
  },
  right: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  brandBadge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    marginBottom: 2,
  },
  brandText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    letterSpacing: 0.3,
  },
  subtitle: {
    ...typography.caption,
    fontSize: 14,
    lineHeight: 20,
  },
});
