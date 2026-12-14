import React from 'react';
import { useAuth } from '../context/AuthContext';
import { PinUnlockScreen } from '../screens/auth/PinUnlockScreen';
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

  if (user.role === 'STAFF') {
    return <StaffNavigator />;
  }

  if (user.role === 'ADMIN') {
    return <AdminNavigator />;
  }

  return <CustomerNavigator />;
}
