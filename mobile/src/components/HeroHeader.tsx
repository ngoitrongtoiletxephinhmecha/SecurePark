import { LinearGradient } from 'expo-linear-gradient';
import { ShieldCheck } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, elevation, gradients, radius, spacing } from '../theme/tokens';

interface HeroHeaderProps {
  brandLabel: string;
  title: string;
  subtitle?: string;
  rightAction?: React.ReactNode;
  children?: React.ReactNode;
}

/**
 * Fintech-inspired Navy gradient hero card for primary role dashboards.
 * Anchors the top of the screen with strong hierarchy, subtle glow accents,
 * and optional inline stat chips or glassmorphic action buttons.
 */
export function HeroHeader({
  brandLabel,
  title,
  subtitle,
  rightAction,
  children,
}: HeroHeaderProps) {
  return (
    <LinearGradient
      colors={gradients.heroNavy}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[styles.container, elevation.floating]}
    >
      <View style={styles.glowCircleTop} pointerEvents="none" />
      <View style={styles.glowCircleBottom} pointerEvents="none" />

      <View style={styles.topRow}>
        <View style={styles.brandPill}>
          <ShieldCheck size={13} color="#93C5FD" />
          <Text style={styles.brandText}>{brandLabel}</Text>
        </View>
        {rightAction ? <View style={styles.rightSlot}>{rightAction}</View> : null}
      </View>

      <Text style={styles.title} maxFontSizeMultiplier={1.25}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.subtitle} maxFontSizeMultiplier={1.25}>
          {subtitle}
        </Text>
      ) : null}

      {children ? <View style={styles.footerSlot}>{children}</View> : null}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: radius.primaryCard,
    padding: spacing.gutter,
    marginBottom: spacing.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  glowCircleTop: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(59, 130, 246, 0.22)',
  },
  glowCircleBottom: {
    position: 'absolute',
    bottom: -55,
    left: -25,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(147, 197, 253, 0.08)',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  brandPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  brandText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DBEAFE',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  rightSlot: {
    flexShrink: 0,
  },
  title: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.navyTextMuted,
    marginTop: 4,
  },
  footerSlot: {
    marginTop: spacing.lg,
  },
});
