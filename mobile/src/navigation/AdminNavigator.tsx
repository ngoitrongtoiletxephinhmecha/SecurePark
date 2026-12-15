import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  BarChart3,
  BellRing,
  FileText,
  LayoutDashboard,
  Users,
} from 'lucide-react-native';
import React from 'react';
import { AppTabBar } from '../components/AppTabBar';
import { AdminCreateStaffScreen } from '../screens/admin/AdminCreateStaffScreen';
import { AdminManageScreen } from '../screens/admin/AdminManageScreen';
import { AdminOverviewScreen } from '../screens/admin/AdminOverviewScreen';
import { AdminSecurityAlertsScreen } from '../screens/admin/AdminSecurityAlertsScreen';
import { AdminSecurityDashboardScreen } from '../screens/admin/AdminSecurityDashboardScreen';
import { AdminSecurityLogsScreen } from '../screens/admin/AdminSecurityLogsScreen';
import { ChangePasswordScreen } from '../screens/common/ChangePasswordScreen';
import { EditProfileScreen } from '../screens/common/EditProfileScreen';
import { MfaSetupScreen } from '../screens/common/MfaSetupScreen';
import { PinSetupScreen } from '../screens/common/PinSetupScreen';
import { ProfileSettingsScreen } from '../screens/common/ProfileSettingsScreen';
import { SessionsScreen } from '../screens/common/SessionsScreen';
import { colors } from '../theme/tokens';
import { AdminStackParamList, AdminTabParamList } from './types';

const Tab = createBottomTabNavigator<AdminTabParamList>();
const Stack = createNativeStackNavigator<AdminStackParamList>();

function AdminTabs() {
  return (
    <Tab.Navigator
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="Overview"
        component={AdminOverviewScreen}
        options={{
          title: 'Tổng quan',
          tabBarIcon: ({ color, size }) => <LayoutDashboard size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Dashboard"
        component={AdminSecurityDashboardScreen}
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, size }) => <BarChart3 size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Manage"
        component={AdminManageScreen}
        options={{
          title: 'Quản trị',
          tabBarIcon: ({ color, size }) => <Users size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Logs"
        component={AdminSecurityLogsScreen}
        options={{
          title: 'Nhật ký',
          tabBarIcon: ({ color, size }) => <FileText size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Alerts"
        component={AdminSecurityAlertsScreen}
        options={{
          title: 'Cảnh báo',
          tabBarIcon: ({ color, size }) => <BellRing size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function AdminNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen name="AdminTabs" component={AdminTabs} options={{ headerShown: false }} />
      <Stack.Screen
        name="CreateStaff"
        component={AdminCreateStaffScreen}
        options={{ title: 'Tạo tài khoản STAFF' }}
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
