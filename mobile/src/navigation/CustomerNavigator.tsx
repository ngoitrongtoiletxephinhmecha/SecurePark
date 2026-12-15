import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Bike, History, Home, Settings } from 'lucide-react-native';
import React from 'react';
import { AppTabBar } from '../components/AppTabBar';
import { ChangePasswordScreen } from '../screens/common/ChangePasswordScreen';
import { EditProfileScreen } from '../screens/common/EditProfileScreen';
import { MfaSetupScreen } from '../screens/common/MfaSetupScreen';
import { PinSetupScreen } from '../screens/common/PinSetupScreen';
import { ProfileSettingsScreen } from '../screens/common/ProfileSettingsScreen';
import { SessionsScreen } from '../screens/common/SessionsScreen';
import { CustomerHistoryScreen } from '../screens/customer/CustomerHistoryScreen';
import { CustomerHomeScreen } from '../screens/customer/CustomerHomeScreen';
import { QrTicketScreen } from '../screens/customer/QrTicketScreen';
import { VehicleFormScreen } from '../screens/customer/VehicleFormScreen';
import { VehiclesScreen } from '../screens/customer/VehiclesScreen';
import { colors } from '../theme/tokens';
import { CustomerStackParamList, CustomerTabParamList } from './types';

const Tab = createBottomTabNavigator<CustomerTabParamList>();
const Stack = createNativeStackNavigator<CustomerStackParamList>();

function CustomerTabs() {
  return (
    <Tab.Navigator
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{ headerShown: false }}
    >
      <Tab.Screen
        name="Home"
        component={CustomerHomeScreen}
        options={{
          title: 'Trang chủ',
          tabBarIcon: ({ color, size }) => <Home size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Vehicles"
        component={VehiclesScreen}
        options={{
          title: 'Xe của tôi',
          tabBarIcon: ({ color, size }) => <Bike size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="History"
        component={CustomerHistoryScreen}
        options={{
          title: 'Lịch sử',
          tabBarIcon: ({ color, size }) => <History size={size} color={color} />,
        }}
      />
      <Tab.Screen
        name="Settings"
        component={ProfileSettingsScreen}
        options={{
          title: 'Cài đặt',
          tabBarIcon: ({ color, size }) => <Settings size={size} color={color} />,
        }}
      />
    </Tab.Navigator>
  );
}

export function CustomerNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen
        name="CustomerTabs"
        component={CustomerTabs}
        options={{ headerShown: false }}
      />
      <Stack.Screen name="QrTicket" component={QrTicketScreen} options={{ title: 'Vé QR lấy xe' }} />
      <Stack.Screen
        name="VehicleForm"
        component={VehicleFormScreen}
        options={({ route }) => ({
          title: route.params?.vehicle ? 'Cập nhật phương tiện' : 'Thêm phương tiện mới',
        })}
      />
      <Stack.Screen
        name="EditProfile"
        component={EditProfileScreen}
        options={{ title: 'Chỉnh sửa hồ sơ' }}
      />
      <Stack.Screen
        name="Sessions"
        component={SessionsScreen}
        options={{ title: 'Phiên đăng nhập' }}
      />
      <Stack.Screen
        name="PinSetup"
        component={PinSetupScreen}
        options={{ title: 'Khóa PIN & Sinh trắc học' }}
      />
      <Stack.Screen
        name="MfaSetup"
        component={MfaSetupScreen}
        options={{ title: 'Xác thực 2 bước (2FA)' }}
      />
      <Stack.Screen
        name="ChangePassword"
        component={ChangePasswordScreen}
        options={{ title: 'Đổi mật khẩu' }}
      />
    </Stack.Navigator>
  );
}
