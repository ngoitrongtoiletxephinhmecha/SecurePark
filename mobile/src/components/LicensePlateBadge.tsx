import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors, radius, spacing, tabularNumsStyle } from '../theme/tokens';

interface LicensePlateBadgeProps {
  plate: string;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'light' | 'dark';
  style?: StyleProp<ViewStyle>;
}

/**
 * Stylized license plate component inspired by physical vehicle plates,
 * giving immediate visual recognition across tickets, lists, and gate checks.
 */
export function LicensePlateBadge({
  plate,
  size = 'md',
  tone = 'light',
  style,
}: LicensePlateBadgeProps) {
  const isDark = tone === 'dark';

  return (
    <View
      style={[
        styles.container,
        size === 'sm' && styles.containerSm,
        size === 'lg' && styles.containerLg,
        isDark ? styles.containerDark : styles.containerLight,
        style,
      ]}
    >
      <View
        style={[
          styles.stripe,
          isDark ? styles.stripeDark : styles.stripeLight,
        ]}
      >
        <Text style={styles.stripeText}>VN</Text>
      </View>
      <Text
        style={[
          styles.plateText,
          tabularNumsStyle,
          size === 'sm' && styles.textSm,
          size === 'lg' && styles.textLg,
          isDark ? styles.textDark : styles.textLight,
        ]}
        numberOfLines={1}
        maxFontSizeMultiplier={1.25}
      >
        {plate}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.sm,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  containerSm: {
    borderRadius: 7,
    borderWidth: 1,
  },
  containerLg: {
    borderRadius: 10,
    borderWidth: 1.5,
  },
  containerLight: {
    backgroundColor: '#F8FAFC',
    borderColor: '#CBD5E1',
  },
  containerDark: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  stripe: {
    alignSelf: 'stretch',
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stripeLight: {
    backgroundColor: colors.navy,
  },
  stripeDark: {
    backgroundColor: colors.primary,
  },
  stripeText: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 0.5,
  },
  plateText: {
    fontWeight: '800',
    letterSpacing: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    fontSize: 16,
  },
  textSm: {
    fontSize: 14,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    letterSpacing: 0.7,
  },
  textLg: {
    fontSize: 24,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    letterSpacing: 1.5,
  },
  textLight: {
    color: colors.text,
  },
  textDark: {
    color: colors.white,
  },
});
