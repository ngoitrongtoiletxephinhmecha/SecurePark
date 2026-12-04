import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PrivacyShieldOverlay } from './src/components/PrivacyShieldOverlay';
import { AppLockProvider, useAppLock } from './src/context/AppLockContext';
import { AuthProvider } from './src/context/AuthContext';
import { RootNavigator } from './src/navigation/RootNavigator';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
    mutations: {
      retry: 0,
    },
  },
});

function AppShell() {
  const { isPrivacyObscured, recordUserActivity } = useAppLock();

  return (
    <View style={styles.root} onTouchStart={recordUserActivity}>
      <NavigationContainer onStateChange={recordUserActivity}>
        <RootNavigator />
      </NavigationContainer>
      <PrivacyShieldOverlay visible={isPrivacyObscured} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <AppLockProvider>
            <StatusBar style="dark" />
            <AppShell />
          </AppLockProvider>
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
