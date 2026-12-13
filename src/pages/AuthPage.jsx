import React, { useState, useMemo } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import {
  validateEmailStrict,
  validatePasswordStrength,
  normalizeEmail,
} from '../utils/emailValidation';
import { Button, GlassCard } from '../components/ui/Primitives';

export default function AuthPage() {
  const {
    signUpWithEmail,
    signInWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    isFirebaseConfigured,
    pendingGoogleCred,
  } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect') || '/scan';

  const [mode, setMode] = useState('signin'); // signin | signup | forgot
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [emailSuggestion, setEmailSuggestion] = useState(null);
  const [resetSent, setResetSent] = useState(false);

  const pwStrength = useMemo(() => validatePasswordStrength(password), [password]);

  const strengthBarColor = [
    'bg-red-500 w-1/5',
    'bg-orange-500 w-2/5',
    'bg-amber-400 w-3/5',
    'bg-limebolt-400 w-4/5',
    'bg-emerald-500 w-full',
  ][pwStrength.score] || 'bg-red-500 w-1/5';

  const handleGoogleSignIn = async () => {
    setError('');
    setEmailSuggestion(null);
    setGoogleLoading(true);
    const res = await signInWithGoogle();
    setGoogleLoading(false);

    if (res.ok) {
      if (!res.redirected) {
        addToast('Signed in with Google.', 'success');
        navigate(redirect, { replace: true });
      }
      return;
    }

    if (res.needsLink && res.email) {
      setMode('signin');
      setEmail(res.email);
    }
    setError(res.error || 'Google sign-in failed.');
  };

  const handleEmailSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setEmailSuggestion(null);

    const emailCheck = validateEmailStrict(email);
    if (!emailCheck.valid) {
      setError(emailCheck.error);
      setEmailSuggestion(emailCheck.suggestion || null);
      return;
    }

    if (mode === 'forgot') {
      setLoading(true);
      const res = await sendPasswordReset(emailCheck.email);
      setLoading(false);
      if (res.ok) {
        setResetSent(true);
        addToast('Password reset link sent to your email.', 'success');
      } else {
        setError(res.error || 'Could not send reset link.');
      }
      return;
    }

    if (mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters).');
        return;
      }
      if (!pwStrength.valid) {
        setError(pwStrength.error);
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setLoading(true);
      const res = await signUpWithEmail({
        name: fullName.trim(),
        email: emailCheck.email,
        password,
      });
      setLoading(false);

      if (!res.ok) {
        setError(res.error || 'Could not create account.');
        setEmailSuggestion(res.suggestion || null);
        return;
      }

      addToast('Account created! Please verify your email inbox.', 'success');
      navigate('/verify-email', { replace: true });
      return;
    }

    // Sign in
    if (!password) {
      setError('Enter your password.');
      return;
    }
    setLoading(true);
    const res = await signInWithEmail({ email: normalizeEmail(email), password });
    setLoading(false);

    if (!res.ok) {
      setError(res.error || 'Invalid email or password.');
      return;
    }

    if (!res.emailVerified) {
      navigate('/verify-email', { replace: true });
      return;
    }

    addToast('Signed in cleanly.', 'success');
    navigate(redirect, { replace: true });
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12 sm:py-16">
      <GlassCard className="p-6 sm:p-8 space-y-6 border border-zinc-900/10 dark:border-white/10">
        <div className="text-center space-y-1.5">
          <span className="text-[11px] font-mono uppercase tracking-widest text-limebolt-600 dark:text-limebolt-400 font-semibold">
            GYMSCAN AUTHENTICATION
          </span>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white">
            {mode === 'forgot'
              ? 'Reset your password'
              : mode === 'signup'
              ? 'Create your verified account'
              : 'Sign in to scan & track'}
          </h1>
        </div>

        {!isFirebaseConfigured && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-xs text-amber-700 dark:text-amber-200 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <span>
              Firebase keys are not set in <code className="font-mono">.env</code> yet. Copy <code className="font-mono">.env.example</code> to <code className="font-mono">.env</code> and add your <code className="font-mono">VITE_FIREBASE_*</code> keys (see README).
            </span>
          </div>
        )}

        {pendingGoogleCred && mode === 'signin' && (
          <div className="p-3 rounded-xl bg-limebolt-400/15 border border-limebolt-400/35 text-xs text-zinc-900 dark:text-zinc-100">
            Sign in with your existing password below to link your Google account cleanly.
          </div>
        )}

        {/* Sign-in / Sign-up Tabs */}
        {mode !== 'forgot' && (
          <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-900/5 dark:bg-white/5 text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError('');
                setEmailSuggestion(null);
              }}
              className={`py-2 rounded-lg cursor-pointer transition ${
                mode === 'signin' ? 'bg-limebolt-400 text-zinc-950' : 'text-zinc-500'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError('');
                setEmailSuggestion(null);
              }}
              className={`py-2 rounded-lg cursor-pointer transition ${
                mode === 'signup' ? 'bg-limebolt-400 text-zinc-950' : 'text-zinc-500'
              }`}
            >
              Sign Up
            </button>
          </div>
        )}

        {/* Google Account-Chooser Button on both Sign In and Sign Up */}
        {mode !== 'forgot' && (
          <>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={googleLoading || loading}
              onClick={handleGoogleSignIn}
            >
              {googleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.5 14.5 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5-.1-.9-.1-1.3H12z"
                  />
                </svg>
              )}
              <span>Continue with Google</span>
            </Button>

            <div className="flex items-center gap-3 text-[11px] font-mono text-zinc-500">
              <span className="h-px flex-1 bg-zinc-900/10 dark:bg-white/10" />
              <span>or</span>
              <span className="h-px flex-1 bg-zinc-900/10 dark:bg-white/10" />
            </div>
          </>
        )}

        {mode === 'forgot' && resetSent ? (
          <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs space-y-3 text-emerald-700 dark:text-emerald-200">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>Password reset email sent!</span>
            </div>
            <p>Check <strong>{normalizeEmail(email)}</strong> for reset instructions.</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setResetSent(false);
                setMode('signin');
              }}
            >
              Back to Sign In
            </Button>
          </div>
        ) : (
          <form onSubmit={handleEmailSubmit} className="space-y-4 text-xs" noValidate>
            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-name" className="block font-mono uppercase text-[10px] text-zinc-500 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Arjun Mehta"
                    className="w-full pl-9 pr-3 py-2.5 rounded-xl gs-glass outline-none"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block font-mono uppercase text-[10px] text-zinc-500 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError('');
                    setEmailSuggestion(null);
                  }}
                  placeholder="athlete@gmail.com"
                  className="w-full pl-9 pr-3 py-2.5 rounded-xl gs-glass outline-none"
                />
              </div>
              {emailSuggestion && (
                <button
                  type="button"
                  onClick={() => {
                    setEmail(emailSuggestion);
                    setEmailSuggestion(null);
                    setError('');
                  }}
                  className="mt-1.5 text-[11px] font-medium text-limebolt-600 dark:text-limebolt-400 underline cursor-pointer"
                >
                  Use {emailSuggestion}
                </button>
              )}
            </div>

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="auth-password" className="font-mono uppercase text-[10px] text-zinc-500">
                    Password
                  </label>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setError('');
                        setResetSent(false);
                      }}
                      className="text-[11px] text-limebolt-600 dark:text-limebolt-400 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                  <input
                    id="auth-password"
                    type={showPw ? 'text' : 'password'}
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError('');
                    }}
                    placeholder="Minimum 8 chars (letter + number)"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl gs-glass outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPw((v) => !v)}
                    aria-label={showPw ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-2.5 text-zinc-400 cursor-pointer"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {mode === 'signup' && password.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
                      <div className={`h-full transition-all ${strengthBarColor}`} />
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500">
                      <span>Strength: {pwStrength.label}</span>
                      <span>8+ chars • letter • number</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {mode === 'signup' && (
              <div>
                <label htmlFor="auth-confirm" className="block font-mono uppercase text-[10px] text-zinc-500 mb-1">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                  <input
                    id="auth-confirm"
                    type={showConfirmPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError('');
                    }}
                    placeholder="Re-enter password"
                    className="w-full pl-9 pr-10 py-2.5 rounded-xl gs-glass outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPw((v) => !v)}
                    aria-label={showConfirmPw ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-2.5 text-zinc-400 cursor-pointer"
                  >
                    {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div aria-live="polite" role="status">
              {error && (
                <p className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/35 text-red-600 dark:text-red-300 font-medium">
                  {error}
                </p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={loading || googleLoading}>
              {loading && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {mode === 'forgot'
                  ? 'Send Password Reset Link'
                  : mode === 'signup'
                  ? 'Create Account & Send Verification'
                  : 'Sign In'}
              </span>
              {!loading && <ArrowRight className="w-4 h-4" />}
            </Button>

            {mode === 'forgot' && (
              <button
                type="button"
                onClick={() => {
                  setMode('signin');
                  setError('');
                }}
                className="w-full text-center text-xs text-zinc-500 hover:underline pt-1 cursor-pointer"
              >
                Back to Sign In
              </button>
            )}
          </form>
        )}

        <p className="text-[11px] text-center text-zinc-500">
          By continuing you agree to our{' '}
          <Link to="/terms" className="underline">Terms</Link> and{' '}
          <Link to="/privacy" className="underline">Privacy Policy</Link>.
        </p>
      </GlassCard>
    </div>
  );
}
