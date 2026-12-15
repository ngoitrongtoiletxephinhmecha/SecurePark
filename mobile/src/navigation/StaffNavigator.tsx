import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Car, History, LayoutDashboard, QrCode, Search } from 'lucide-react-native';
import React from 'react';
import { AppTabBar } from '../components/AppTabBar';
import { ChangePasswordScreen } from '../screens/common/ChangePasswordScreen';
import { EditProfileScreen } from '../screens/common/EditProfileScreen';
import { MfaSetupScreen } from '../screens/common/MfaSetupScreen';
import { PinSetupScreen } from '../screens/common/PinSetupScreen';
import { ProfileSettingsScreen } from '../screens/common/ProfileSettingsScreen';
import { SessionsScreen } from '../screens/common/SessionsScreen';
import { StaffCheckInScreen } from '../screens/staff/StaffCheckInScreen';
import { StaffCheckOutConfirmScreen } from '../screens/staff/StaffCheckOutConfirmScreen';
import { StaffHistoryScreen } from '../screens/staff/StaffHistoryScreen';
import { StaffOverviewScreen } from '../screens/staff/StaffOverviewScreen';
import { StaffParkingListScreen } from '../screens/staff/StaffParkingListScreen';
import { StaffScanQrScreen } from '../screens/staff/StaffScanQrScreen';
import { colors } from '../theme/tokens';
import { StaffStackParamList, StaffTabParamList } from './types';

const Tab = createBottomTabNavigator<StaffTabParamList>();
const Stack = createNativeStackNavigator<StaffStackParamList>();

function StaffTabs() {
  return (
    <Tab.Navigator
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="Overview"
        component={StaffOverviewScreen}
        options={{
          title: 'Tổng quan',
          tabBarIcon: ({ color, size }) => <LayoutDashboard size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="ParkingList"
        component={StaffParkingListScreen}
        options={{
          title: 'Trong bãi',
          tabBarIcon: ({ color, size }) => <Car size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="CheckIn"
        component={StaffCheckInScreen}
        options={{
          title: 'Check-in',
          tabBarIcon: ({ color, size }) => <Search size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="ScanQr"
        component={StaffScanQrScreen}
        options={{
          title: 'Quét QR',
          tabBarIcon: ({ color, size }) => <QrCode size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="History"
        component={StaffHistoryScreen}
        options={{
          title: 'Lịch sử',
          tabBarIcon: ({ color, size }) => <History size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function StaffNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="StaffTabs" component={StaffTabs} options={{ headerShown: false }} />
      <Stack.Screen
        name="CheckOutConfirm"
        component={StaffCheckOutConfirmScreen}
        options={{ title: 'Xác nhận xe ra' }}
      />
      <Stack.Screen
        name="Settings"
        component={ProfileSettingsScreen}
        options={{ title: 'Cài đặt & Tài khoản' }}
      />
      <Stack.Screen
        name="EditProfile"
        component={EditProfileScreen as never}
        options={{ title: 'Chỉnh sửa hồ sơ' }}
      />
      <Stack.Screen
        name="Sessions"
        component={SessionsScreen}
        options={{ title: 'Phiên đăng nhập' }}
      />
      <Stack.Screen
        name="PinSetup"
        component={PinSetupScreen as never}
        options={{ title: 'Khóa PIN & Sinh trắc học' }}
      />
      <Stack.Screen
        name="MfaSetup"
        component={MfaSetupScreen as never}
        options={{ title: 'Xác thực 2 bước (2FA)' }}
      />
      <Stack.Screen
        name="ChangePassword"
        component={ChangePasswordScreen as never}
        options={{ title: 'Đổi mật khẩu' }}
      />
    </Stack.Navigator>
  );
}
