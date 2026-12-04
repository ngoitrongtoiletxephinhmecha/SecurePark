import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { colors, elevation, radius, spacing } from '../theme/tokens';

interface SkeletonCardProps {
  lines?: number;
}

/**
 * Animated shimmer-pulse placeholder card while data is loading.
 */
export function SkeletonCard({ lines = 3 }: SkeletonCardProps) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={[styles.card, elevation.card]}>
      <View style={styles.headerRow}>
        <Animated.View style={[styles.titleBar, { opacity: pulse }]} />
        <Animated.View style={[styles.badgeBar, { opacity: pulse }]} />
      </View>
      {Array.from({ length: Math.max(1, lines - 1) }).map((_, index) => (
        <Animated.View
          key={index}
          style={[
            styles.line,
            index === lines - 2 && styles.lineShort,
            { opacity: pulse },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  titleBar: {
    width: '48%',
    height: 22,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  badgeBar: {
    width: 78,
    height: 22,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceMuted,
  },
  line: {
    width: '86%',
    height: 13,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  lineShort: {
    width: '56%',
  },
});
