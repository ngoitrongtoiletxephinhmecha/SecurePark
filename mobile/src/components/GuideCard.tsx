import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { colors, elevation, radius, spacing, typography } from '../theme/tokens';
import { AppButton } from './AppButton';

interface GuideCardProps {
  index: number;
  total: number;
  title: string;
  instructions: readonly string[];
  note: string;
  onSkip: () => void;
  onBack: () => void;
  onNext: () => void;
}

export function GuideCard({
  index,
  total,
  title,
  instructions,
  note,
  onSkip,
  onBack,
  onNext,
}: GuideCardProps) {
  const { height } = useWindowDimensions();
  return (
    <View style={[styles.card, elevation.floating]}>
      <View style={styles.heading}>
        <Text style={styles.progress} accessibilityLiveRegion="polite">
          Bước {index + 1}/{total}
        </Text>
        <TouchableOpacity onPress={onSkip} style={styles.skip} accessibilityRole="button">
          <Text style={styles.skipLabel}>Bỏ qua</Text>
        </TouchableOpacity>
      </View>
      <Text accessibilityRole="header" style={typography.sectionTitle}>
        {title}
      </Text>
      <ScrollView
        key={index}
        style={[styles.body, { maxHeight: height * 0.4 }]}
        contentContainerStyle={styles.instructions}
      >
        {index === 0 && (
          <Text style={typography.caption}>Chạm mục có viền xanh để mở màn hình tương ứng.</Text>
        )}
        {instructions.map((instruction, position) => (
          <Text key={instruction} style={typography.body}>
            <Text style={styles.number}>{position + 1}. </Text>
            {instruction}
          </Text>
        ))}
        <Text style={styles.note}>{note}</Text>
      </ScrollView>
      <View style={styles.actions}>
        {index > 0 && (
          <AppButton title="Quay lại" variant="outline" style={styles.action} onPress={onBack} />
        )}
        <AppButton
          title={index === total - 1 ? 'Hoàn tất' : 'Tiếp theo'}
          style={styles.action}
          onPress={onNext}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: spacing.sm,
    marginHorizontal: spacing.gutter,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.primary,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  progress: {
    ...typography.caption,
    color: colors.primaryDark,
    fontWeight: '700',
  },
  skip: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  skipLabel: {
    ...typography.bodyMedium,
    color: colors.primaryDark,
  },
  body: {
    flexGrow: 0,
  },
  instructions: {
    gap: spacing.sm,
  },
  number: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  note: {
    ...typography.caption,
    backgroundColor: colors.primarySoft,
    padding: spacing.sm,
    borderRadius: radius.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  action: {
    flex: 1,
  },
});
