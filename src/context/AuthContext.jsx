import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  sendEmailVerification,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  linkWithCredential,
  GoogleAuthProvider,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import confetti from 'canvas-confetti';
import { auth, db, googleProvider, isFirebaseConfigured } from '../lib/firebase';
import { authFetch, mapFirebaseAuthError } from '../lib/apiClient';
import { validateEmailStrict, validatePasswordStrength, normalizeEmail } from '../utils/emailValidation';
import { PLANS, DAILY_FREE_SCAN_LIMIT } from '../data/plans';

const AuthContext = createContext(null);

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function defaultBilling() {
  return {
    currentPlan: {
      planId: 'free',
      planName: PLANS.free.name,
      status: 'active',
      activatedAt: null,
      expiresAt: null,
      lastPaymentId: null,
      lastOrderId: null,
    },
    dailyUsage: { date: getTodayKey(), count: 0 },
    paymentHistory: [],
  };
}

function normalizeServerPlan(planObj, dailyUsage, paymentHistory) {
  const today = getTodayKey();
  const rawPlanId = planObj?.planId || 'free';
  const expiresAt = planObj?.expiresAt || null;
  const expired = rawPlanId !== 'free' && expiresAt && new Date(expiresAt).getTime() < Date.now();
  const effId = expired || !PLANS[rawPlanId] ? 'free' : rawPlanId;
  const planMeta = PLANS[effId];

  return {
    currentPlan: {
      planId: planMeta.id,
      planName: planMeta.name,
      status: expired ? 'expired' : 'active',
      activatedAt: expired ? null : planObj?.activatedAt || null,
      expiresAt: expired ? null : expiresAt,
      lastPaymentId: planObj?.lastPaymentId || null,
      lastOrderId: planObj?.lastOrderId || null,
    },
    dailyUsage:
      dailyUsage?.date === today
        ? { date: today, count: Number(dailyUsage.count) || 0 }
        : { date: today, count: 0 },
    paymentHistory: Array.isArray(paymentHistory) ? paymentHistory : [],
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [billing, setBilling] = useState(defaultBilling);
  const [pendingGoogleCred, setPendingGoogleCred] = useState(null);

  // Clean up any legacy fake localStorage auth key if present
  useEffect(() => {
    try {
      localStorage.removeItem('gymscan_user');
    } catch {}
  }, []);

  const syncServerAccount = useCallback(async (fbUser) => {
    if (!fbUser || !fbUser.emailVerified) {
      setBilling(defaultBilling());
      return;
    }

    try {
      const res = await authFetch('/api/user/me');
      if (res.ok) {
        const data = await res.json();
        setBilling(normalizeServerPlan(data.plan, data.dailyUsage, data.paymentHistory));
        return;
      }
    } catch {}

    // Fallback to Firestore user document directly if Express proxy is unavailable (e.g. static deploy)
    if (db) {
      try {
        const ref = doc(db, 'users', fbUser.uid);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const d = snap.data();
          setBilling(normalizeServerPlan(d.plan, d.dailyUsage, d.paymentHistory));
          return;
        }
        await setDoc(ref, { uid: fbUser.uid, email: fbUser.email, ...defaultBilling() }, { merge: true });
      } catch {}
    }

    setBilling(defaultBilling());
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setUser(null);
      setAuthLoading(false);
      return;
    }

    // Complete redirect Google flow if returning from signInWithRedirect
    getRedirectResult(auth)
      .then((res) => {
        if (res?.user && pendingGoogleCred) {
          return linkWithCredential(res.user, pendingGoogleCred).catch(() => {});
        }
      })
      .catch(() => {});

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        const formatted = {
          uid: fbUser.uid,
          email: fbUser.email,
          name: fbUser.displayName || fbUser.email?.split('@')[0] || 'Athlete',
          displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Athlete',
          photoURL: fbUser.photoURL || null,
          emailVerified: Boolean(fbUser.emailVerified),
        };
        setUser(formatted);
        await syncServerAccount(formatted);
      } else {
        setUser(null);
        setBilling(defaultBilling());
      }
      setAuthLoading(false);
    });

    return () => unsub();
  }, [syncServerAccount]);

  const signUpWithEmail = async ({ name, email, password }) => {
    if (!isFirebaseConfigured || !auth) {
      return { ok: false, error: 'Firebase is not configured yet. Set VITE_FIREBASE_* variables in .env.' };
    }
    const emailCheck = validateEmailStrict(email);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error, suggestion: emailCheck.suggestion };
    }
    const pwCheck = validatePasswordStrength(password);
    if (!pwCheck.valid) {
      return { ok: false, error: pwCheck.error };
    }

    try {
      const cred = await createUserWithEmailAndPassword(auth, emailCheck.email, password);
      if (name && name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim() });
      }
      await sendEmailVerification(cred.user);
      setUser({
        uid: cred.user.uid,
        email: cred.user.email,
        name: name?.trim() || cred.user.email.split('@')[0],
        displayName: name?.trim() || cred.user.email.split('@')[0],
        photoURL: null,
        emailVerified: Boolean(cred.user.emailVerified),
      });
      return { ok: true, requiresVerification: !cred.user.emailVerified };
    } catch (err) {
      return { ok: false, error: mapFirebaseAuthError(err), code: err?.code };
    }
  };

  const signInWithEmail = async ({ email, password }) => {
    if (!isFirebaseConfigured || !auth) {
      return { ok: false, error: 'Firebase is not configured yet. Set VITE_FIREBASE_* variables in .env.' };
    }
    const clean = normalizeEmail(email);
    const emailCheck = validateEmailStrict(clean);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error, suggestion: emailCheck.suggestion };
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, clean, password);
      if (pendingGoogleCred) {
        try {
          await linkWithCredential(cred.user, pendingGoogleCred);
          setPendingGoogleCred(null);
        } catch {}
      }
      const verified = Boolean(cred.user.emailVerified);
      setUser({
        uid: cred.user.uid,
        email: cred.user.email,
        name: cred.user.displayName || cred.user.email.split('@')[0],
        displayName: cred.user.displayName || cred.user.email.split('@')[0],
        photoURL: cred.user.photoURL || null,
        emailVerified: verified,
      });
      return { ok: true, emailVerified: verified };
    } catch (err) {
      return { ok: false, error: mapFirebaseAuthError(err), code: err?.code };
    }
  };

  const signInWithGoogle = async () => {
    if (!isFirebaseConfigured || !auth || !googleProvider) {
      return { ok: false, error: 'Firebase is not configured yet. Set VITE_FIREBASE_* variables in .env.' };
    }
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    try {
      const result = await signInWithPopup(auth, googleProvider);
      return { ok: true, user: result.user };
    } catch (err) {
      if (err?.code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return { ok: true, redirected: true };
        } catch (redirErr) {
          return { ok: false, error: mapFirebaseAuthError(redirErr) };
        }
      }
      if (err?.code === 'auth/account-exists-with-different-credential') {
        const pendingCred = GoogleAuthProvider.credentialFromError(err);
        if (pendingCred) setPendingGoogleCred(pendingCred);
        return {
          ok: false,
          needsLink: true,
          email: err?.customData?.email || '',
          error: mapFirebaseAuthError(err),
        };
      }
      return { ok: false, error: mapFirebaseAuthError(err) };
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth?.currentUser) return { ok: false, error: 'No signed-in session found.' };
    try {
      await sendEmailVerification(auth.currentUser);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mapFirebaseAuthError(err) };
    }
  };

  const refreshCurrentUser = async () => {
    if (!auth?.currentUser) return { ok: false, emailVerified: false };
    try {
      await auth.currentUser.reload();
      await auth.currentUser.getIdToken(true);
      const cur = auth.currentUser;
      const formatted = {
        uid: cur.uid,
        email: cur.email,
        name: cur.displayName || cur.email?.split('@')[0],
        displayName: cur.displayName || cur.email?.split('@')[0],
        photoURL: cur.photoURL || null,
        emailVerified: Boolean(cur.emailVerified),
      };
      setUser(formatted);
      if (formatted.emailVerified) {
        await syncServerAccount(formatted);
      }
      return { ok: true, emailVerified: formatted.emailVerified };
    } catch (err) {
      return { ok: false, emailVerified: false, error: mapFirebaseAuthError(err) };
    }
  };

  const sendPasswordReset = async (email) => {
    if (!isFirebaseConfigured || !auth) {
      return { ok: false, error: 'Firebase is not configured yet.' };
    }
    const emailCheck = validateEmailStrict(email);
    if (!emailCheck.valid) {
      return { ok: false, error: emailCheck.error, suggestion: emailCheck.suggestion };
    }
    try {
      await sendPasswordResetEmail(auth, emailCheck.email);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: mapFirebaseAuthError(err) };
    }
  };

  const logout = async () => {
    if (auth) {
      try {
        await signOut(auth);
      } catch {}
    }
    setUser(null);
    setBilling(defaultBilling());
  };

  const activatePaidPlan = ({ planId, paymentId, orderId, amount, currency = 'INR', verifiedAt }) => {
    const plan = PLANS[planId];
    if (!plan || plan.id === 'free') return;
    const now = verifiedAt ? new Date(verifiedAt) : new Date();
    const expiresAt = new Date(now.getTime() + (plan.durationDays || 30) * 86400_000).toISOString();

    setBilling((prev) => ({
      ...prev,
      currentPlan: {
        planId: plan.id,
        planName: plan.name,
        status: 'active',
        activatedAt: now.toISOString(),
        expiresAt,
        lastPaymentId: paymentId,
        lastOrderId: orderId,
      },
      paymentHistory: [
        {
          id: `txn_${Date.now()}`,
          paymentId,
          orderId,
          planId: plan.id,
          planName: plan.name,
          amount: Number(amount) || plan.amountPaise,
          currency,
          status: 'verified',
          paidAt: now.toISOString(),
        },
        ...(prev.paymentHistory || []),
      ],
    }));

    try {
      confetti({
        particleCount: 120,
        spread: 85,
        origin: { y: 0.6 },
        colors: ['#a3e635', '#10b981', '#f59e0b', '#ffffff'],
      });
    } catch {}
  };

  const currentPlanId = billing.currentPlan.planId;
  const currentPlan = PLANS[currentPlanId] || PLANS.free;
  const isPaidPlan = currentPlan.id !== 'free';
  const hasUnlimitedScans = Boolean(currentPlan.unlimitedScans);
  const today = getTodayKey();
  const dailyUsedCount = billing.dailyUsage.date === today ? billing.dailyUsage.count : 0;
  const dailyScansRemaining = hasUnlimitedScans
    ? Infinity
    : Math.max(0, DAILY_FREE_SCAN_LIMIT - dailyUsedCount);

  const consumeScan = () => {
    if (!user || !user.emailVerified) return false;
    if (!hasUnlimitedScans && dailyScansRemaining <= 0) return false;

    if (!hasUnlimitedScans) {
      setBilling((prev) => ({
        ...prev,
        dailyUsage: {
          date: today,
          count: (prev.dailyUsage.date === today ? prev.dailyUsage.count : 0) + 1,
        },
      }));
      authFetch('/api/user/consume-scan', { method: 'POST' }).catch(() => {});
    }
    return true;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        isLoggedIn: Boolean(user),
        isEmailVerified: Boolean(user?.emailVerified),
        isFirebaseConfigured,
        currentPlanId,
        currentPlan,
        subscription: billing.currentPlan,
        paymentHistory: billing.paymentHistory,
        isPaidPlan,
        hasUnlimitedScans,
        hasDetailedRiskReport: Boolean(currentPlan.detailedRiskReport),
        dailyScansRemaining,
        dailyUsedCount,
        validateEmail: (e) => validateEmailStrict(e).valid,
        signUpWithEmail,
        signInWithEmail,
        signInWithGoogle,
        resendVerificationEmail,
        refreshCurrentUser,
        sendPasswordReset,
        logout,
        activatePaidPlan,
        consumeScan,
        pendingGoogleCred: Boolean(pendingGoogleCred),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
