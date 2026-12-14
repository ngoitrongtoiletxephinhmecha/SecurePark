import { ChevronDown, ChevronUp, Info } from 'lucide-react-native';
import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors, radius, spacing, typography } from '../theme/tokens';

interface InfoTipProps {
  title: string;
  description: string;
}

export function InfoTip({ title, description }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.trigger}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((current) => !current)}
      >
        <Info size={17} color={colors.primary} />
        <Text style={styles.title}>{title}</Text>
        <Chevron size={16} color={colors.primary} />
      </TouchableOpacity>
      {open && <Text style={styles.description}>{description}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    marginVertical: spacing.xs,
  },
  trigger: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  title: {
    ...typography.bodyMedium,
    flex: 1,
    color: colors.primaryDark,
  },
  description: {
    ...typography.body,
    color: colors.primaryDark,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
});
