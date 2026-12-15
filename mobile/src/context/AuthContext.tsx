import { useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  createPinRecord,
  evaluatePinAttempt,
  PinLockRecord,
  PinVerificationResult,
} from '../security/pinCrypto';
import { registerSessionInvalidatedHandler } from '../services/apiClient';
import { authApi } from '../services/endpoints';
import {
  clearPinRecord,
  clearRefreshToken,
  loadPinRecord,
  loadRefreshToken,
  savePinRecord,
  saveRefreshToken,
} from '../services/secureStorage';
import { clearAccessToken, setAccessToken } from '../services/tokenMemory';
import { AuthResponse, MfaLoginChallenge, UserProfile } from '../types/api';

export interface LogoutResult {
  serverConfirmed: boolean;
  notice?: string;
}

export interface LoginStepResult {
  mfaChallenge?: MfaLoginChallenge;
}

interface AuthContextValue {
  user: UserProfile | null;
  bootstrapping: boolean;
  pinRecord: PinLockRecord | null;
  pinStorageCorrupted: boolean;
  isLocked: boolean;
  noticeMessage: string | null;
  clearNotice: () => void;
  login: (email: string, password: string) => Promise<LoginStepResult>;
  completeMfaLogin: (challengeToken: string, code: string) => Promise<void>;
  register: (payload: {
    fullName: string;
    email: string;
    password: string;
    phone?: string;
  }) => Promise<void>;
  logout: () => Promise<LogoutResult>;
  refreshUserProfile: () => Promise<void>;
  setAppLocked: (locked: boolean) => void;
  setupPin: (pin: string, enableBiometrics: boolean) => Promise<void>;
  toggleBiometrics: (enabled: boolean) => Promise<void>;
  verifyPin: (candidatePin: string) => Promise<PinVerificationResult>;
  unlockWithBiometricsSuccess: () => Promise<void>;
  handleForgotOrCorruptedPin: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [pinRecord, setPinRecord] = useState<PinLockRecord | null>(null);
  const [pinStorageCorrupted, setPinStorageCorrupted] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  const wipeLocalAuth = useCallback(
    async (notice?: string) => {
      clearAccessToken();
      await clearRefreshToken().catch(() => undefined);
      queryClient.clear();
      setUser(null);
      setPinRecord(null);
      setPinStorageCorrupted(false);
      setIsLocked(false);
      if (notice) {
        setNoticeMessage(notice);
      }
    },
    [queryClient],
  );

  useEffect(() => {
    registerSessionInvalidatedHandler(() => {
      void wipeLocalAuth('Phiên đăng nhập đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.');
    });
  }, [wipeLocalAuth]);

  const hydratePinForUser = useCallback(async (userId: string, lockIfPresent: boolean) => {
    const loaded = await loadPinRecord(userId);
    setPinRecord(loaded.record);
    setPinStorageCorrupted(loaded.corrupted);
    if (loaded.corrupted) {
      setIsLocked(true);
    } else if (loaded.record && lockIfPresent) {
      setIsLocked(true);
    } else {
      setIsLocked(false);
    }
  }, []);

  const applyAuthSuccess = useCallback(
    async (authData: AuthResponse, lockIfPinExists: boolean) => {
      queryClient.clear();
      setAccessToken(authData.tokens.accessToken);
      await saveRefreshToken(authData.tokens.refreshToken);
      setUser(authData.user);
      setNoticeMessage(null);
      await hydratePinForUser(authData.user.id, lockIfPinExists);
    },
    [hydratePinForUser, queryClient],
  );

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const storedRefresh = await loadRefreshToken();
        if (!storedRefresh) {
          return;
        }
        const refreshed = await authApi.refresh(storedRefresh);
        if (!mounted) {
          return;
        }
        await applyAuthSuccess(refreshed, true);
      } catch {
        if (mounted) {
          await wipeLocalAuth();
        }
      } finally {
        if (mounted) {
          setBootstrapping(false);
        }
      }
    })();

    return () => {
      mounted = false;
    };
  }, [applyAuthSuccess, wipeLocalAuth]);

  const login = useCallback(
    async (email: string, password: string): Promise<LoginStepResult> => {
      const result = await authApi.login({ email, password });
      if ('mfaRequired' in result) {
        return { mfaChallenge: result };
      }
      await applyAuthSuccess(result, false);
      return {};
    },
    [applyAuthSuccess],
  );

  const completeMfaLogin = useCallback(
    async (challengeToken: string, code: string) => {
      const authData = await authApi.verifyMfaLogin({ challengeToken, code });
      await applyAuthSuccess(authData, false);
    },
    [applyAuthSuccess],
  );

  const register = useCallback(
    async (payload: { fullName: string; email: string; password: string; phone?: string }) => {
      const authData = await authApi.register(payload);
      await applyAuthSuccess(authData, false);
    },
    [applyAuthSuccess],
  );

  const logout = useCallback(async (): Promise<LogoutResult> => {
    let serverConfirmed = false;
    try {
      await authApi.logout();
      serverConfirmed = true;
    } catch {
      serverConfirmed = false;
    }

    const notice = serverConfirmed
      ? undefined
      : 'Đã xóa thông tin đăng nhập trên thiết bị, nhưng chưa xác nhận thu hồi phiên từ máy chủ do lỗi mạng.';

    await wipeLocalAuth(notice);
    return { serverConfirmed, notice };
  }, [wipeLocalAuth]);

  const refreshUserProfile = useCallback(async () => {
    const me = await authApi.getMe();
    setUser(me);
  }, []);

  const setAppLocked = useCallback(
    (locked: boolean) => {
      if (!user) {
        return;
      }
      if (locked && !pinRecord && !pinStorageCorrupted) {
        return;
      }
      setIsLocked(locked);
    },
    [pinRecord, pinStorageCorrupted, user],
  );

  const setupPin = useCallback(
    async (pin: string, enableBiometrics: boolean) => {
      if (!user) {
        throw new Error('Cần đăng nhập trước khi thiết lập mã PIN.');
      }
      const salt = await Crypto.getRandomBytesAsync(16);
      const record = createPinRecord(pin, salt, enableBiometrics);
      await savePinRecord(user.id, record);
      setPinRecord(record);
      setPinStorageCorrupted(false);
      setIsLocked(false);
    },
    [user],
  );

  const toggleBiometrics = useCallback(
    async (enabled: boolean) => {
      if (!user || !pinRecord) {
        return;
      }
      const next: PinLockRecord = { ...pinRecord, biometricEnabled: enabled };
      await savePinRecord(user.id, next);
      setPinRecord(next);
    },
    [pinRecord, user],
  );

  const verifyPin = useCallback(
    async (candidatePin: string): Promise<PinVerificationResult> => {
      if (!user || !pinRecord) {
        throw new Error('Không tìm thấy cấu hình mã PIN.');
      }
      const result = evaluatePinAttempt(pinRecord, candidatePin, Date.now());
      await savePinRecord(user.id, result.nextRecord);
      setPinRecord(result.nextRecord);
      if (result.success) {
        setIsLocked(false);
      }
      return result;
    },
    [pinRecord, user],
  );

  const unlockWithBiometricsSuccess = useCallback(async () => {
    if (!user || !pinRecord) {
      return;
    }
    const resetRecord: PinLockRecord = {
      ...pinRecord,
      failedAttempts: 0,
      lockoutUntilMs: null,
    };
    await savePinRecord(user.id, resetRecord);
    setPinRecord(resetRecord);
    setIsLocked(false);
  }, [pinRecord, user]);

  const handleForgotOrCorruptedPin = useCallback(async () => {
    const currentUserId = user?.id;
    try {
      await authApi.logout();
    } catch {
      // Best-effort server revoke before clearing local credentials
    }
    if (currentUserId) {
      await clearPinRecord(currentUserId).catch(() => undefined);
    }
    await wipeLocalAuth('Vui lòng đăng nhập lại bằng mật khẩu để thiết lập mã PIN mới.');
  }, [user?.id, wipeLocalAuth]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      bootstrapping,
      pinRecord,
      pinStorageCorrupted,
      isLocked,
      noticeMessage,
      clearNotice: () => setNoticeMessage(null),
      login,
      completeMfaLogin,
      register,
      logout,
      refreshUserProfile,
      setAppLocked,
      setupPin,
      toggleBiometrics,
      verifyPin,
      unlockWithBiometricsSuccess,
      handleForgotOrCorruptedPin,
    }),
    [
      user,
      bootstrapping,
      pinRecord,
      pinStorageCorrupted,
      isLocked,
      noticeMessage,
      login,
      completeMfaLogin,
      register,
      logout,
      refreshUserProfile,
      setAppLocked,
      setupPin,
      toggleBiometrics,
      verifyPin,
      unlockWithBiometricsSuccess,
      handleForgotOrCorruptedPin,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
