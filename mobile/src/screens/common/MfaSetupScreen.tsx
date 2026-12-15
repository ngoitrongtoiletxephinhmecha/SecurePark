import { KeyRound, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react-native';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { LoadingView } from '../../components/StateView';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { usePreventScreenCapture } from '../../security/deviceSecurity';
import { authApi } from '../../services/endpoints';
import { colors, elevation, radius, spacing, tabularNumsStyle } from '../../theme/tokens';
import { MfaSetupResponse, MfaStatusResponse } from '../../types/api';
import { extractApiError } from '../../utils/formatters';

export function MfaSetupScreen() {
  usePreventScreenCapture('mfa-setup');
  const { refreshUserProfile } = useAuth();

  const [status, setStatus] = useState<MfaStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [setupData, setSetupData] = useState<MfaSetupResponse | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [mode, setMode] = useState<'idle' | 'regenerate' | 'disable'>('idle');

  const loadStatus = useCallback(async () => {
    try {
      const next = await authApi.getMfaStatus();
      setStatus(next);
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const notify = (title: string, msg: string) => {
    if (Platform.OS === 'web') {
      window.alert(`${title}: ${msg}`);
    } else {
      Alert.alert(title, msg);
    }
  };

  const handleStartSetup = async () => {
    if (!currentPassword) {
      setErrorMsg('Vui lòng nhập mật khẩu hiện tại để khởi tạo 2FA.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const data = await authApi.setupMfa(currentPassword);
      setSetupData(data);
      setCurrentPassword('');
      setTotpCode('');
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async () => {
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setErrorMsg('Vui lòng nhập đúng mã 6 chữ số từ ứng dụng xác thực.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await authApi.enableMfa(totpCode.trim());
      setBackupCodes(res.backupCodes);
      setSetupData(null);
      setTotpCode('');
      await Promise.all([loadStatus(), refreshUserProfile()]);
      notify(
        'Đã bật Xác thực 2 bước',
        'Hãy lưu lại 8 mã khôi phục dự phòng. Mỗi mã chỉ dùng được 1 lần khi mất điện thoại.',
      );
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };

  const handleProtectedAction = async () => {
    if (!currentPassword || !totpCode.trim()) {
      setErrorMsg('Vui lòng nhập mật khẩu hiện tại và mã xác thực.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      if (mode === 'regenerate') {
        const res = await authApi.regenerateMfaBackupCodes({
          currentPassword,
          code: totpCode.trim(),
        });
        setBackupCodes(res.backupCodes);
        setMode('idle');
        setCurrentPassword('');
        setTotpCode('');
        await loadStatus();
        notify('Đã tạo bộ mã mới', 'Các mã khôi phục cũ đã bị hủy. Hãy lưu lại 8 mã mới.');
      } else if (mode === 'disable') {
        await authApi.disableMfa({
          currentPassword,
          code: totpCode.trim(),
        });
        setBackupCodes(null);
        setMode('idle');
        setCurrentPassword('');
        setTotpCode('');
        await Promise.all([loadStatus(), refreshUserProfile()]);
        notify('Đã tắt 2FA', 'Tài khoản của bạn đã quay về đăng nhập 1 bước.');
      }
    } catch (err) {
      setErrorMsg(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  };

  if (loadingStatus) {
    return (
      <ScreenContainer>
        <LoadingView message="Đang kiểm tra trạng thái 2FA..." />
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer includeBottomInset>
      <View style={[styles.headerCard, elevation.card]}>
        <View style={styles.headerRow}>
          <View style={styles.iconCircle}>
            <ShieldCheck size={24} color={colors.primary} />
          </View>
          <View style={styles.headerBody}>
            <Text style={styles.title}>Xác thực 2 bước (TOTP)</Text>
            <Text style={styles.subtitle}>
              Chuẩn RFC 6238 · Tương thích Google Authenticator, Microsoft Authenticator, Authy (hoạt động offline không cần Email/SMS)
            </Text>
          </View>
        </View>
        <View style={styles.statusRow}>
          <Text style={styles.statusLabel}>Trạng thái bảo vệ:</Text>
          <StatusBadge
            label={status?.totpEnabled ? 'ĐÃ BẬT 2FA' : 'CHƯA BẬT'}
            tone={status?.totpEnabled ? 'success' : 'warning'}
          />
        </View>
        {status?.totpEnabled ? (
          <Text style={styles.backupCountText}>
            Mã khôi phục dự phòng còn hiệu lực:{' '}
            <Text style={styles.backupCountBold}>{status.remainingBackupCodes} / 8</Text>
          </Text>
        ) : null}
      </View>

      {errorMsg ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {backupCodes ? (
        <View style={[styles.backupCard, elevation.card]}>
          <View style={styles.backupHeader}>
            <KeyRound size={18} color={colors.warning} />
            <Text style={styles.backupTitle}>8 Mã khôi phục dự phòng (dùng 1 lần)</Text>
          </View>
          <Text style={styles.backupHint}>
            Ghi chép hoặc lưu các mã này vào trình quản lý mật khẩu. Mỗi mã chỉ dùng được 1 lần duy
            nhất khi bạn mất thiết bị chứa Google Authenticator. Danh sách này sẽ không hiển thị lại.
          </Text>
          <View style={styles.codesGrid}>
            {backupCodes.map((c) => (
              <View key={c} style={styles.codePill}>
                <Text selectable style={[styles.codeText, tabularNumsStyle]}>
                  {c}
                </Text>
              </View>
            ))}
          </View>
          <AppButton
            title="Tôi đã lưu an toàn"
            variant="outline"
            onPress={() => setBackupCodes(null)}
          />
        </View>
      ) : null}

      {!status?.totpEnabled && !setupData ? (
        <View style={[styles.card, elevation.card]}>
          <Text style={styles.sectionTitle}>Bước 1 · Xác nhận mật khẩu hiện tại</Text>
          <Text style={styles.copy}>
            Khóa bí mật TOTP của bạn sẽ được mã hóa AES-256-GCM tại máy chủ. Nhập mật khẩu đăng nhập
            để tạo khóa mới.
          </Text>
          <AppInput
            label="Mật khẩu hiện tại"
            placeholder="Nhập mật khẩu tài khoản"
            isPassword
            autoCapitalize="none"
            value={currentPassword}
            onChangeText={setCurrentPassword}
          />
          <AppButton
            title="Tạo khóa 2FA"
            onPress={() => void handleStartSetup()}
            loading={busy}
            disabled={busy || !currentPassword}
          />
        </View>
      ) : null}

      {!status?.totpEnabled && setupData ? (
        <View style={[styles.card, elevation.card]}>
          <Text style={styles.sectionTitle}>Bước 2 · Thêm vào ứng dụng Authenticator</Text>
          <Text style={styles.copy}>
            Mở Google Authenticator hoặc Microsoft Authenticator, quét mã QR dưới đây hoặc nhập khóa
            thiết lập thủ công (chế độ Dựa theo thời gian / Time-based):
          </Text>

          <View style={styles.qrWrapper}>
            <QRCode value={setupData.otpauthUrl} size={188} backgroundColor="#FFFFFF" />
          </View>

          <View style={styles.secretBox}>
            <Text style={styles.secretLabel}>Khóa thiết lập thủ công (Base32 — giữ để sao chép):</Text>
            <Text selectable style={[styles.secretValue, tabularNumsStyle]}>
              {setupData.secret}
            </Text>
            <Text style={styles.secretMeta}>
              Tài khoản: {setupData.accountEmail} · Chu kỳ {setupData.periodSeconds}s ·{' '}
              {setupData.digits} chữ số
            </Text>
          </View>

          <AppInput
            label="Nhập mã 6 chữ số hiển thị trên ứng dụng"
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            value={totpCode}
            onChangeText={setTotpCode}
          />

          <AppButton
            title="Kích hoạt 2FA"
            onPress={() => void handleEnable()}
            loading={busy}
            disabled={busy || totpCode.trim().length !== 6}
          />
          <AppButton
            title="Hủy thiết lập"
            variant="outline"
            disabled={busy}
            onPress={() => {
              setSetupData(null);
              setTotpCode('');
              setErrorMsg(null);
            }}
            style={styles.topGap}
          />
        </View>
      ) : null}

      {status?.totpEnabled ? (
        <View style={[styles.card, elevation.card]}>
          <Text style={styles.sectionTitle}>Quản lý bảo mật 2 bước</Text>
          {mode === 'idle' ? (
            <View style={styles.actionsGap}>
              <AppButton
                title="Tạo mới 8 mã khôi phục dự phòng"
                variant="outline"
                icon={<RefreshCw size={17} color={colors.primary} />}
                onPress={() => {
                  setErrorMsg(null);
                  setMode('regenerate');
                }}
              />
              <AppButton
                title="Tắt xác thực 2 bước"
                variant="danger"
                icon={<ShieldOff size={17} color={colors.white} />}
                onPress={() => {
                  setErrorMsg(null);
                  setMode('disable');
                }}
              />
            </View>
          ) : (
            <View>
              <Text style={styles.copy}>
                {mode === 'regenerate'
                  ? 'Xác nhận mật khẩu và mã 6 số TOTP hiện tại để cấp mới 8 mã khôi phục (các mã cũ sẽ hết hiệu lực ngay lập tức).'
                  : 'Xác nhận mật khẩu và mã 6 số TOTP (hoặc 1 mã khôi phục dự phòng) để tắt bảo vệ 2 bước.'}
              </Text>
              <AppInput
                label="Mật khẩu hiện tại"
                placeholder="Nhập mật khẩu"
                isPassword
                autoCapitalize="none"
                value={currentPassword}
                onChangeText={setCurrentPassword}
              />
              <AppInput
                label={
                  mode === 'regenerate'
                    ? 'Mã 6 số từ Authenticator'
                    : 'Mã 6 số TOTP hoặc Mã khôi phục (XXXX-XXXX)'
                }
                placeholder={mode === 'regenerate' ? '123456' : '123456 hoặc ABCD-2345'}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={16}
                value={totpCode}
                onChangeText={setTotpCode}
              />
              <AppButton
                title={mode === 'regenerate' ? 'Tạo 8 mã mới' : 'Xác nhận tắt 2FA'}
                variant={mode === 'disable' ? 'danger' : 'primary'}
                loading={busy}
                disabled={busy || !currentPassword || totpCode.trim().length < 6}
                onPress={() => void handleProtectedAction()}
              />
              <AppButton
                title="Quay lại"
                variant="outline"
                disabled={busy}
                onPress={() => {
                  setMode('idle');
                  setCurrentPassword('');
                  setTotpCode('');
                  setErrorMsg(null);
                }}
                style={styles.topGap}
              />
            </View>
          )}
        </View>
      ) : null}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  headerCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBody: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: spacing.xs,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  statusLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
  backupCountText: {
    fontSize: 13,
    color: colors.textMuted,
  },
  backupCountBold: {
    fontWeight: '800',
    color: colors.text,
  },
  errorBox: {
    backgroundColor: colors.errorSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: '#FECACA',
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  backupCard: {
    backgroundColor: '#FFFBEB',
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: '#FDE68A',
    padding: spacing.gutter,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  backupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  backupTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#92400E',
  },
  backupHint: {
    fontSize: 13,
    color: '#78350F',
    lineHeight: 19,
  },
  codesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginVertical: spacing.xs,
  },
  codePill: {
    width: '48%',
    backgroundColor: colors.white,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: '#FCD34D',
    paddingVertical: 10,
    alignItems: 'center',
  },
  codeText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.navy,
    letterSpacing: 1,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.primaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.gutter,
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: spacing.xs,
  },
  copy: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 19,
    marginBottom: spacing.md,
  },
  qrWrapper: {
    alignSelf: 'center',
    backgroundColor: '#FFFFFF',
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  secretBox: {
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: 4,
  },
  secretLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  secretValue: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: 1.2,
  },
  secretMeta: {
    fontSize: 11,
    color: colors.textSubtle,
  },
  actionsGap: {
    gap: spacing.sm,
  },
  topGap: {
    marginTop: spacing.sm,
  },
});
