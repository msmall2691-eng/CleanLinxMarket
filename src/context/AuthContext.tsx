import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, calendarGoogleProvider, googleProvider } from '../lib/firebase';
import { verifyBackendSession } from '../lib/apiClient';
import {
  normalizeAuthError,
  type AuthErrorFeedback,
} from '../lib/authErrors';
import {
  clearInMemoryCalendarToken,
  getInMemoryCalendarToken,
  setInMemoryCalendarToken,
} from '../lib/googleCalendar';
import {
  checkUserAccountExists,
  ensureUserAccount,
  getOwnCleanerProfile,
  initializeCleanerProfile,
  migrateLegacyAccountRole,
  saveCleanerProfile,
  updateUserPreferences,
} from '../services/linxFirestore';
import { DEFAULT_WEEKLY_AVAILABILITY } from '../data/availability';
import { todayIsoDate } from '../lib/ical';
import {
  clearAuthRedirectIntent,
  readAuthRedirectIntent,
  saveAuthRedirectIntent,
} from '../lib/authRedirectIntent';
import {
  isCustomerAccountRole,
  needsLegacyRoleMigration,
  type AccountRole,
  type ActiveView,
  type CleanerProfile,
  type HostType,
  type UserAccount,
  type UserRole,
  type WeeklyReminderDay,
} from '../types/linx';

export interface SignUpWithGoogleOptions {
  role: AccountRole;
  hostType: HostType;
  displayName?: string;
  termsAccepted?: boolean;
  termsVersion?: string;
  privacyVersion?: string;
}

export interface AccountSettingsPatch {
  displayName?: string;
  hostType?: HostType;
  weeklyReminderDay?: WeeklyReminderDay;
}

interface PendingAuthIntent {
  flow: 'signin' | 'signup';
  signup?: SignUpWithGoogleOptions;
  preferredHostType?: HostType;
}

export type RedirectSignInOutcome =
  | { kind: 'completed'; flow: 'signin' | 'signup'; role: UserRole; hostType: HostType }
  | { kind: 'needs_signup'; preferredHostType?: HostType };

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  /** Set once when a Google redirect sign-in (popup blocked) finishes on page load. */
  redirectSignInOutcome: RedirectSignInOutcome | null;
  clearRedirectSignInOutcome: () => void;
  userAccount: UserAccount | null;
  cleanerProfile: CleanerProfile | null;
  needsRoleMigration: boolean;
  authError: string | null;
  authErrorDetails: AuthErrorFeedback | null;
  signingIn: boolean;
  calendarAccessToken: string | null;
  calendarConnected: boolean;
  connectingCalendar: boolean;
  calendarAuthError: string | null;
  clearAuthError: () => void;
  clearCalendarAuthError: () => void;
  signUpWithGoogle: (options: SignUpWithGoogleOptions) => Promise<boolean>;
  signInWithGoogle: (preferredHostType?: HostType) => Promise<boolean | 'needs_signup'>;
  retrySessionVerification: () => Promise<boolean>;
  signOutAndResetAuth: () => Promise<void>;
  completeLegacyRoleMigration: (targetRole: AccountRole) => Promise<void>;
  connectGoogleCalendar: (fallbackPersona?: {
    activeView: ActiveView;
    hostType: HostType;
  }) => Promise<string | null>;
  disconnectGoogleCalendar: () => void;
  logout: () => Promise<void>;
  setHostType: (hostType: HostType) => Promise<void>;
  updateAccountSettings: (patch: AccountSettingsPatch) => Promise<void>;
  refreshCleanerProfile: () => Promise<void>;
  refreshAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [cleanerProfile, setCleanerProfile] = useState<CleanerProfile | null>(null);
  const [authErrorDetails, setAuthErrorDetails] = useState<AuthErrorFeedback | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [calendarAccessToken, setCalendarAccessToken] = useState<string | null>(() =>
    getInMemoryCalendarToken()
  );
  const [connectingCalendar, setConnectingCalendar] = useState(false);
  const [calendarAuthError, setCalendarAuthError] = useState<string | null>(null);

  // A stored intent means we are returning from a Google redirect. Mark interactive auth
  // as in flight from the very first render so onAuthStateChanged does not create the
  // account with a default role before the redirect handler applies the chosen one.
  const storedRedirectIntentRef = useRef(readAuthRedirectIntent());
  const interactiveAuthInFlightRef = useRef(storedRedirectIntentRef.current !== null);
  const pendingAuthIntentRef = useRef<PendingAuthIntent | null>(
    storedRedirectIntentRef.current
      ? {
          flow: storedRedirectIntentRef.current.flow,
          signup: storedRedirectIntentRef.current.signup,
          preferredHostType: storedRedirectIntentRef.current.preferredHostType,
        }
      : null
  );
  const redirectHandledRef = useRef(false);
  const [redirectSignInOutcome, setRedirectSignInOutcome] =
    useState<RedirectSignInOutcome | null>(null);

  const applyNormalizedAuthError = (
    err: unknown,
    flow: 'signin' | 'signup' | 'session_verify' | 'account_load'
  ): AuthErrorFeedback | null => {
    const normalized = normalizeAuthError(err, { flow });
    if (normalized) {
      setAuthErrorDetails(normalized);
    }
    return normalized;
  };

  const loadUserRecords = async (
    firebaseUser: User,
    options?: {
      signup?: SignUpWithGoogleOptions;
      preferredHostType?: HostType;
    }
  ): Promise<UserAccount | null> => {
    try {
      const { account, isNewUser } = await ensureUserAccount(firebaseUser, options?.signup);

      // Seamless non-destructive migration for legacy 'host' accounts -> 'customer'
      if (!isNewUser && account.role === 'host') {
        const migrated = await migrateLegacyAccountRole(firebaseUser.uid, 'customer');
        account.role = migrated.role;
        account.activeView = migrated.activeView;
      }

      // Never overwrite an existing user's role or activeView from frontend options.
      // Only non-role preferences (displayName / hostType for customers) may be updated.
      const patch: AccountSettingsPatch = {};
      if (options?.signup && !isNewUser) {
        if (
          options.signup.displayName &&
          options.signup.displayName.trim() &&
          options.signup.displayName.trim() !== account.displayName
        ) {
          patch.displayName = options.signup.displayName.trim();
          account.displayName = options.signup.displayName.trim();
        }
        if (
          isCustomerAccountRole(account.role) &&
          options.signup.hostType !== account.hostType
        ) {
          patch.hostType = options.signup.hostType;
          account.hostType = options.signup.hostType;
        }
      } else if (
        options?.preferredHostType &&
        isCustomerAccountRole(account.role) &&
        options.preferredHostType !== account.hostType
      ) {
        patch.hostType = options.preferredHostType;
        account.hostType = options.preferredHostType;
      }

      setUserAccount({ ...account });

      // Only cleaner-type accounts have a cleaner profile; skip the two reads for hosts.
      // A brand-new cleaner has none yet, so skip the lookup there too and create it below.
      const mayHaveProfile =
        !isCustomerAccountRole(account.role) && !(isNewUser && account.role === 'cleaner');
      const [, loadedProfile] = await Promise.all([
        Object.keys(patch).length > 0
          ? updateUserPreferences(firebaseUser.uid, patch)
          : Promise.resolve(),
        mayHaveProfile ? getOwnCleanerProfile(firebaseUser.uid) : Promise.resolve(null),
      ]);
      let profile = loadedProfile;

      // Automatically initialize a starter cleaner profile ONLY for new Cleaner accounts
      if (!profile && isNewUser && account.role === 'cleaner') {
        await initializeCleanerProfile(account.displayName);
        await saveCleanerProfile(firebaseUser.uid, true, {
          displayName: account.displayName,
          photoUrl: firebaseUser.photoURL || '',
          homeTown: '',
          serviceTowns: [],
          yearsExperience: 0,
          languages: ['English'],
          bringsSupplies: false,
          supplyNotes: '',
          bio: '',
          references: [],
          availability: DEFAULT_WEEKLY_AVAILABILITY,
          availabilityUpdatedAt: todayIsoDate(0),
          hourlyGuide: 0,
          bookingMode: 'manual',
          marketplaceActive: false,
        });
        profile = await getOwnCleanerProfile(firebaseUser.uid);
      }

      setCleanerProfile(profile);
      return account;
    } catch (err) {
      console.error('Failed loading user profile:', err);
      applyNormalizedAuthError(err, 'account_load');
      return null;
    }
  };

  /**
   * Verifies that the signed-in Firebase user can produce a valid ID token and
   * passes backend token verification (catching expired, revoked, malformed,
   * unverified-email, unavailable, or rate-limited session responses).
   */
  const verifyAuthenticatedSession = async (
    firebaseUser: User,
    forceRefresh: boolean
  ): Promise<boolean> => {
    try {
      const tokenResult = await firebaseUser.getIdTokenResult(forceRefresh);
      const expiresAtMs = Date.parse(tokenResult.expirationTime);
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
        throw Object.assign(new Error('Firebase ID token has already expired.'), {
          code: 'AUTH_TOKEN_EXPIRED',
          statusCode: 401,
          reasons: [
            'The token returned by Firebase Authentication is already past its expiration timestamp. Check that your device clock is accurate.',
          ],
        });
      }
      // The token was just (re)fetched above; forcing a second refresh here only added
      // another round trip to Firebase before the backend call.
      await verifyBackendSession({ forceTokenRefresh: false });
      return true;
    } catch (err) {
      applyNormalizedAuthError(err, 'session_verify');
      return false;
    }
  };

  // Handle redirect result on mount (for browsers where popup was blocked)
  useEffect(() => {
    if (redirectHandledRef.current) return;
    redirectHandledRef.current = true;

    (async () => {
      const hadStoredIntent = storedRedirectIntentRef.current !== null;
      try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
          interactiveAuthInFlightRef.current = true;
          setSigningIn(true);
          setUser(result.user);
          try {
            const verified = await verifyAuthenticatedSession(result.user, true);
            if (verified) {
              const intent = pendingAuthIntentRef.current;
              // Same guard as the popup sign-in path: an unknown account must go through
              // sign-up (and pick a role) instead of being silently created as a customer.
              if (intent?.flow === 'signin') {
                const exists = await checkUserAccountExists(result.user.uid);
                if (!exists) {
                  await signOut(auth);
                  setUser(null);
                  setRedirectSignInOutcome({
                    kind: 'needs_signup',
                    preferredHostType: intent.preferredHostType,
                  });
                  return;
                }
              }
              const account = await loadUserRecords(result.user, {
                signup: intent?.signup,
                preferredHostType: intent?.preferredHostType,
              });
              pendingAuthIntentRef.current = null;
              setAuthErrorDetails(null);
              if (account) {
                setRedirectSignInOutcome({
                  kind: 'completed',
                  flow: intent?.flow ?? 'signin',
                  role: account.role,
                  hostType: account.hostType,
                });
              }
            }
          } finally {
            interactiveAuthInFlightRef.current = false;
            setSigningIn(false);
          }
        } else if (hadStoredIntent) {
          // Redirect came back without a result (cancelled, or a stale intent). If Firebase
          // already restored a session, load it now since onAuthStateChanged was told to wait.
          interactiveAuthInFlightRef.current = false;
          pendingAuthIntentRef.current = null;
          if (auth.currentUser) {
            await loadUserRecords(auth.currentUser);
          }
        }
      } catch (err) {
        interactiveAuthInFlightRef.current = false;
        pendingAuthIntentRef.current = null;
        applyNormalizedAuthError(err, 'signin');
      } finally {
        storedRedirectIntentRef.current = null;
        clearAuthRedirectIntent();
      }
    })();
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        if (!interactiveAuthInFlightRef.current) {
          await loadUserRecords(firebaseUser);
        }
      } else {
        clearInMemoryCalendarToken();
        setCalendarAccessToken(null);
        setUserAccount(null);
        setCleanerProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const isRateLimitActive = (): boolean => {
    if (
      authErrorDetails?.category === 'rate_limit' &&
      authErrorDetails.retryAtMs &&
      authErrorDetails.retryAtMs > Date.now()
    ) {
      return true;
    }
    return false;
  };

  const signUpWithGoogle = async (options: SignUpWithGoogleOptions): Promise<boolean> => {
    if (isRateLimitActive()) {
      return false;
    }
    setAuthErrorDetails(null);
    setSigningIn(true);
    interactiveAuthInFlightRef.current = true;
    pendingAuthIntentRef.current = { flow: 'signup', signup: options };
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        setUser(result.user);
        const verified = await verifyAuthenticatedSession(result.user, true);
        if (!verified) {
          return false;
        }
        const account = await loadUserRecords(result.user, { signup: options });
        if (account) {
          pendingAuthIntentRef.current = null;
          setAuthErrorDetails(null);
          return true;
        }
      }
      return false;
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
      // Fallback to redirect for browsers that block popups or third-party cookies
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/unauthorized-domain' ||
        code === 'auth/internal-error'
      ) {
        try {
          saveAuthRedirectIntent({ flow: 'signup', signup: options });
          await signInWithRedirect(auth, googleProvider);
          return false; // page will reload
        } catch {
          clearAuthRedirectIntent();
          // redirect itself failed, show original error
        }
      }
      applyNormalizedAuthError(err, 'signup');
      return false;
    } finally {
      interactiveAuthInFlightRef.current = false;
      setSigningIn(false);
    }
  };

  const signInWithGoogle = async (preferredHostType?: HostType): Promise<boolean | 'needs_signup'> => {
    if (isRateLimitActive()) {
      return false;
    }
    setAuthErrorDetails(null);
    setSigningIn(true);
    interactiveAuthInFlightRef.current = true;
    pendingAuthIntentRef.current = { flow: 'signin', preferredHostType };
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        setUser(result.user);
        const verified = await verifyAuthenticatedSession(result.user, true);
        if (!verified) {
          return false;
        }
        const exists = await checkUserAccountExists(result.user.uid);
        if (!exists) {
          await signOut(auth);
          setUser(null);
          return 'needs_signup';
        }
        const account = await loadUserRecords(result.user, {
          preferredHostType,
        });
        if (account) {
          pendingAuthIntentRef.current = null;
          setAuthErrorDetails(null);
          return true;
        }
      }
      return false;
    } catch (err: unknown) {
      const code = typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/unauthorized-domain' ||
        code === 'auth/internal-error'
      ) {
        try {
          saveAuthRedirectIntent({ flow: 'signin', preferredHostType });
          await signInWithRedirect(auth, googleProvider);
          return false;
        } catch {
          clearAuthRedirectIntent();
          // redirect itself failed, show original error
        }
      }
      applyNormalizedAuthError(err, 'signin');
      return false;
    } finally {
      interactiveAuthInFlightRef.current = false;
      setSigningIn(false);
    }
  };

  const retrySessionVerification = async (): Promise<boolean> => {
    if (isRateLimitActive()) {
      return false;
    }
    const currentUser = auth.currentUser;
    if (!currentUser) {
      const intent = pendingAuthIntentRef.current;
      if (intent?.flow === 'signup' && intent.signup) {
        return signUpWithGoogle(intent.signup);
      }
      const result = await signInWithGoogle(intent?.preferredHostType);
      return result === 'needs_signup' ? false : result;
    }

    setAuthErrorDetails(null);
    setSigningIn(true);
    interactiveAuthInFlightRef.current = true;
    try {
      const verified = await verifyAuthenticatedSession(currentUser, true);
      if (!verified) {
        return false;
      }
      const intent = pendingAuthIntentRef.current;
      const account = await loadUserRecords(currentUser, {
        signup: intent?.signup,
        preferredHostType: intent?.preferredHostType,
      });
      if (account) {
        pendingAuthIntentRef.current = null;
        setAuthErrorDetails(null);
        return true;
      }
      return false;
    } catch (err) {
      applyNormalizedAuthError(err, 'session_verify');
      return false;
    } finally {
      interactiveAuthInFlightRef.current = false;
      setSigningIn(false);
    }
  };

  const signOutAndResetAuth = async (): Promise<void> => {
    clearInMemoryCalendarToken();
    setCalendarAccessToken(null);
    pendingAuthIntentRef.current = null;
    try {
      await signOut(auth);
    } finally {
      setUser(null);
      setUserAccount(null);
      setCleanerProfile(null);
      setAuthErrorDetails(null);
    }
  };

  const completeLegacyRoleMigration = async (targetRole: AccountRole): Promise<void> => {
    if (!user || !userAccount) return;
    const migrated = await migrateLegacyAccountRole(user.uid, targetRole);
    setUserAccount(migrated);
    const updatedProfile = await getOwnCleanerProfile(user.uid);
    setCleanerProfile(updatedProfile);
  };

  const connectGoogleCalendar = async (fallbackPersona?: {
    activeView: ActiveView;
    hostType: HostType;
  }): Promise<string | null> => {
    setCalendarAuthError(null);
    setConnectingCalendar(true);
    try {
      const result = await signInWithPopup(auth, calendarGoogleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const token = credential?.accessToken || null;
      if (!token) {
        throw new Error('Could not obtain Google Calendar access permission. Please try again.');
      }
      setInMemoryCalendarToken(token);
      setCalendarAccessToken(token);
      if (result.user) {
        await loadUserRecords(
          result.user,
          fallbackPersona
            ? {
                preferredHostType: fallbackPersona.hostType,
              }
            : undefined
        );
      }
      return token;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Calendar connection cancelled.';
      if (!msg.includes('popup-closed-by-user') && !msg.includes('cancelled-popup-request')) {
        setCalendarAuthError(
          'Could not connect Google Calendar. Please allow popups and grant calendar access.'
        );
      }
      return null;
    } finally {
      setConnectingCalendar(false);
    }
  };

  const disconnectGoogleCalendar = () => {
    clearInMemoryCalendarToken();
    setCalendarAccessToken(null);
    setCalendarAuthError(null);
  };

  const logout = async () => {
    clearInMemoryCalendarToken();
    setCalendarAccessToken(null);
    pendingAuthIntentRef.current = null;
    await signOut(auth);
    setUserAccount(null);
    setCleanerProfile(null);
  };

  const setHostType = async (hostType: HostType) => {
    if (!user || !isCustomerAccountRole(userAccount?.role)) return;
    setUserAccount((prev) => (prev ? { ...prev, hostType } : prev));
    await updateUserPreferences(user.uid, { hostType });
  };

  const updateAccountSettings = async (patch: AccountSettingsPatch) => {
    if (!user) return;
    const safePatch: AccountSettingsPatch = {};
    if (patch.displayName !== undefined) safePatch.displayName = patch.displayName;
    if (patch.hostType !== undefined && isCustomerAccountRole(userAccount?.role)) {
      safePatch.hostType = patch.hostType;
    }
    if (patch.weeklyReminderDay !== undefined) {
      safePatch.weeklyReminderDay = patch.weeklyReminderDay;
    }
    if (Object.keys(safePatch).length === 0) return;
    setUserAccount((prev) => (prev ? { ...prev, ...safePatch } : prev));
    await updateUserPreferences(user.uid, safePatch);
  };

  const refreshCleanerProfile = async () => {
    if (!user) return;
    const profile = await getOwnCleanerProfile(user.uid);
    setCleanerProfile(profile);
  };

  const refreshAccount = async () => {
    if (!user) return;
    const { account } = await ensureUserAccount(user);
    setUserAccount(account);
  };

  const needsRoleMigration = Boolean(user && needsLegacyRoleMigration(userAccount?.role));
  const authError = authErrorDetails?.message ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        redirectSignInOutcome,
        clearRedirectSignInOutcome: () => setRedirectSignInOutcome(null),
        userAccount,
        cleanerProfile,
        needsRoleMigration,
        authError,
        authErrorDetails,
        signingIn,
        calendarAccessToken,
        calendarConnected: Boolean(calendarAccessToken),
        connectingCalendar,
        calendarAuthError,
        clearAuthError: () => setAuthErrorDetails(null),
        clearCalendarAuthError: () => setCalendarAuthError(null),
        signUpWithGoogle,
        signInWithGoogle,
        retrySessionVerification,
        signOutAndResetAuth,
        completeLegacyRoleMigration,
        connectGoogleCalendar,
        disconnectGoogleCalendar,
        logout,
        setHostType,
        updateAccountSettings,
        refreshCleanerProfile,
        refreshAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
