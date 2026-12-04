import { useFocusEffect } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import { Clock, RefreshCw, ShieldCheck } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { AppButton } from '../../components/AppButton';
import { LicensePlateBadge } from '../../components/LicensePlateBadge';
import { ScreenContainer } from '../../components/ScreenContainer';
import { ErrorView, LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { CustomerStackParamList } from '../../navigation/types';
import { usePreventScreenCapture } from '../../security/deviceSecurity';
import { qrApi } from '../../services/endpoints';
import {
  colors,
  elevation,
  gradients,
  radius,
  spacing,
  tabularNumsStyle,
} from '../../theme/tokens';
import { IssuedQrTicket } from '../../types/api';
import { extractApiError, formatUtcToLocal } from '../../utils/formatters';

type Props = NativeStackScreenProps<CustomerStackParamList, 'QrTicket'>;

export function QrTicketScreen({ route }: Props) {
  usePreventScreenCapture('qr-ticket');
  const { sessionId, licensePlate } = route.params;
  const { isLocked } = useAuth();

  // Hold QR token strictly in volatile component state; never cache in React Query or SecureStore.
  const [ticket, setTicket] = useState<IssuedQrTicket | null>(null);
  const [totalTtl, setTotalTtl] = useState(60);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const issueNewTicket = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const issued = await qrApi.issueForSession(sessionId);
      setTicket(issued);
      const remaining = Math.max(
        0,
        Math.ceil((new Date(issued.expiresAt).getTime() - Date.now()) / 1000),
      );
      setTotalTtl(Math.max(remaining, issued.ttlSeconds || 60));
      setSecondsLeft(remaining);
    } catch (err) {
      setTicket(null);
      setErrorMsg(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useFocusEffect(
    useCallback(() => {
      void issueNewTicket();
      return () => {
        setTicket(null);
        setSecondsLeft(0);
      };
    }, [issueNewTicket]),
  );

  useEffect(() => {
    if (isLocked) {
      setTicket(null);
      setSecondsLeft(0);
    }
  }, [isLocked]);

  useEffect(() => {
    if (!ticket) {
      return;
    }
    const expiresAtMs = new Date(ticket.expiresAt).getTime();
    const tick = () => {
      const next = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      setSecondsLeft(next);
    };
    tick();
    const timer = setInterval(tick, 500);
    return () => clearInterval(timer);
  }, [ticket]);

  const isExpired = Boolean(ticket) && secondsLeft <= 0;
  const progressRatio = totalTtl > 0 ? Math.min(1, Math.max(0, secondsLeft / totalTtl)) : 0;
  const progressColor =
    isExpired || secondsLeft <= 10
      ? colors.error
      : secondsLeft <= 20
        ? colors.warning
        : colors.primary;

  return (
    <ScreenContainer includeBottomInset>
      <View style={styles.securityNote}>
        <ShieldCheck size={18} color={colors.primary} />
        <Text style={styles.securityNoteText}>
          Đang bật bảo vệ màn hình. Mã QR dùng 1 lần và tự xóa khi rời vé hoặc khóa ứng dụng.
        </Text>
      </View>

      <View style={[styles.passWrapper, elevation.floating]}>
        <LinearGradient
          colors={gradients.ticketNavy}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.passHeader}
        >
          <View style={styles.passHeaderTop}>
            <Text style={styles.passEyebrow}>VÉ ĐIỆN TỬ RA CỔNG</Text>
            <StatusBadge
              label={
                loading
                  ? 'ĐANG TẠO'
                  : errorMsg
                    ? 'LỖI MÃ'
                    : isExpired
                      ? 'HẾT HẠN'
                      : 'CÒN HIỆU LỰC'
              }
              tone={
                loading
                  ? 'primary'
                  : errorMsg || isExpired
                    ? 'error'
                    : secondsLeft <= 15
                      ? 'warning'
                      : 'success'
              }
            />
          </View>

          <LicensePlateBadge plate={licensePlate} size="lg" tone="dark" />
          <Text style={[styles.sessionRef, tabularNumsStyle]}>
            Mã lượt: #{sessionId.slice(0, 8).toUpperCase()}
          </Text>
        </LinearGradient>

        <View style={styles.perforationBand}>
          <View style={styles.notchLeft} />
          <View style={styles.dashedLine} />
          <View style={styles.notchRight} />
        </View>

        <View style={styles.passBody}>
          {loading ? (
            <LoadingView message="Đang phát hành mã QR mới..." skeletonCount={1} />
          ) : errorMsg ? (
            <ErrorView message={errorMsg} onRetry={() => void issueNewTicket()} />
          ) : ticket ? (
            <>
              <View style={styles.qrOuterFrame}>
                <View style={styles.qrQuietZone}>
                  {isExpired ? (
                    <View style={styles.expiredOverlay}>
                      <Text style={styles.expiredTitle}>Mã QR đã hết hạn</Text>
                      <Text style={styles.expiredDesc}>
                        Nhấn nút bên dưới để tạo mã mới trước khi đưa nhân viên quét.
                      </Text>
                    </View>
                  ) : (
                    <QRCode
                      value={ticket.qrToken}
                      size={216}
                      backgroundColor="#FFFFFF"
                      color="#10203C"
                    />
                  )}
                </View>
              </View>

              <View style={styles.timerPanel}>
                <View style={styles.timerRow}>
                  <View style={styles.timerLabelRow}>
                    <Clock size={15} color={progressColor} />
                    <Text style={styles.timerLabel}>Hiệu lực mã QR</Text>
                  </View>
                  <Text
                    style={[
                      styles.timerValue,
                      tabularNumsStyle,
                      { color: progressColor },
                    ]}
                  >
                    {isExpired ? '00s' : `${String(secondsLeft).padStart(2, '0')}s`}
                  </Text>
                </View>

                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.round(progressRatio * 100)}%`,
                        backgroundColor: progressColor,
                      },
                    ]}
                  />
                </View>

                <Text style={[styles.expiresCaption, tabularNumsStyle]}>
                  Hết hạn lúc {formatUtcToLocal(ticket.expiresAt)}
                </Text>
              </View>
            </>
          ) : null}

          <AppButton
            title={isExpired ? 'Tạo mã QR mới' : 'Làm mới mã QR'}
            onPress={() => void issueNewTicket()}
            loading={loading}
            disabled={loading}
            variant={isExpired ? 'primary' : 'secondary'}
            icon={
              <RefreshCw
                size={18}
                color={isExpired ? colors.white : colors.primaryDark}
              />
            }
            style={styles.refreshBtn}
          />
        </View>
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#C7DBFE',
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  securityNoteText: {
    flex: 1,
    fontSize: 12,
    color: colors.primaryDark,
    fontWeight: '600',
    lineHeight: 17,
  },
  passWrapper: {
    borderRadius: radius.primaryCard,
    backgroundColor: colors.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  passHeader: {
    padding: spacing.gutter,
    gap: spacing.sm,
  },
  passHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  passEyebrow: {
    fontSize: 11,
    fontWeight: '700',
    color: '#93C5FD',
    letterSpacing: 0.8,
  },
  sessionRef: {
    fontSize: 12,
    color: colors.navyTextMuted,
    fontWeight: '600',
  },
  perforationBand: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    marginTop: -1,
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
    borderColor: colors.border,
    marginHorizontal: spacing.sm,
  },
  passBody: {
    paddingHorizontal: spacing.gutter,
    paddingTop: spacing.md,
    paddingBottom: spacing.gutter,
    backgroundColor: colors.surface,
  },
  qrOuterFrame: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  qrQuietZone: {
    backgroundColor: '#FFFFFF',
    padding: spacing.lg,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 248,
    minHeight: 248,
  },
  expiredOverlay: {
    width: 216,
    height: 216,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    padding: spacing.md,
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
  },
  expiredTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.error,
    textAlign: 'center',
  },
  expiredDesc: {
    fontSize: 13,
    color: colors.error,
    textAlign: 'center',
    lineHeight: 18,
  },
  timerPanel: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.xs,
    marginBottom: spacing.lg,
  },
  timerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timerLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timerLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  timerValue: {
    fontSize: 18,
    fontWeight: '800',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#DCE4F0',
    overflow: 'hidden',
    marginVertical: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  expiresCaption: {
    fontSize: 12,
    color: colors.textMuted,
  },
  refreshBtn: {
    marginTop: 2,
  },
});
