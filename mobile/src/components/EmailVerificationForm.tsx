import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { authApi } from '../services/endpoints';
import { colors, radius, spacing } from '../theme/tokens';
import { extractApiError } from '../utils/formatters';
import { AppButton } from './AppButton';
import { AppInput } from './AppInput';

export function EmailVerificationForm() {
  const { user, refreshUserProfile } = useAuth();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function run(action: 'send' | 'verify') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (action === 'send') {
        await authApi.sendVerification();
        setMessage('Kiểm tra hộp thư để lấy mã. Nếu vừa yêu cầu mã, đợi một phút trước khi gửi lại.');
      } else {
        await authApi.verifyEmail(code.trim());
        await refreshUserProfile();
      }
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (user?.emailVerifiedAt) {
    return <Text style={styles.copy}>Email đã xác minh</Text>;
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Xác minh email</Text>
      <Text style={styles.copy}>Sao chép mã trong email gửi đến {user?.email} và dán vào ô bên dưới.</Text>
      <AppInput
        label="Mã xác minh"
        value={code}
        onChangeText={setCode}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {message ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text> : null}
      {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
      <AppButton title="Xác minh email" disabled={busy || !code.trim()} onPress={() => void run('verify')} />
      <AppButton title="Gửi mã xác minh" variant="outline" disabled={busy} onPress={() => void run('send')} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, gap: spacing.sm },
  title: { fontSize: 17, fontWeight: '700', color: colors.text },
  copy: { color: colors.textMuted, lineHeight: 21 },
  error: { color: colors.error },
});
