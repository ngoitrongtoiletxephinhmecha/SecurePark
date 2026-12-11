import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { AppInput } from '../../components/AppInput';
import { ScreenContainer } from '../../components/ScreenContainer';
import { authApi } from '../../services/endpoints';
import { colors, radius, spacing } from '../../theme/tokens';
import { extractApiError } from '../../utils/formatters';

export function ForgotPasswordForm({ onBack }: { onBack: (reset?: boolean) => void }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action: 'send' | 'reset') {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      if (action === 'send') {
        await authApi.requestPasswordReset(email.trim());
        setSent(true);
        setMessage('Nếu tài khoản đủ điều kiện, bạn sẽ nhận được email chứa mã đặt lại mật khẩu.');
      } else {
        await authApi.resetPassword(code.trim(), password);
        onBack(true);
      }
    } catch (err) {
      setError(extractApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScreenContainer includeBottomInset>
      <View style={styles.card}>
        <Text style={styles.title}>Đặt lại mật khẩu</Text>
        <AppInput label="Email" keyboardType="email-address" value={email} onChangeText={setEmail} autoCapitalize="none" />
        <AppButton title={sent ? 'Gửi lại mã' : 'Gửi mã qua email'} disabled={busy || !email.trim()} onPress={() => void run('send')} />
        {message ? <Text accessibilityLiveRegion="polite" style={styles.copy}>{message}</Text> : null}
        {sent ? (
          <>
            <AppInput label="Mã đặt lại" value={code} onChangeText={setCode} autoCapitalize="none" autoCorrect={false} />
            <AppInput label="Mật khẩu mới" value={password} onChangeText={setPassword} isPassword autoCapitalize="none" />
            <AppButton
              title="Đổi mật khẩu"
              disabled={busy || !code.trim() || password.length < 8}
              onPress={() => void run('reset')}
            />
          </>
        ) : null}
        {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
        <AppButton title="Quay lại đăng nhập" variant="outline" disabled={busy} onPress={() => onBack()} />
      </View>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, gap: spacing.sm, padding: spacing.lg },
  title: { fontWeight: '800', fontSize: 22, color: colors.text },
  copy: { color: colors.textMuted, lineHeight: 21 },
  error: { color: colors.error },
});
