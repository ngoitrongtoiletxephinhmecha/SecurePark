import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GuideCard } from './GuideCard';
import { useGuide } from '../context/GuideContext';
import { colors, radius, spacing } from '../theme/tokens';

/**
 * Elevated modern bottom tab bar with soft-blue pill active indicator,
 * subtle top bar accent, safe area inset, and >= 48dp accessible touch targets.
 */
export function AppTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { step, index: guideIndex, total, move, dismiss } = useGuide();
  const guideTarget = state.routes.find((route) => route.name === step?.tab);

  const tabBar = (
    <View
      style={[
        styles.container,
        {
          paddingBottom: Math.max(insets.bottom, spacing.sm),
        },
      ]}
    >
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const label =
          typeof options.tabBarLabel === 'string'
            ? options.tabBarLabel
            : typeof options.title === 'string'
              ? options.title
              : route.name;

        const isFocused = state.index === index;
        const isGuideTarget = guideTarget?.key === route.key;

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        const onLongPress = () => {
          navigation.emit({
            type: 'tabLongPress',
            target: route.key,
          });
        };

        const tintColor = isFocused ? colors.primary : colors.textSubtle;

        return (
          <TouchableOpacity
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={isFocused ? { selected: true } : {}}
            accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
            onPress={onPress}
            onLongPress={onLongPress}
            style={[
              styles.tabItem,
              isFocused && styles.tabItemActive,
              isGuideTarget && styles.tabItemGuide,
            ]}
            activeOpacity={0.82}
          >
            <View style={[styles.topPill, isFocused && styles.topPillActive]} />
            {options.tabBarIcon
              ? options.tabBarIcon({
                  focused: isFocused,
                  color: tintColor,
                  size: 20,
                })
              : null}
            <Text
              style={[styles.label, isFocused && styles.labelActive]}
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  if (!step || !guideTarget) return tabBar;

  return (
    <View>
      <GuideCard
        index={guideIndex}
        total={total}
        title={step.title}
        instructions={step.instructions}
        note={step.note}
        onSkip={dismiss}
        onBack={() => move(-1)}
        onNext={guideIndex === total - 1 ? dismiss : () => move(1)}
      />
      <View style={styles.guidePointers} pointerEvents="none" accessibilityElementsHidden>
        {state.routes.map((route) => (
          <View key={route.key} style={styles.guidePointerSlot}>
            {route.key === guideTarget.key && <View style={styles.guidePointer} />}
          </View>
        ))}
      </View>
      {tabBar}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: '#E5ECF6',
    paddingTop: spacing.xs,
    paddingHorizontal: spacing.sm,
    gap: 4,
    ...Platform.select({
      ios: {
        shadowColor: '#0B172E',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.06,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
      default: {},
    }),
  },
  tabItem: {
    flex: 1,
    minHeight: 54,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 3,
    position: 'relative',
  },
  tabItemActive: {
    backgroundColor: colors.primarySoft,
  },
  tabItemGuide: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
    borderWidth: 1,
  },
  guidePointers: {
    flexDirection: 'row',
    paddingHorizontal: spacing.sm,
    gap: 4,
  },
  guidePointerSlot: {
    flex: 1,
    alignItems: 'center',
  },
  guidePointer: {
    width: 0,
    height: 0,
    borderTopWidth: 8,
    borderTopColor: colors.primary,
    borderLeftWidth: 8,
    borderLeftColor: 'transparent',
    borderRightWidth: 8,
    borderRightColor: 'transparent',
  },
  topPill: {
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginBottom: 2,
  },
  topPillActive: {
    backgroundColor: colors.primary,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSubtle,
  },
  labelActive: {
    color: colors.primary,
    fontWeight: '700',
  },
});
