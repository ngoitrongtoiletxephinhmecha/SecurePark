import { Shield } from 'lucide-react-native';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radius, spacing } from '../theme/tokens';

/**
 * Covers sensitive UI when the app transitions to inactive/background state
 * so OS app-switcher previews do not expose QR tickets or personal details.
 */
export function PrivacyShieldOverlay({ visible }: { visible: boolean }) {
  if (!visible) {
    return null;
  }

  return (
    <View style={styles.overlay}>
      <View style={styles.iconCircle}>
        <Shield size={44} color={colors.primary} />
      </View>
      <Text style={styles.title}>SecurePark</Text>
      <Text style={styles.subtitle}>Nội dung vé QR và tài khoản đang được che bảo vệ</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 9999,
    gap: spacing.sm,
    padding: spacing.xl,
  },
  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: radius.full,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: 14,
    color: colors.textMuted,
    textAlign: 'center',
  },
});
