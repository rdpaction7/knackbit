import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { SocialLogin } from '@capgo/capacitor-social-login';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth, formatFirestoreErrorMessage, testFirestoreConnection } from '@/src/lib/firebase';
import { OWNER_EMAIL } from '@/src/lib/constants';
import { SITE_ORIGIN } from '@/src/lib/seoMeta';
import { getAdminStatus } from '@/src/services/apiService';
import {
  ensureUserInitialized,
  getStreakRecord,
  getUserAccountStatusDoc,
  subscribeToNotifications,
  subscribeToUserAccount,
  subscribeToWallet,
  syncMyVerifiedBadge,
} from '@/src/services/firestoreService';
import { checkAccountSuspendedViaSupabase } from '@/src/services/suspendedUsersService';
import type { AppNotification, PublicProfile, StreakRecord, UserAccount, Wallet } from '@/src/types';

export interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  checkingSuspension: boolean;
  isSuspended: boolean;
  suspensionSource: 'firestore' | 'supabase' | null;
  isDemo: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  account: UserAccount | null;
  profile: PublicProfile | null;
  wallet: Wallet | null;
  streak: StreakRecord | null;
  notifications: AppNotification[];
  firestoreError: string | null;
  clearFirestoreError: () => void;
  refreshUserData: () => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  logout: () => Promise<void>;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [checkingSuspension, setCheckingSuspension] = useState(false);
  const [isSuspended, setIsSuspended] = useState(false);
  const [suspensionSource, setSuspensionSource] = useState<'firestore' | 'supabase' | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [streak, setStreak] = useState<StreakRecord | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);
  const loadInFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const nativeGoogleInitRef = useRef(false);
  const isSuspendedRef = useRef(false);

  const lockSuspendedSession = useCallback(
    (
      firebaseUser: User,
      source: 'firestore' | 'supabase',
      existingDoc: UserAccount | null
    ) => {
      const email = (firebaseUser.email || '').toLowerCase();
      isSuspendedRef.current = true;
      setIsSuspended(true);
      setSuspensionSource(source);
      setIsDemo(false);
      setIsAdmin(false);
      setIsOwner(false);
      setProfile(null);
      setWallet(null);
      setStreak(null);
      setNotifications([]);
      setFirestoreError(null);
      setAccount(
        existingDoc ?? {
          uid: firebaseUser.uid,
          email,
          displayName: firebaseUser.displayName || email.split('@')[0] || 'Member',
          role: 'member',
          status: 'suspended',
          createdAt: null,
          updatedAt: null,
        }
      );
      setCheckingSuspension(false);
    },
    []
  );

  const loadUserFirestoreState = useCallback(
    async (firebaseUser: User) => {
      const existing = loadInFlightRef.current.get(firebaseUser.uid);
      if (existing) {
        return existing;
      }

      const promise = (async () => {
        setCheckingSuspension(true);
        try {
          if (firebaseUser.emailVerified) {
            const tokenRes = await firebaseUser.getIdTokenResult();
            if (!tokenRes.claims.email_verified) {
              await firebaseUser.getIdToken(true);
            }
          }
        } catch {
          // Proceed cleanly even if token claim inspection fails
        }

        const email = (firebaseUser.email || '').toLowerCase();
        const isOwnerAccount = email === OWNER_EMAIL;

        // 1. CHECK FOR SUSPENDED ACCOUNT FIRST (Firestore + Supabase RPC)
        // Strictly runs BEFORE ensureUserInitialized so suspended accounts cannot create wallets/records.
        try {
          const [existingAccountDoc, suspendedInSupabase] = await Promise.all([
            getUserAccountStatusDoc(firebaseUser.uid),
            isOwnerAccount
              ? Promise.resolve(false)
              : checkAccountSuspendedViaSupabase({ uid: firebaseUser.uid, email }).catch(() => false),
          ]);

          const suspendedInFirestore =
            !isOwnerAccount && existingAccountDoc?.status === 'suspended';

          if (suspendedInFirestore || suspendedInSupabase) {
            lockSuspendedSession(
              firebaseUser,
              suspendedInFirestore ? 'firestore' : 'supabase',
              existingAccountDoc
            );
            return;
          }
        } catch {
          // Proceed to initialization only if status checks did not flag suspension
        }

        isSuspendedRef.current = false;
        setIsSuspended(false);
        setSuspensionSource(null);
        setCheckingSuspension(false);

        try {
          const initialized = await ensureUserInitialized({
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Member',
          });
          if (initialized.account?.status === 'suspended' && !isOwnerAccount) {
            lockSuspendedSession(firebaseUser, 'firestore', initialized.account);
            return;
          }
          setAccount(initialized.account);
          setProfile(initialized.profile);
          setWallet(initialized.wallet);
          setStreak(initialized.streak);
          setFirestoreError(null);
        } catch (err) {
          setFirestoreError(formatFirestoreErrorMessage(err, 'Unable to sync profile data with Firestore.'));
        }

        // Verify Owner or Promoted Admin claim via backend + Firestore admins/{uid}
        let hasPrivilegedRole = isOwnerAccount;
        let resolvedOwnerFlag = isOwnerAccount;
        let resolvedAdminFlag = isOwnerAccount;
        try {
          const status = await getAdminStatus();
          resolvedOwnerFlag = status.isOwner || isOwnerAccount;
          resolvedAdminFlag = status.isAdmin || status.isOwner || isOwnerAccount;
          hasPrivilegedRole = resolvedAdminFlag || resolvedOwnerFlag;
          setIsOwner(resolvedOwnerFlag);
          setIsAdmin(resolvedAdminFlag);
        } catch {
          setIsOwner(isOwnerAccount);
          setIsAdmin(isOwnerAccount);
        }
        void syncMyVerifiedBadge(firebaseUser.uid, hasPrivilegedRole, {
          isOwner: resolvedOwnerFlag,
          isAdmin: resolvedAdminFlag,
        });
      })();

      loadInFlightRef.current.set(firebaseUser.uid, promise);
      try {
        await promise;
      } finally {
        loadInFlightRef.current.delete(firebaseUser.uid);
        setCheckingSuspension(false);
      }
    },
    [lockSuspendedSession]
  );

  const refreshUserData = useCallback(async () => {
    if (!user) return;
    await loadUserFirestoreState(user);
    if (isSuspendedRef.current) return;
    try {
      const s = await getStreakRecord(user.uid);
      if (s) setStreak(s);
    } catch {
      // Handled at feature layer
    }
  }, [user, loadUserFirestoreState]);

  useEffect(() => {
    testFirestoreConnection().then((res) => {
      if (!res.ok && res.message) {
        setFirestoreError(res.message);
      }
    });

    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      if (firebaseUser) {
        setCheckingSuspension(true);
        isSuspendedRef.current = false;
        setIsSuspended(false);
        setSuspensionSource(null);
        setIsDemo(false);
        setUser(firebaseUser);
        setAuthReady(true);
        void loadUserFirestoreState(firebaseUser);
      } else {
        setUser(null);
        setAuthReady(true);
        isSuspendedRef.current = false;
        setIsSuspended(false);
        setSuspensionSource(null);
        setCheckingSuspension(false);
        setAccount(null);
        setProfile(null);
        setWallet(null);
        setStreak(null);
        setNotifications([]);
        setIsAdmin(false);
        setIsOwner(false);
      }
    });

    return () => unsubAuth();
  }, [loadUserFirestoreState]);

  // Real-time listener on users/{uid} so mid-session suspensions take effect immediately
  useEffect(() => {
    if (!user) return;
    const email = (user.email || '').toLowerCase();
    if (email === OWNER_EMAIL) return;

    let unsubAccount: (() => void) | undefined;
    try {
      unsubAccount = subscribeToUserAccount(
        user.uid,
        (acc) => {
          if (acc?.status === 'suspended') {
            lockSuspendedSession(user, 'firestore', acc);
            return;
          }
          if (acc) {
            setAccount(acc);
            if (isSuspendedRef.current && acc.status === 'active') {
              void loadUserFirestoreState(user);
            }
          }
        },
        () => {
          // Ignore listener transient warning
        }
      );
    } catch {
      // Fallback to initial load
    }

    return () => {
      if (unsubAccount) unsubAccount();
    };
  }, [user, lockSuspendedSession, loadUserFirestoreState]);

  useEffect(() => {
    if (!user || checkingSuspension || isSuspended) return;
    let unsubWallet: (() => void) | undefined;
    let unsubNotifs: (() => void) | undefined;

    try {
      unsubWallet = subscribeToWallet(
        user.uid,
        (w) => {
          if (w) setWallet(w);
        },
        (err) => {
          console.warn('Wallet listener fallback:', err);
        }
      );
      unsubNotifs = subscribeToNotifications(user.uid, (list) => {
        setNotifications(list);
      });
    } catch (err) {
      console.warn('Subscription setup warning:', err);
    }

    return () => {
      if (unsubWallet) unsubWallet();
      if (unsubNotifs) unsubNotifs();
    };
  }, [user, checkingSuspension, isSuspended]);

  const validateGmailOnly = (emailVal: string) => {
    const clean = emailVal.trim().toLowerCase();
    if (!clean.endsWith('@gmail.com')) {
      throw new Error('Only @gmail.com email addresses are allowed.');
    }
    const localPart = clean.slice(0, clean.indexOf('@'));
    if (localPart.includes('+') || localPart.includes('.')) {
      throw new Error('Gmail addresses with plus (+) or dots (.) are not allowed.');
    }
    return clean;
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized.');
    const validatedEmail = validateGmailOnly(email);
    const cred = await createUserWithEmailAndPassword(auth, validatedEmail, password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 80) });
    }
    await sendEmailVerification(cred.user);
    setIsDemo(false);
    void loadUserFirestoreState(cred.user);
  };

  const signInWithEmail = async (email: string, password: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized.');
    const validatedEmail = validateGmailOnly(email);
    await signInWithEmailAndPassword(auth, validatedEmail, password);
    setIsDemo(false);
  };

  const signInWithNativeCredential = useCallback(
    async (idToken?: string | null, accessToken?: string | null) => {
      if (!auth) throw new Error('Firebase Auth is not initialized.');
      if (!idToken && !accessToken) {
        throw new Error('Google Sign-In did not return a valid token.');
      }
      const credential = GoogleAuthProvider.credential(idToken || null, accessToken || null);
      const res = await signInWithCredential(auth, credential);
      const gEmail = res.user.email || '';
      try {
        validateGmailOnly(gEmail);
      } catch (err) {
        await SocialLogin.logout({ provider: 'google' }).catch(() => {});
        await auth.signOut();
        throw err;
      }
      setIsDemo(false);
    },
    []
  );

  // Handle cold-start deep link if Android recreated the app during Chrome Custom Tabs Google OAuth
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let active = true;
    CapacitorApp.getLaunchUrl()
      .then((launch) => {
        if (!active || !launch?.url) return;
        if (!launch.url.startsWith('com.webapp.skillswap://google-auth')) return;
        const parsed = new URL(launch.url);
        const idToken = parsed.searchParams.get('idToken');
        const accessToken = parsed.searchParams.get('accessToken');
        if (idToken || accessToken) {
          void signInWithNativeCredential(idToken, accessToken).catch((err) => {
            console.warn('Cold-start native Google credential sign-in warning:', err);
          });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [signInWithNativeCredential]);

  const signInWithChromeCustomTab = async () => {
    const authBridgeUrl = `${SITE_ORIGIN}/?nativeGoogleAuth=1`;

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let authCallbackReceived = false;
      let cancelTimer: ReturnType<typeof setTimeout> | undefined;
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      let urlListenerHandle: { remove: () => Promise<void> } | undefined;
      let browserListenerHandle: { remove: () => Promise<void> } | undefined;

      const cleanup = () => {
        if (cancelTimer) clearTimeout(cancelTimer);
        if (timeoutTimer) clearTimeout(timeoutTimer);
        void urlListenerHandle?.remove().catch(() => {});
        void browserListenerHandle?.remove().catch(() => {});
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        cleanup();
        void Browser.close().catch(() => {});
        resolve();
      };

      const finishReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        void Browser.close().catch(() => {});
        reject(err instanceof Error ? err : new Error(String(err || 'Google Sign-In failed.')));
      };

      void Promise.all([
        CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
          if (!url || !url.startsWith('com.webapp.skillswap://google-auth')) return;
          authCallbackReceived = true;
          if (cancelTimer) clearTimeout(cancelTimer);
          try {
            const parsed = new URL(url);
            const errorParam = parsed.searchParams.get('error');
            if (errorParam) {
              finishReject(new Error(errorParam));
              return;
            }
            const idToken = parsed.searchParams.get('idToken');
            const accessToken = parsed.searchParams.get('accessToken');
            await signInWithNativeCredential(idToken, accessToken);
            finishResolve();
          } catch (err) {
            finishReject(err);
          }
        }),
        Browser.addListener('browserFinished', () => {
          if (authCallbackReceived) return;
          // Wait briefly in case appUrlOpen arrives right after Custom Tab closes
          cancelTimer = setTimeout(() => {
            if (authCallbackReceived) return;
            finishReject(new Error('Google Sign-In was cancelled.'));
          }, 1200);
        }),
      ])
        .then(([urlHandle, browserHandle]) => {
          urlListenerHandle = urlHandle;
          browserListenerHandle = browserHandle;
          timeoutTimer = setTimeout(() => {
            finishReject(new Error('Google Sign-In timed out. Please try again.'));
          }, 180_000);
          return Browser.open({ url: authBridgeUrl, presentationStyle: 'popover' });
        })
        .catch((err) => {
          finishReject(err);
        });
    });
  };

  const signInWithGoogle = async () => {
    if (!auth) throw new Error('Firebase Auth is not initialized.');

    if (Capacitor.isNativePlatform()) {
      const hasAndroidOAuth = Boolean(
        (firebaseConfig as { androidOAuthConfigured?: boolean }).androidOAuthConfigured
      );
      const nativeDisabled =
        typeof window !== 'undefined' &&
        window.localStorage?.getItem('ss_native_cm_unavailable') === '1';

      if (hasAndroidOAuth && !nativeDisabled && firebaseConfig.oAuthClientId) {
        try {
          if (!nativeGoogleInitRef.current) {
            await SocialLogin.initialize({
              google: {
                webClientId: firebaseConfig.oAuthClientId,
                mode: 'online',
                skipAuthOnlyAuthorizationAfterSignIn: true,
              },
            });
            nativeGoogleInitRef.current = true;
          }

          const loginRes = await SocialLogin.login({
            provider: 'google',
            options: {},
          });
          const idToken =
            loginRes.result.responseType === 'online' ? loginRes.result.idToken : null;
          if (!idToken) {
            throw new Error('Google Sign-In did not return an ID token.');
          }
          await signInWithNativeCredential(idToken, null);
          return;
        } catch (err) {
          const code = (err as { code?: string })?.code || '';
          const msg = err instanceof Error ? err.message : String(err || '');
          const explicitCancel =
            code === 'USER_CANCELLED' ||
            (/cancelled by user|canceled by user/i.test(msg) && !/reauth failed|\[16\]/i.test(msg));
          if (explicitCancel) {
            throw new Error('Google Sign-In was cancelled.');
          }
          try {
            window.localStorage?.setItem('ss_native_cm_unavailable', '1');
          } catch {
            // ignore storage errors
          }
        }
      }

      // Use Chrome Custom Tabs + deep link return (uses already-signed-in Chrome Google accounts
      // with zero Credential Manager [16] loops).
      await signInWithChromeCustomTab();
      return;
    }

    const provider = new GoogleAuthProvider();
    const res = await signInWithPopup(auth, provider);
    const gEmail = res.user.email || '';
    try {
      validateGmailOnly(gEmail);
    } catch (err) {
      await auth.signOut();
      throw err;
    }
    setIsDemo(false);
  };

  const sendPasswordReset = async (email: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized.');
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (!auth?.currentUser) throw new Error('No user signed in.');
    await sendEmailVerification(auth.currentUser);
  };

  const logout = async () => {
    setIsDemo(false);
    if (Capacitor.isNativePlatform()) {
      await SocialLogin.logout({ provider: 'google' }).catch(() => {});
    }
    if (auth) {
      await signOut(auth);
    }
  };

  const enterDemoMode = useCallback(() => {
    if (user) return;
    setIsDemo(true);
  }, [user]);

  const exitDemoMode = useCallback(() => {
    setIsDemo(false);
  }, []);

  const clearFirestoreError = useCallback(() => {
    setFirestoreError(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      authReady,
      checkingSuspension,
      isSuspended,
      suspensionSource,
      isDemo,
      isAdmin,
      isOwner,
      account,
      profile,
      wallet,
      streak,
      notifications,
      firestoreError,
      clearFirestoreError,
      refreshUserData,
      signUpWithEmail,
      signInWithEmail,
      signInWithGoogle,
      sendPasswordReset,
      resendVerificationEmail,
      logout,
      enterDemoMode,
      exitDemoMode,
    }),
    [
      user,
      authReady,
      checkingSuspension,
      isSuspended,
      suspensionSource,
      isDemo,
      isAdmin,
      isOwner,
      account,
      profile,
      wallet,
      streak,
      notifications,
      firestoreError,
      clearFirestoreError,
      refreshUserData,
      enterDemoMode,
      exitDemoMode,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
