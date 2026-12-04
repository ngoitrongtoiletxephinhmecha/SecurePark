import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import { APP_LOCK_BACKGROUND_MS, APP_LOCK_INACTIVITY_MS } from '../config/env';
import { useAuth } from './AuthContext';

interface AppLockContextValue {
  isPrivacyObscured: boolean;
  recordUserActivity: () => void;
}

const AppLockContext = createContext<AppLockContextValue>({
  isPrivacyObscured: false,
  recordUserActivity: () => {},
});

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { user, pinRecord, isLocked, setAppLocked } = useAuth();
  const [isPrivacyObscured, setIsPrivacyObscured] = useState(false);

  const backgroundedAtRef = useRef<number | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearInactivityTimer = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
  }, []);

  const recordUserActivity = useCallback(() => {
    clearInactivityTimer();
    if (!user || !pinRecord || isLocked) {
      return;
    }

    inactivityTimerRef.current = setTimeout(() => {
      setAppLocked(true);
    }, APP_LOCK_INACTIVITY_MS);
  }, [clearInactivityTimer, isLocked, pinRecord, setAppLocked, user]);

  useEffect(() => {
    recordUserActivity();
    return () => clearInactivityTimer();
  }, [recordUserActivity, clearInactivityTimer]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'inactive' || nextState === 'background') {
        setIsPrivacyObscured(true);
        if (backgroundedAtRef.current === null) {
          backgroundedAtRef.current = Date.now();
        }
        clearInactivityTimer();
      } else if (nextState === 'active') {
        setIsPrivacyObscured(false);
        const leftAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;

        if (leftAt !== null && user && pinRecord) {
          const awayDuration = Date.now() - leftAt;
          if (awayDuration >= APP_LOCK_BACKGROUND_MS) {
            setAppLocked(true);
            return;
          }
        }
        recordUserActivity();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [clearInactivityTimer, pinRecord, recordUserActivity, setAppLocked, user]);

  return (
    <AppLockContext.Provider value={{ isPrivacyObscured, recordUserActivity }}>
      {children}
    </AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockContextValue {
  return useContext(AppLockContext);
}
