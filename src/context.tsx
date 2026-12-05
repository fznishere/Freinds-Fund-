import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import type { FundSettings } from './constants/config';
import type { UserProfile } from './types';
import { observeAuth } from './services/auth';
import { claimMemberProfile, getProfileForAuth } from './services/members';
import { loadSettings } from './services/settings';

// App Appearance (theme picker) was removed. The app always uses the base dark-neon theme.
const LEGACY_THEME_STORAGE_KEY = 'friends-fund-theme';

export function ThemeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    document.documentElement.dataset.theme = 'midnight';
    try { localStorage.removeItem(LEGACY_THEME_STORAGE_KEY); } catch { /* Storage may be unavailable. */ }
  }, []);
  return <>{children}</>;
}

interface AuthContextValue {
  authUser: User | null;
  profile: UserProfile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
}
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let generation = 0;
    const unsubscribe = observeAuth((user) => {
      const requestGeneration = ++generation;
      setAuthUser(user);
      setProfile(null);
      if (!user || !user.emailVerified || !user.email) {
        setLoading(false);
        return;
      }
      setLoading(true);
      void (async () => {
        try {
          let result = await getProfileForAuth(user.email!);
          if (result?.role === 'member' && result.status === 'active' && result.uid !== user.uid) {
            result = await claimMemberProfile(user);
          }
          if (requestGeneration === generation) setProfile(result);
        } catch {
          if (requestGeneration === generation) setProfile(null);
        } finally {
          if (requestGeneration === generation) setLoading(false);
        }
      })();
    });
    return () => { generation += 1; unsubscribe(); };
  }, []);

  const refreshProfile = async () => {
    if (!authUser?.email || !authUser.emailVerified) return;
    await authUser.getIdToken(true);
    let result = await getProfileForAuth(authUser.email);
    if (result?.role === 'member' && result.status === 'active' && result.uid !== authUser.uid) {
      result = await claimMemberProfile(authUser);
    }
    setProfile(result);
  };

  const value = useMemo(() => ({ authUser, profile, loading, refreshProfile }), [authUser, profile, loading]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider is missing.');
  return value;
}

interface SettingsContextValue {
  settings: FundSettings | null;
  settingsError: string;
  settingsLoading: boolean;
  refreshSettings: () => Promise<void>;
}
const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const [settings, setSettings] = useState<FundSettings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [settingsLoading, setSettingsLoading] = useState(false);
  const refreshSettings = async () => {
    if (!profile) {
      setSettings(null);
      return;
    }
    setSettingsLoading(true);
    try {
      setSettings(await loadSettings());
      setSettingsError('');
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'Fund settings could not be loaded.');
    } finally {
      setSettingsLoading(false);
    }
  };
  useEffect(() => { void refreshSettings(); }, [profile?.email]);
  const value = useMemo(() => ({ settings, settingsError, settingsLoading, refreshSettings }), [settings, settingsError, settingsLoading]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useFundSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error('SettingsProvider is missing.');
  return value;
}
