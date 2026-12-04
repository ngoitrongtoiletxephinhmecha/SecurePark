import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, elevation, radius, spacing } from '../theme/tokens';
import { AppButton } from './AppButton';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  detailBadge?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Accessible cross-platform modal confirmation dialog that prevents double submission
 * while mutations are in progress.
 */
export function ConfirmDialog({
  visible,
  title,
  message,
  detailBadge,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!loading) onCancel();
      }}
    >
      <Pressable
        style={styles.backdrop}
        onPress={() => {
          if (!loading) onCancel();
        }}
      >
        <Pressable style={[styles.dialog, elevation.floating]} onPress={() => {}}>
          <Text style={styles.title} maxFontSizeMultiplier={1.35}>
            {title}
          </Text>
          {detailBadge ? (
            <View style={styles.detailBox}>
              <Text style={styles.detailText}>{detailBadge}</Text>
            </View>
          ) : null}
          <Text style={styles.message} maxFontSizeMultiplier={1.35}>
            {message}
          </Text>
          <View style={styles.actions}>
            <AppButton
              title={cancelLabel}
              variant="outline"
              disabled={loading}
              onPress={onCancel}
              style={styles.btn}
            />
            <AppButton
              title={confirmLabel}
              variant={destructive ? 'danger' : 'primary'}
              loading={loading}
              onPress={onConfirm}
              style={styles.btn}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(16, 32, 60, 0.55)',
    justifyContent: 'center',
    padding: spacing.gutter,
  },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  detailBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.navy,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: colors.textMuted,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  btn: {
    flex: 1,
  },
});
