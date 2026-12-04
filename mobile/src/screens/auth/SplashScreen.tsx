import { LinearGradient } from 'expo-linear-gradient';
import { ShieldCheck } from 'lucide-react-native';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { colors, gradients, radius, spacing } from '../../theme/tokens';

export function SplashScreen() {
  const pulse = useRef(new Animated.Value(0.92)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.05,
          duration: 1100,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.92,
          duration: 1100,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <LinearGradient
      colors={gradients.heroNavy}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.container}
    >
      <View style={styles.orbTop} pointerEvents="none" />
      <View style={styles.orbBottom} pointerEvents="none" />

      <Animated.View style={[styles.halo, { transform: [{ scale: pulse }] }]}>
        <View style={styles.logoMark}>
          <ShieldCheck size={38} color={colors.white} />
        </View>
      </Animated.View>

      <Text style={styles.title}>SecurePark</Text>
      <Text style={styles.subtitle}>Quản lý gửi & nhận xe bằng QR an toàn</Text>

      <View style={styles.loaderWrap}>
        <ActivityIndicator size="small" color="#93C5FD" />
        <Text style={styles.loaderText}>Đang khởi tạo phiên bảo mật...</Text>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    position: 'relative',
    overflow: 'hidden',
  },
  orbTop: {
    position: 'absolute',
    top: -80,
    right: -60,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(37, 99, 235, 0.22)',
  },
  orbBottom: {
    position: 'absolute',
    bottom: -90,
    left: -70,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(147, 197, 253, 0.08)',
  },
  halo: {
    width: 96,
    height: 96,
    borderRadius: 30,
    backgroundColor: 'rgba(59, 130, 246, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.25)',
  },
  logoMark: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 30,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 14,
    color: colors.navyTextMuted,
    marginTop: spacing.xs,
    textAlign: 'center',
  },
  loaderWrap: {
    marginTop: spacing.xxl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  loaderText: {
    fontSize: 13,
    fontWeight: '500',
    color: '#DBEAFE',
  },
});
