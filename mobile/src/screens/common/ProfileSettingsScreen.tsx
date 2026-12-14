import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Fingerprint,
  Info,
  KeyRound,
  Lock,
  LogOut,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  UserCog,
} from 'lucide-react-native';
import React, { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Switch, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmailVerificationForm } from '../../components/EmailVerificationForm';
import { ListRow } from '../../components/ListRow';
import { ScreenContainer } from '../../components/ScreenContainer';
import { StatusBadge } from '../../components/StatusBadge';
import { useAuth } from '../../context/AuthContext';
import { useGuide } from '../../context/GuideContext';
import { CustomerStackParamList } from '../../navigation/types';
import { authenticateWithBiometrics, getBiometricCapability } from '../../security/biometrics';
import { assessDeviceIntegrity } from '../../security/deviceSecurity';
import { colors, elevation, gradients, radius, spacing } from '../../theme/tokens';
import { getInitials } from '../../utils/formatters';

function mapRoleLabel(role?: string) {
  if (role === 'ADMIN') return 'Quản trị viên';
  if (role === 'STAFF') return 'Nhân viên cổng';
  return 'Cư dân';
}

export function ProfileSettingsScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<CustomerStackParamList>>();
  const { user, pinRecord, logout, toggleBiometrics, setAppLocked } = useAuth();
  const { start: startGuide } = useGuide();

  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [biometricLabel, setBiometricLabel] = useState('Sinh trắc học');
  const [confirmLogoutVisible, setConfirmLogoutVisible] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const integrity = assessDeviceIntegrity();

  useEffect(() => {
    let mounted = true;
    (async () => {
      const cap = await getBiometricCapability();
      if (mounted) {
        setBiometricAvailable(cap.available);
        setBiometricLabel(cap.label);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleToggleBiometrics = async (next: boolean) => {
    if (!pinRecord) {
      const msg = 'Vui lòng thiết lập mã PIN trước khi bật sinh trắc học.';
      if (Platform.OS === 'web') window.alert(msg);
      else Alert.alert('Chưa có mã PIN', msg);
      return;
    }
    if (next) {
      const res = await authenticateWithBiometrics('Xác nhận bật mở khóa sinh trắc học');
      if (!res.success) {
        const msg = res.error ?? 'Xác thực sinh trắc học không thành công.';
        if (Platform.OS === 'web') window.alert(msg);
        else Alert.alert('Không thể bật', msg);
        return;
      }
    }
    await toggleBiometrics(next);
  };

  const executeLogout = async () => {
    setLoggingOut(true);
    try {
      const res = await logout();
      setConfirmLogoutVisible(false);
      if (!res.serverConfirmed && res.notice) {
        if (Platform.OS === 'web') window.alert(res.notice);
        else Alert.alert('Thông báo đăng xuất', res.notice);
      }
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <ScreenContainer>
      <LinearGradient
        colors={gradients.heroNavy}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.profileHero, elevation.floating]}
      >
        <View style={styles.heroGlow} pointerEvents="none" />
        <View style={styles.heroRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{getInitials(user?.fullName)}</Text>
          </View>
          <View style={styles.heroInfo}>
            <View style={styles.rolePill}>
              <Text style={styles.rolePillText}>{mapRoleLabel(user?.role)}</Text>
            </View>
            <Text style={styles.heroName} numberOfLines={1}>
              {user?.fullName ?? 'Người dùng'}
            </Text>
            <Text style={styles.heroEmail} numberOfLines={1}>
              {user?.email}
            </Text>
            {user?.phone ? <Text style={styles.heroPhone}>{user.phone}</Text> : null}
          </View>
        </View>
      </LinearGradient>

      <Text style={styles.groupLabel}>TÀI KHOẢN</Text>
      <View style={styles.groupGap}>
        <EmailVerificationForm />
        <ListRow
          title="Chỉnh sửa hồ sơ"
          subtitle="Cập nhật họ tên và số điện thoại liên hệ"
          leftIcon={<UserCog size={20} color={colors.primary} />}
          onPress={() => navigation.navigate('EditProfile')}
        />
        <ListRow
          title="Hướng dẫn sử dụng"
          leftIcon={<Info size={20} color={colors.primary} />}
          onPress={() => {
            if (user?.role !== 'CUSTOMER' && navigation.canGoBack()) navigation.goBack();
            startGuide();
          }}
        />
      </View>

      <Text style={styles.groupLabel}>BẢO MẬT ỨNG DỤNG</Text>
      <View style={styles.groupGap}>
        <ListRow
          title={pinRecord ? 'Đổi mã PIN khóa app' : 'Thiết lập mã PIN 6 số'}
          subtitle={
            pinRecord
              ? 'Đã bật khóa tự động khi ẩn ứng dụng hoặc không thao tác'
              : 'Khuyến nghị bật để bảo vệ vé QR lấy xe'
          }
          leftIcon={<KeyRound size={20} color={colors.primary} />}
          trailing={
            <StatusBadge
              label={pinRecord ? 'ĐÃ BẬT' : 'CHƯA BẬT'}
              tone={pinRecord ? 'success' : 'warning'}
            />
          }
          onPress={() => navigation.navigate('PinSetup')}
        />

        <View style={[styles.switchCard, elevation.card]}>
          <View style={styles.switchIconBox}>
            <Fingerprint size={20} color={colors.primary} />
          </View>
          <View style={styles.switchBody}>
            <Text style={styles.switchTitle}>Mở khóa bằng {biometricLabel}</Text>
            <Text style={styles.switchSub}>
              {biometricAvailable
                ? 'Xác thực nhanh thay thế nhập mã PIN'
                : 'Thiết bị chưa hỗ trợ hoặc chưa đăng ký sinh trắc học'}
            </Text>
          </View>
          <Switch
            value={Boolean(pinRecord?.biometricEnabled)}
            onValueChange={(val) => void handleToggleBiometrics(val)}
            disabled={!biometricAvailable || !pinRecord}
            trackColor={{ false: '#CBD5E1', true: '#93C5FD' }}
            thumbColor={pinRecord?.biometricEnabled ? colors.primary : '#F8FAFC'}
          />
        </View>

        {pinRecord ? (
          <ListRow
            title="Khóa ứng dụng ngay"
            subtitle="Yêu cầu PIN hoặc sinh trắc học ở lần mở kế tiếp"
            leftIcon={<Lock size={20} color={colors.navy} />}
            onPress={() => setAppLocked(true)}
          />
        ) : null}
      </View>

      <Text style={styles.groupLabel}>PHIÊN & THIẾT BỊ</Text>
      <View style={styles.groupGap}>
        <ListRow
          title="Phiên đăng nhập đang hoạt động"
          subtitle="Xem thiết bị đang đăng nhập và thu hồi phiên từ xa"
          leftIcon={<MonitorSmartphone size={20} color={colors.primary} />}
          onPress={() => navigation.navigate('Sessions')}
        />

        <View style={[styles.integrityCard, elevation.card]}>
          {integrity.riskLevel === 'ELEVATED' ? (
            <ShieldAlert size={20} color={colors.warning} />
          ) : (
            <ShieldCheck size={20} color={colors.success} />
          )}
          <View style={styles.integrityBody}>
            <Text style={styles.integrityTitle}>
              {integrity.riskLevel === 'ELEVATED'
                ? 'Cảnh báo môi trường giả lập / phát triển'
                : 'Môi trường thiết bị an toàn'}
            </Text>
            <Text style={styles.integritySub}>{integrity.note}</Text>
          </View>
        </View>
      </View>

      <View style={styles.logoutSection}>
        <AppButton
          title="Đăng xuất"
          variant="danger"
          onPress={() => setConfirmLogoutVisible(true)}
          loading={loggingOut}
          icon={<LogOut size={18} color={colors.white} />}
          accessibilityLabel="Đăng xuất khỏi tài khoản hiện tại"
        />
      </View>

      <ConfirmDialog
        visible={confirmLogoutVisible}
        title="Đăng xuất khỏi SecurePark"
        message="Phiên đăng nhập trên thiết bị này sẽ được thu hồi và bạn cần đăng nhập lại để tiếp tục."
        detailBadge={user?.email}
        confirmLabel="Đăng xuất"
        cancelLabel="Ở lại"
        destructive
        loading={loggingOut}
        onCancel={() => {
          if (!loggingOut) setConfirmLogoutVisible(false);
        }}
        onConfirm={() => void executeLogout()}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  profileHero: {
    borderRadius: radius.primaryCard,
    padding: spacing.gutter,
    marginBottom: spacing.xl,
    overflow: 'hidden',
    position: 'relative',
  },
  heroGlow: {
    position: 'absolute',
    top: -40,
    right: -30,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(59, 130, 246, 0.24)',
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1.5,
    borderColor: 'rgba(147, 197, 253, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.white,
  },
  heroInfo: {
    flex: 1,
    gap: 2,
  },
  rolePill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.full,
    backgroundColor: 'rgba(59, 130, 246, 0.28)',
    marginBottom: 4,
  },
  rolePillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#DBEAFE',
    letterSpacing: 0.4,
  },
  heroName: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.white,
  },
  heroEmail: {
    fontSize: 13,
    color: colors.navyTextMuted,
  },
  heroPhone: {
    fontSize: 12,
    color: '#93C5FD',
    marginTop: 1,
  },
  groupLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textMuted,
    letterSpacing: 0.7,
    marginBottom: spacing.sm,
    marginLeft: 2,
  },
  groupGap: {
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  switchCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 64,
  },
  switchIconBox: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchBody: {
    flex: 1,
    gap: 2,
  },
  switchTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  switchSub: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 17,
  },
  integrityCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.secondaryCard,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  integrityBody: {
    flex: 1,
    gap: 2,
  },
  integrityTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  integritySub: {
    fontSize: 12,
    color: colors.textMuted,
    lineHeight: 18,
  },
  logoutSection: {
    marginTop: spacing.xs,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
