import { LinearGradient } from 'expo-linear-gradient';
import { Bike, Car, Clock, QrCode, Timer } from 'lucide-react-native';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import {
  colors,
  elevation,
  gradients,
  radius,
  spacing,
  tabularNumsStyle,
} from '../theme/tokens';
import { ParkingSessionItem } from '../types/api';
import {
  formatDurationBetween,
  formatUtcToLocal,
  formatVehicleTypeLabel,
} from '../utils/formatters';
import { AppButton } from './AppButton';
import { LicensePlateBadge } from './LicensePlateBadge';

interface ParkingTicketCardProps {
  session: ParkingSessionItem;
  onOpenQr: () => void;
}

/**
 * Apple Wallet-inspired Digital Parking Pass for active CUSTOMER sessions.
 * Features deep navy gradient, pulsing live indicator, stylized license plate,
 * real-time elapsed duration, perforated ticket notches, and high-emphasis QR CTA.
 */
export function ParkingTicketCard({ session, onOpenQr }: ParkingTicketCardProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 0.35,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulseAnim]);

  const vehicleDesc = [
    formatVehicleTypeLabel(session.vehicle.vehicleType),
    session.vehicle.brand,
    session.vehicle.color,
  ]
    .filter(Boolean)
    .join(' · ');

  const isCar = session.vehicle.vehicleType === 'CAR';
  const elapsedLabel = formatDurationBetween(session.checkInAt, null, nowMs);

  return (
    <View style={[styles.outerWrap, elevation.floating]}>
      <LinearGradient
        colors={gradients.ticketNavy}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.card}
      >
        <View style={styles.sheenCircle} pointerEvents="none" />

        <View style={styles.topRow}>
          <View style={styles.livePill}>
            <Animated.View style={[styles.liveDot, { opacity: pulseAnim }]} />
            <Text style={styles.liveText}>ĐANG GỬI TRONG BÃI</Text>
          </View>
          <Text style={[styles.sessionCode, tabularNumsStyle]}>
            #{session.id.slice(0, 6).toUpperCase()}
          </Text>
        </View>

        <View style={styles.plateSection}>
          <LicensePlateBadge
            plate={session.vehicle.licensePlateRaw}
            size="lg"
            tone="dark"
          />
          <View style={styles.vehicleRow}>
            {isCar ? (
              <Car size={15} color="#93C5FD" />
            ) : (
              <Bike size={15} color="#93C5FD" />
            )}
            <Text style={styles.vehicleDesc} numberOfLines={1} maxFontSizeMultiplier={1.25}>
              {vehicleDesc}
            </Text>
          </View>
        </View>

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <View style={styles.metaHeader}>
              <Clock size={13} color="#93C5FD" />
              <Text style={styles.metaLabel}>Giờ vào bãi</Text>
            </View>
            <Text style={[styles.metaValue, tabularNumsStyle]}>
              {formatUtcToLocal(session.checkInAt)}
            </Text>
          </View>

          <View style={styles.metaDividerVertical} />

          <View style={styles.metaCell}>
            <View style={styles.metaHeader}>
              <Timer size={13} color="#86EFAC" />
              <Text style={styles.metaLabel}>Thời lượng</Text>
            </View>
            <Text style={[styles.metaValueHighlight, tabularNumsStyle]}>
              {elapsedLabel}
            </Text>
          </View>
        </View>

        <View style={styles.perforationRow}>
          <View style={styles.notchLeft} />
          <View style={styles.dashedLine} />
          <View style={styles.notchRight} />
        </View>

        <View style={styles.stubFooter}>
          <AppButton
            title="Mở vé QR lấy xe"
            onPress={onOpenQr}
            variant="primary"
            icon={<QrCode size={18} color={colors.white} />}
          />
        </View>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  outerWrap: {
    borderRadius: radius.primaryCard,
    marginBottom: spacing.lg,
  },
  card: {
    borderRadius: radius.primaryCard,
    paddingTop: spacing.gutter,
    paddingBottom: spacing.gutter,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: 'rgba(147, 197, 253, 0.16)',
  },
  sheenCircle: {
    position: 'absolute',
    top: -45,
    right: -35,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(59, 130, 246, 0.18)',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.gutter,
    marginBottom: spacing.md,
  },
  livePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: 'rgba(22, 163, 74, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(134, 239, 172, 0.3)',
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#4ADE80',
  },
  liveText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DCFCE7',
    letterSpacing: 0.5,
  },
  sessionCode: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.navyTextMuted,
    letterSpacing: 0.6,
  },
  plateSection: {
    paddingHorizontal: spacing.gutter,
    gap: spacing.sm,
  },
  vehicleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  vehicleDesc: {
    fontSize: 14,
    fontWeight: '500',
    color: '#E2E8F0',
    flex: 1,
  },
  metaGrid: {
    marginTop: spacing.lg,
    marginHorizontal: spacing.gutter,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaCell: {
    flex: 1,
    gap: 4,
  },
  metaDividerVertical: {
    width: 1,
    height: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    marginHorizontal: spacing.md,
  },
  metaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.navyTextMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  metaValue: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.white,
  },
  metaValueHighlight: {
    fontSize: 14,
    fontWeight: '800',
    color: '#86EFAC',
  },
  perforationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: spacing.md,
  },
  notchLeft: {
    width: 12,
    height: 24,
    borderTopRightRadius: 12,
    borderBottomRightRadius: 12,
    backgroundColor: colors.background,
    marginLeft: -1,
  },
  notchRight: {
    width: 12,
    height: 24,
    borderTopLeftRadius: 12,
    borderBottomLeftRadius: 12,
    backgroundColor: colors.background,
    marginRight: -1,
  },
  dashedLine: {
    flex: 1,
    height: 1,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: 'rgba(203, 213, 225, 0.25)',
    marginHorizontal: spacing.sm,
  },
  stubFooter: {
    paddingHorizontal: spacing.gutter,
  },
});
