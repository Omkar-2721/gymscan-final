import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { MailCheck, RefreshCw, LogOut, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button, GlassCard, StatusPill } from '../components/ui/Primitives';

const RESEND_COOLDOWN_SEC = 60;

export default function VerifyEmailPage() {
  const { user, resendVerificationEmail, refreshCurrentUser, logout } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [cooldown, setCooldown] = useState(0);
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setStatusMessage('');
    const res = await resendVerificationEmail();
    setResending(false);
    if (res.ok) {
      setCooldown(RESEND_COOLDOWN_SEC);
      addToast('Verification email sent. Check your inbox and spam folder.', 'success');
    } else {
      setStatusMessage(res.error || 'Could not resend verification email.');
    }
  };

  const handleRefreshCheck = async () => {
    setChecking(true);
    setStatusMessage('');
    const res = await refreshCurrentUser();
    setChecking(false);
    if (res.emailVerified) {
      addToast('Email verified! Welcome to GymScan.', 'success');
      navigate('/scan', { replace: true });
    } else {
      setStatusMessage('Email is still unverified. Click the verification link in your inbox first, then try again.');
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16 sm:py-24">
      <GlassCard className="p-6 sm:p-8 space-y-6 text-center border border-limebolt-400/25">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 flex items-center justify-center border border-limebolt-400/30">
          <MailCheck className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <StatusPill status="CAUTION">EMAIL VERIFICATION REQUIRED</StatusPill>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white">
            Check your inbox
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
            We sent a verification link to{' '}
            <strong className="text-zinc-950 dark:text-white">{user?.email}</strong>. Open that link to verify your email before accessing the scanner, history, or billing.
          </p>
        </div>

        {statusMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-xs text-amber-700 dark:text-amber-200 flex items-center gap-2 text-left"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-500" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="space-y-3 pt-1">
          <Button className="w-full" onClick={handleRefreshCheck} disabled={checking}>
            {checking ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>{checking ? 'Checking verification status...' : "I've verified — Continue"}</span>
          </Button>

          <Button
            variant="secondary"
            className="w-full"
            onClick={handleResend}
            disabled={cooldown > 0 || resending}
          >
            <Send className="w-4 h-4" />
            <span>
              {cooldown > 0
                ? `Resend email in ${cooldown}s`
                : resending
                ? 'Sending...'
                : 'Resend verification email'}
            </span>
          </Button>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-white pt-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out &amp; use a different email</span>
          </button>
        </div>
      </GlassCard>
    </div>
  );
}
