import React from 'react';
import { useAuth } from '../context/AuthContext';
import { GuideProvider } from '../context/GuideContext';
import { PinUnlockScreen } from '../screens/auth/PinUnlockScreen';
import { ResidentApprovalScreen } from '../screens/auth/ResidentApprovalScreen';
import { SplashScreen } from '../screens/auth/SplashScreen';
import { AdminNavigator } from './AdminNavigator';
import { AuthNavigator } from './AuthNavigator';
import { CustomerNavigator } from './CustomerNavigator';
import { StaffNavigator } from './StaffNavigator';

export function RootNavigator() {
  const { user, bootstrapping, isLocked } = useAuth();

  if (bootstrapping) {
    return <SplashScreen />;
  }

  if (!user) {
    return <AuthNavigator />;
  }

  if (isLocked) {
    return <PinUnlockScreen />;
  }

  if (user.role === 'CUSTOMER' && user.residentStatus && user.residentStatus !== 'APPROVED') {
    return <ResidentApprovalScreen />;
  }

  const Navigator = user.role === 'STAFF'
    ? StaffNavigator
    : user.role === 'ADMIN'
      ? AdminNavigator
      : CustomerNavigator;
  return (
    <GuideProvider key={user.id + ':' + user.role} userId={user.id} role={user.role}>
      <Navigator />
    </GuideProvider>
  );
}
