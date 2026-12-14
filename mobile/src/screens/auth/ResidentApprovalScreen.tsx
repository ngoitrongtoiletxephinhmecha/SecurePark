import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { EmailVerificationForm } from '../../components/EmailVerificationForm';
import { HeroHeader } from '../../components/HeroHeader';
import { ScreenContainer } from '../../components/ScreenContainer';
import { useAuth } from '../../context/AuthContext';
import { usersApi } from '../../services/endpoints';
import { colors, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

export function ResidentApprovalScreen() {
  const { user, refreshUserProfile, logout } = useAuth();
  const [roomCode, setRoomCode] = useState(user?.requestedRoomCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const rejected = user?.residentStatus === 'REJECTED';

  async function run(action: 'submit' | 'refresh' | 'logout') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'logout') {
        await logout();
        return;
      }
      if (action === 'submit') {
        await usersApi.submitResidentRoom(roomCode.trim());
        setMessage('Đã gửi mã phòng cho ban quản lý.');
      }
      await refreshUserProfile();
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenContainer includeBottomInset>
      <HeroHeader
        brandLabel="SecurePark · Cư dân"
        title={rejected ? 'Cần cập nhật hồ sơ' : 'Hồ sơ cư dân'}
        subtitle="Ban quản lý sẽ xác nhận phòng trước khi bạn đăng ký xe."
      />
      <View style={styles.content}>
        {!user?.emailVerifiedAt ? <EmailVerificationForm /> : (
          <View style={styles.card}>
            <Text style={styles.title}>{rejected ? 'Hồ sơ đã bị từ chối' : 'Chờ ban quản lý duyệt'}</Text>
            {user.residentReviewNote ? <Text style={styles.copy}>{user.residentReviewNote}</Text> : null}
            <Text style={styles.copy}>
              {rejected
                ? 'Kiểm tra lý do, sửa mã phòng nếu cần rồi bấm “Gửi lại hồ sơ”.'
                : 'Kiểm tra mã phòng bên dưới. Nếu sai, sửa lại rồi bấm “Cập nhật mã phòng”.'}
            </Text>
            <AppInput label="Mã phòng" value={roomCode} onChangeText={setRoomCode} autoCapitalize="characters" />
            <AppButton
              title={rejected ? 'Gửi lại hồ sơ' : 'Cập nhật mã phòng'}
              disabled={busy || !roomCode.trim()}
              onPress={() => void run('submit')}
            />
          </View>
        )}
        {message ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text> : null}
        {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        {user?.emailVerifiedAt && (
          <Text style={styles.copy}>
            Sau khi ban quản lý báo đã duyệt, bấm “Cập nhật trạng thái” để vào ứng dụng và bắt đầu đăng ký xe.
          </Text>
        )}
        <AppButton title="Cập nhật trạng thái" variant="secondary" disabled={busy} onPress={() => void run('refresh')} />
        <AppButton title="Đăng xuất" variant="outline" disabled={busy} onPress={() => void run('logout')} />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { gap: spacing.md },
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  copy: { color: colors.textMuted, lineHeight: 21 },
  error: { color: colors.error },
});
