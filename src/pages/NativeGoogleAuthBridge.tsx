import React, { useEffect, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type UserCredential,
} from 'firebase/auth';
import { auth } from '@/src/lib/firebase';
import { SkillSwapMark } from '@/src/components/ui/BrandMark';
import { useUiSettings } from '@/src/contexts/UiSettingsContext';

function validateGmailOnly(emailVal: string): string {
  const clean = emailVal.trim().toLowerCase();
  if (!clean.endsWith('@gmail.com')) {
    throw new Error('Only @gmail.com email addresses are allowed.');
  }
  const localPart = clean.slice(0, clean.indexOf('@'));
  if (localPart.includes('+') || localPart.includes('.')) {
    throw new Error('Gmail addresses with plus (+) or dots (.) are not allowed.');
  }
  return clean;
}

export function NativeGoogleAuthBridge() {
  const { isDark } = useUiSettings();
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [returnUrl, setReturnUrl] = useState<string | null>(null);

  const finalizeResult = async (res: UserCredential) => {
    if (!auth) return;
    const email = res.user.email || '';
    try {
      validateGmailOnly(email);
    } catch (validationErr) {
      await signOut(auth).catch(() => {});
      throw validationErr;
    }

    const oauthCred = GoogleAuthProvider.credentialFromResult(res);
    const idToken = oauthCred?.idToken || '';
    const accessToken = oauthCred?.accessToken || '';
    if (!idToken && !accessToken) {
      throw new Error('Google Sign-In did not return a valid credential token.');
    }

    const deepLink = `com.webapp.skillswap://google-auth?idToken=${encodeURIComponent(
      idToken
    )}&accessToken=${encodeURIComponent(accessToken)}`;
    setReturnUrl(deepLink);
    window.location.replace(deepLink);
  };

  useEffect(() => {
    if (!auth) return;
    getRedirectResult(auth)
      .then((res) => {
        if (res) {
          return finalizeResult(res);
        }
        return undefined;
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
      });
  }, []);

  const handleContinue = async () => {
    if (!auth) {
      setErrorMsg('Firebase Auth is not initialized.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const res = await signInWithPopup(auth, provider);
      await finalizeResult(res);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirErr) {
          setErrorMsg(
            redirErr instanceof Error ? redirErr.message : 'Google Sign-In redirect failed.'
          );
        }
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10 text-[#231B15]">
      <div className="lg-modal w-full max-w-md p-7 text-center sm:p-8">
        <div className="flex justify-center">
          <SkillSwapMark size={52} tone={isDark ? 'dark' : 'light'} />
        </div>
        <h1 className="mt-4 font-serif-display text-2xl font-semibold text-[var(--text-espresso)]">
          Sign in to SkillSwap
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[#5E5044]">
          Choose one of your Google accounts to continue in the SkillSwap Android app.
        </p>

        {errorMsg && (
          <div className="mt-4 rounded-2xl border border-[#C86D51]/40 bg-[#FDF3EF] px-4 py-3 text-left text-xs text-[#7B321C]">
            {errorMsg}
          </div>
        )}

        {returnUrl ? (
          <div className="mt-6 space-y-3">
            <a
              href={returnUrl}
              className="inline-flex w-full items-center justify-center rounded-full bg-[#231B15] px-4 py-3 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25]"
            >
              Open SkillSwap App
            </a>
            <p className="text-xs text-[#847566]">
              Signed in! Tap above if you were not returned to the app automatically.
            </p>
          </div>
        ) : (
          <div className="mt-6 space-y-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleContinue()}
              className="inline-flex w-full items-center justify-center rounded-full bg-[#231B15] px-4 py-3 text-sm font-medium text-[#FAF7F2] transition-colors hover:bg-[#3A2E25] disabled:opacity-60"
            >
              {busy ? 'Signing in...' : 'Continue with Google'}
            </button>
            <a
              href="com.webapp.skillswap://google-auth?error=Google%20Sign-In%20was%20cancelled."
              className="inline-flex w-full items-center justify-center rounded-full border border-[#E2D8C8] bg-[#FAF7F2] px-4 py-2.5 text-xs font-medium text-[#5E5044] transition-colors hover:bg-[#F3EDE2]"
            >
              Cancel and return to app
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
