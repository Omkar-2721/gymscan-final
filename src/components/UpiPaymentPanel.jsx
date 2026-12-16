import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { formatInrFromPaise } from '../data/plans';
import {
  confirmUpiQrPayment,
  createRazorpayOrder,
  loadRazorpayScript,
  openRazorpayCheckout,
} from '../utils/paymentService';
import { Button, GlassCard, StatusPill } from './ui/Primitives';
import { useImageDropzone } from '../utils/dragDrop';

const QR_STORAGE_KEY_PREFIX = 'gymscan_custom_qr_v1_';

export default function UpiPaymentPanel({
  plan,
  compact = false,
  showPlanBreakdown = false,
  onClose = null,
}) {
  const navigate = useNavigate();
  const { user, currentPlanId, activatePaidPlan } = useAuth();
  const { addToast } = useToast();

  const [qrLoadError, setQrLoadError] = useState(false);
  const [qrExtIdx, setQrExtIdx] = useState(0);
  const [qrVersion, setQrVersion] = useState(() => Date.now());
  const [customQrPreview, setCustomQrPreview] = useState('');
  const [utr, setUtr] = useState('');
  const [payerName, setPayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [razorpayLoading, setRazorpayLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedReceipt, setConfirmedReceipt] = useState(null);
  const qrInputRef = useRef(null);

  const loadQrPreviewFile = (file) => {
    if (!file || !plan?.id) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      setCustomQrPreview(dataUrl);
      setQrLoadError(false);
      try {
        localStorage.setItem(`${QR_STORAGE_KEY_PREFIX}${plan.id}`, dataUrl);
      } catch {
        // Ignore localStorage quota overflow on large screenshots
      }
    };
    reader.readAsDataURL(file);
  };

  const qrDropzone = useImageDropzone({
    onFiles: (files) => loadQrPreviewFile(files[0]),
  });

  useEffect(() => {
    setQrLoadError(false);
    setQrExtIdx(0);
    setQrVersion(Date.now());
    setErrorMsg('');
    setConfirmedReceipt(null);
    if (plan?.id) {
      try {
        const saved = localStorage.getItem(`${QR_STORAGE_KEY_PREFIX}${plan.id}`);
        setCustomQrPreview(saved || '');
      } catch {
        setCustomQrPreview('');
      }
    } else {
      setCustomQrPreview('');
    }
  }, [plan?.id]);

  if (!plan || plan.id === 'free') return null;

  const isAlreadyActive = currentPlanId === plan.id && !confirmedReceipt;
  const qrCandidates =
    plan.id === 'premium_yearly'
      ? ['/upi-qr-199.png', '/upi-qr-199.jpg', '/upi-qr-199.jpeg', '/upi-qr-199.webp']
      : ['/upi-qr.png', '/upi-qr.jpg', '/upi-qr.jpeg', '/upi-qr.webp'];
  const defaultQrSrc = `${qrCandidates[Math.min(qrExtIdx, qrCandidates.length - 1)]}?v=${qrVersion}`;
  const qrFilenameLabel =
    plan.qrFilename || (plan.id === 'premium_yearly' ? 'public/upi-qr-199.png' : 'public/upi-qr.png');
  const qrSrc = customQrPreview || defaultQrSrc;

  const handleQrError = () => {
    if (customQrPreview) {
      setCustomQrPreview('');
      return;
    }
    if (qrExtIdx + 1 < qrCandidates.length) {
      setQrExtIdx((idx) => idx + 1);
    } else {
      setQrLoadError(true);
    }
  };

  const handleResetCustomQr = () => {
    setCustomQrPreview('');
    setQrLoadError(false);
    setQrExtIdx(0);
    setQrVersion(Date.now());
    try {
      localStorage.removeItem(`${QR_STORAGE_KEY_PREFIX}${plan.id}`);
    } catch {}
  };

  const handleQrPreviewFile = (e) => {
    const file = e.target.files?.[0];
    loadQrPreviewFile(file);
    e.target.value = '';
  };

  const handleUpiConfirm = async (e) => {
    e.preventDefault();
    if (submitting) return;
    const cleanUtr = utr.trim().replace(/\s+/g, '');
    if (!/^[a-zA-Z0-9_-]{8,35}$/.test(cleanUtr)) {
      setErrorMsg('Please enter a valid 8–35 character UPI Transaction / UTR Reference ID.');
      return;
    }

    setSubmitting(true);
    setErrorMsg('');
    try {
      const verified = await confirmUpiQrPayment({
        planId: plan.id,
        utr: cleanUtr,
        payerName,
      });
      activatePaidPlan({
        planId: plan.id,
        paymentId: verified.paymentId,
        orderId: verified.orderId,
        amount: verified.amount || plan.amountPaise,
        currency: verified.currency || 'INR',
        verifiedAt: verified.verifiedAt,
      });
      setConfirmedReceipt(verified);
      addToast(`${plan.name} unlocked! Unlimited scans are now active.`, 'success');
    } catch (err) {
      setErrorMsg(err?.message || 'Unable to verify UPI transaction. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRazorpayFallback = async () => {
    if (!user || razorpayLoading) return;
    setRazorpayLoading(true);
    setErrorMsg('');
    try {
      const orderData = await createRazorpayOrder({ planId: plan.id, userEmail: user.email });
      const loaded = await loadRazorpayScript();
      if (!loaded) throw new Error('Razorpay Checkout SDK failed to load.');
      openRazorpayCheckout({
        orderData,
        plan,
        userEmail: user.email,
        onVerifying: () => setRazorpayLoading(true),
        onSuccess: (verified) => {
          activatePaidPlan({
            planId: plan.id,
            paymentId: verified.paymentId,
            orderId: verified.orderId,
            amount: verified.amount || orderData.amount,
            currency: verified.currency || orderData.currency,
            verifiedAt: verified.verifiedAt,
          });
          setConfirmedReceipt(verified);
          setRazorpayLoading(false);
          addToast(`Activated ${plan.name}!`, 'success');
        },
        onFailure: (reason) => {
          setRazorpayLoading(false);
          setErrorMsg(reason || 'Razorpay payment failed.');
        },
        onDismiss: () => setRazorpayLoading(false),
      });
    } catch (err) {
      setRazorpayLoading(false);
      setErrorMsg(err?.message || 'Razorpay test checkout unavailable. Use UPI QR above.');
    }
  };

  if (confirmedReceipt) {
    return (
      <GlassCard className="p-5 sm:p-7 border-2 border-emerald-500/45 bg-emerald-500/5 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <StatusPill status="SAFE">PAYMENT VERIFIED • PLAN ACTIVE</StatusPill>
            <h3 className="text-lg sm:text-xl font-display font-bold text-zinc-950 dark:text-white pt-1">
              Welcome to {plan.name}
            </h3>
            <p className="text-xs text-zinc-600 dark:text-zinc-300">
              Your account ({user?.email}) now has unlimited AI supplement label scans.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-mono">
          <div className="p-2.5 rounded-xl bg-zinc-900/5 dark:bg-white/5">
            <span className="text-zinc-500 block text-[10px]">AMOUNT PAID</span>
            <span className="font-bold text-zinc-950 dark:text-white">
              {formatInrFromPaise(confirmedReceipt.amount || plan.amountPaise)}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-zinc-900/5 dark:bg-white/5">
            <span className="text-zinc-500 block text-[10px]">PAYMENT REFERENCE</span>
            <span className="font-bold text-zinc-950 dark:text-white break-all">
              {confirmedReceipt.utr || confirmedReceipt.paymentId}
            </span>
          </div>
          <div className="p-2.5 rounded-xl bg-zinc-900/5 dark:bg-white/5">
            <span className="text-zinc-500 block text-[10px]">ORDER ID</span>
            <span className="font-bold text-zinc-950 dark:text-white break-all">
              {confirmedReceipt.orderId}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Button onClick={() => navigate('/scan')}>
            <Crown className="w-4 h-4" />
            <span>Start Scanning Now</span>
          </Button>
          {onClose && (
            <Button variant="secondary" onClick={onClose}>
              <span>Close</span>
            </Button>
          )}
        </div>
      </GlassCard>
    );
  }

  return (
    <div
      className={
        compact
          ? 'space-y-4'
          : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
      }
    >
      {/* QR Code Card */}
      <GlassCard
        className={`${compact ? 'p-5 space-y-4 border border-limebolt-400/50' : 'lg:col-span-6 p-6 sm:p-8 space-y-6'} text-center`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-limebolt-600 dark:text-limebolt-400">
            <Smartphone className="w-4 h-4" />
            <span>SCAN &amp; PAY VIA UPI</span>
          </span>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 font-mono text-xs font-bold">
              {formatInrFromPaise(plan.amountPaise)} INR
            </span>
            {onClose && (
              <button
                type="button"
                aria-label="Close payment section"
                onClick={onClose}
                className="p-1 rounded-lg text-zinc-500 hover:text-zinc-950 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div
          {...qrDropzone.dropProps}
          className={`mx-auto ${
            compact ? 'w-52 h-52 sm:w-56 sm:h-56 p-3' : 'w-64 h-64 sm:w-72 sm:h-72 p-4'
          } rounded-3xl bg-white shadow-lg border-2 transition flex items-center justify-center relative ${
            qrDropzone.isDragOver
              ? 'border-dashed border-limebolt-500 ring-2 ring-limebolt-400'
              : 'border-zinc-200 dark:border-white/20'
          }`}
        >
          <span className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-limebolt-500 rounded-tl-md" />
          <span className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-limebolt-500 rounded-tr-md" />
          <span className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-limebolt-500 rounded-bl-md" />
          <span className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-limebolt-500 rounded-br-md" />

          {!qrLoadError ? (
            <img
              key={qrSrc}
              src={qrSrc}
              alt={`UPI QR Code for ${plan.name} (${formatInrFromPaise(plan.amountPaise)})`}
              onError={handleQrError}
              className="w-full h-full object-contain rounded-xl"
            />
          ) : (
            <div className="w-full h-full rounded-2xl border-2 border-dashed border-zinc-300 bg-zinc-50 flex flex-col items-center justify-center p-4 text-center space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-zinc-900 text-limebolt-400 flex items-center justify-center shadow-sm">
                <QrCode className="w-7 h-7" />
              </div>
              <p className="text-xs font-display font-bold text-zinc-900">
                UPI QR Code Space ({formatInrFromPaise(plan.amountPaise)})
              </p>
              <p className="text-[11px] text-zinc-600 leading-snug">
                Save your QR image as{' '}
                <code className="px-1 py-0.5 rounded bg-zinc-200 text-zinc-900 font-mono text-[10px]">
                  {qrFilenameLabel}
                </code>{' '}
                to display it here.
              </p>
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-mono text-zinc-500">
            <span className="px-2.5 py-1 rounded-full gs-glass">GPay</span>
            <span className="px-2.5 py-1 rounded-full gs-glass">PhonePe</span>
            <span className="px-2.5 py-1 rounded-full gs-glass">Paytm</span>
            <span className="px-2.5 py-1 rounded-full gs-glass">BHIM UPI</span>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3">
            <input
              ref={qrInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleQrPreviewFile}
            />
            <button
              type="button"
              onClick={() => qrInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 text-[11px] font-mono text-zinc-500 hover:text-limebolt-500 transition cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>{customQrPreview ? 'Change saved QR' : 'Upload / drop custom QR'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQrLoadError(false);
                setQrExtIdx(0);
                setQrVersion(Date.now());
              }}
              className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-500 hover:text-limebolt-500 transition cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reload QR</span>
            </button>
            {customQrPreview && (
              <button
                type="button"
                onClick={handleResetCustomQr}
                className="text-[11px] font-mono text-zinc-400 hover:text-red-500 transition cursor-pointer"
              >
                Use server file QR
              </button>
            )}
            {compact && (
              <Link
                to={`/checkout/${encodeURIComponent(plan.id)}`}
                className="inline-flex items-center gap-1 text-[11px] font-mono text-limebolt-600 dark:text-limebolt-400 hover:underline"
              >
                <span>Full checkout page</span>
                <ExternalLink className="w-3 h-3" />
              </Link>
            )}
          </div>
        </div>
      </GlassCard>

      {/* Plan Breakdown + Payment Details / UTR Form */}
      <div className={`${compact ? 'space-y-4' : 'lg:col-span-6 space-y-5'}`}>
        {showPlanBreakdown && (
          <GlassCard className="p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                  {plan.badge}
                </span>
                <h2 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
                  {plan.name}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">{plan.description}</p>
              </div>
              <div className="text-right shrink-0">
                <span className="text-2xl font-display font-bold text-zinc-950 dark:text-white">
                  {formatInrFromPaise(plan.amountPaise)}
                </span>
                <span className="block text-[11px] font-mono text-zinc-500">{plan.periodLabel}</span>
              </div>
            </div>

            <ul className="space-y-2 text-xs text-zinc-700 dark:text-zinc-300 border-t border-zinc-200 dark:border-white/10 pt-3">
              {plan.features.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          </GlassCard>
        )}

        <GlassCard className={`${compact ? 'p-5' : 'p-6'} space-y-4`}>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <h3 className="text-sm font-display font-bold text-zinc-950 dark:text-white">
              Confirm {plan.name} Payment ({formatInrFromPaise(plan.amountPaise)})
            </h3>
          </div>

          <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
            Scan the{' '}
            <strong className="text-zinc-950 dark:text-white">
              {formatInrFromPaise(plan.amountPaise)}
            </strong>{' '}
            QR code above and enter the 12-digit UPI Reference / UTR ID to unlock unlimited scans immediately.
          </p>

          {errorMsg && (
            <div className="p-3 rounded-xl border border-red-500/40 bg-red-500/10 flex items-center gap-2 text-xs text-red-700 dark:text-red-200">
              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {isAlreadyActive ? (
            <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-200 flex items-center justify-between gap-3">
              <span>{plan.name} is already active on your account.</span>
              <Button size="sm" onClick={() => navigate('/scan')}>
                <span>Open Scanner</span>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleUpiConfirm} className="space-y-3">
              <div>
                <label
                  htmlFor={`upi-utr-input-${plan.id}`}
                  className="block font-mono text-[10px] uppercase text-zinc-500 mb-1"
                >
                  UPI Transaction / UTR Reference ID *
                </label>
                <input
                  id={`upi-utr-input-${plan.id}`}
                  type="text"
                  required
                  value={utr}
                  onChange={(e) => setUtr(e.target.value)}
                  placeholder="e.g. 434912345678"
                  className="w-full px-4 py-2.5 rounded-xl gs-glass font-mono text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                />
              </div>

              <div>
                <label
                  htmlFor={`upi-payer-input-${plan.id}`}
                  className="block font-mono text-[10px] uppercase text-zinc-500 mb-1"
                >
                  Payer Name / UPI App (Optional)
                </label>
                <input
                  id={`upi-payer-input-${plan.id}`}
                  type="text"
                  value={payerName}
                  onChange={(e) => setPayerName(e.target.value)}
                  placeholder="e.g. GPay / PhonePe"
                  className="w-full px-4 py-2.5 rounded-xl gs-glass text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                />
              </div>

              <Button
                type="submit"
                size="lg"
                disabled={submitting || !utr.trim()}
                className="w-full"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                <span>
                  {submitting
                    ? 'Verifying Payment...'
                    : `Verify & Activate ${plan.name} (${formatInrFromPaise(plan.amountPaise)})`}
                </span>
              </Button>
            </form>
          )}

          <div className="pt-2 border-t border-zinc-200 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-zinc-500">Prefer card or Razorpay test checkout?</span>
            <button
              type="button"
              disabled={razorpayLoading || isAlreadyActive}
              onClick={handleRazorpayFallback}
              className="inline-flex items-center gap-1.5 font-mono font-semibold text-limebolt-600 dark:text-limebolt-400 hover:underline cursor-pointer disabled:opacity-50"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>{razorpayLoading ? 'Opening Razorpay...' : 'Pay via Razorpay Test Mode'}</span>
            </button>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
