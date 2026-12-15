import React, { useState, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  Loader2,
  QrCode,
  ShieldCheck,
  AlertTriangle,
  Upload,
  Smartphone,
  CreditCard,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PLANS, formatInrFromPaise } from '../data/plans';
import {
  confirmUpiQrPayment,
  loadRazorpayScript,
  createRazorpayOrder,
  openRazorpayCheckout,
} from '../utils/paymentService';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
} from '../components/ui/Primitives';

export default function UpiCheckoutPage() {
  const { planId } = useParams();
  const navigate = useNavigate();
  const { user, currentPlanId, activatePaidPlan } = useAuth();
  const { addToast } = useToast();

  const plan = PLANS[planId] && PLANS[planId].id !== 'free' ? PLANS[planId] : null;
  const [qrLoadError, setQrLoadError] = useState(false);
  const [customQrPreview, setCustomQrPreview] = useState('');
  const [utr, setUtr] = useState('');
  const [payerName, setPayerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [razorpayLoading, setRazorpayLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmedReceipt, setConfirmedReceipt] = useState(null);
  const qrInputRef = useRef(null);

  if (!plan) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <GlassCard className="p-8 space-y-4">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <h2 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
            Plan not found
          </h2>
          <p className="text-xs text-zinc-500">
            Select a valid Pro Monthly (₹99) or Premium Yearly (₹299) plan to continue.
          </p>
          <Button onClick={() => navigate('/pricing')}>
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Pricing</span>
          </Button>
        </GlassCard>
      </div>
    );
  }

  const isAlreadyActive = currentPlanId === plan.id && !confirmedReceipt;
  const qrSrc = customQrPreview || '/upi-qr.png';

  const handleQrPreviewFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCustomQrPreview(String(ev.target?.result || ''));
      setQrLoadError(false);
    };
    reader.readAsDataURL(file);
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

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Link
            to="/pricing"
            className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-limebolt-500 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Pricing Plans</span>
          </Link>
          <SectionHeader
            eyebrow="INSTANT UPI QR CHECKOUT"
            title={`Upgrade to ${plan.name}`}
            subtitle={`Scan the UPI QR code below to pay ${formatInrFromPaise(plan.amountPaise)} ${plan.periodLabel} and unlock unlimited scans.`}
          />
        </div>

        <StatusPill status="ACCENT">
          Total: {formatInrFromPaise(plan.amountPaise)} {plan.periodLabel}
        </StatusPill>
      </div>

      {confirmedReceipt ? (
        <GlassCard className="p-6 sm:p-8 border-2 border-emerald-500/45 bg-emerald-500/5 space-y-6">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <StatusPill status="SAFE">PAYMENT VERIFIED • PLAN ACTIVE</StatusPill>
              <h2 className="text-2xl font-display font-bold text-zinc-950 dark:text-white pt-1">
                Welcome to {plan.name}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                Your account ({user?.email}) now has unlimited AI supplement label scans and full clinical risk reports.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
            <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
              <span className="text-zinc-500 block text-[10px]">AMOUNT PAID</span>
              <span className="font-bold text-zinc-950 dark:text-white">
                {formatInrFromPaise(confirmedReceipt.amount || plan.amountPaise)}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
              <span className="text-zinc-500 block text-[10px]">PAYMENT REFERENCE</span>
              <span className="font-bold text-zinc-950 dark:text-white break-all">
                {confirmedReceipt.utr || confirmedReceipt.paymentId}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-zinc-900/5 dark:bg-white/5">
              <span className="text-zinc-500 block text-[10px]">ORDER ID</span>
              <span className="font-bold text-zinc-950 dark:text-white break-all">
                {confirmedReceipt.orderId}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button onClick={() => navigate('/scan')}>
              <Crown className="w-4 h-4" />
              <span>Start Scanning Now</span>
            </Button>
            <Button variant="secondary" onClick={() => navigate('/pricing')}>
              <span>View Plans</span>
            </Button>
          </div>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: UPI QR Code Space */}
          <GlassCard className="lg:col-span-6 p-6 sm:p-8 space-y-6 text-center">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-limebolt-600 dark:text-limebolt-400">
                <Smartphone className="w-4 h-4" />
                <span>SCAN &amp; PAY VIA UPI</span>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-limebolt-400/15 text-limebolt-600 dark:text-limebolt-400 font-mono text-xs font-bold">
                {formatInrFromPaise(plan.amountPaise)} INR
              </span>
            </div>

            {/* Dedicated QR Code Container (Auto-loads /public/upi-qr.png when present, or displays clean reserved QR frame) */}
            <div className="mx-auto w-64 h-64 sm:w-72 sm:h-72 rounded-3xl bg-white p-4 shadow-lg border-2 border-zinc-200 dark:border-white/20 flex items-center justify-center relative">
              {/* Decorative corner scanner brackets */}
              <span className="absolute top-3 left-3 w-4 h-4 border-t-2 border-l-2 border-limebolt-500 rounded-tl-md" />
              <span className="absolute top-3 right-3 w-4 h-4 border-t-2 border-r-2 border-limebolt-500 rounded-tr-md" />
              <span className="absolute bottom-3 left-3 w-4 h-4 border-b-2 border-l-2 border-limebolt-500 rounded-bl-md" />
              <span className="absolute bottom-3 right-3 w-4 h-4 border-b-2 border-r-2 border-limebolt-500 rounded-br-md" />

              {!qrLoadError ? (
                <img
                  src={qrSrc}
                  alt={`UPI QR Code for ${plan.name} (${formatInrFromPaise(plan.amountPaise)})`}
                  onError={() => setQrLoadError(true)}
                  className="w-full h-full object-contain rounded-xl"
                />
              ) : (
                <div className="w-full h-full rounded-2xl border-2 border-dashed border-zinc-300 bg-zinc-50 flex flex-col items-center justify-center p-4 text-center space-y-2.5">
                  <div className="w-14 h-14 rounded-2xl bg-zinc-900 text-limebolt-400 flex items-center justify-center shadow-sm">
                    <QrCode className="w-8 h-8" />
                  </div>
                  <p className="text-xs font-display font-bold text-zinc-900">
                    UPI QR Code Space
                  </p>
                  <p className="text-[11px] text-zinc-600 leading-snug">
                    Save your QR image as{' '}
                    <code className="px-1 py-0.5 rounded bg-zinc-200 text-zinc-900 font-mono text-[10px]">
                      public/upi-qr.png
                    </code>{' '}
                    to show it here automatically.
                  </p>
                </div>
              )}
            </div>

            {/* Supported Apps + Optional Live Preview Button */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-mono text-zinc-500">
                <span className="px-2.5 py-1 rounded-full gs-glass">GPay</span>
                <span className="px-2.5 py-1 rounded-full gs-glass">PhonePe</span>
                <span className="px-2.5 py-1 rounded-full gs-glass">Paytm</span>
                <span className="px-2.5 py-1 rounded-full gs-glass">BHIM UPI</span>
              </div>

              <div>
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
                  <span>{customQrPreview ? 'Change preview QR image' : 'Test-preview a QR image here'}</span>
                </button>
              </div>
            </div>
          </GlassCard>

          {/* Right Column: Plan Breakdown + UTR Activation Form */}
          <div className="lg:col-span-6 space-y-5">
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

            <GlassCard className="p-6 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                <h3 className="text-sm font-display font-bold text-zinc-950 dark:text-white">
                  Confirm Your UPI Payment
                </h3>
              </div>

              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                After scanning the QR code and paying{' '}
                <strong className="text-zinc-950 dark:text-white">
                  {formatInrFromPaise(plan.amountPaise)}
                </strong>
                , enter the 12-digit UPI Reference / UTR ID from your payment app to activate your plan.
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
                    <label htmlFor="upi-utr-input" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
                      UPI Transaction / UTR Reference ID *
                    </label>
                    <input
                      id="upi-utr-input"
                      type="text"
                      required
                      value={utr}
                      onChange={(e) => setUtr(e.target.value)}
                      placeholder="e.g. 434912345678"
                      className="w-full px-4 py-2.5 rounded-xl gs-glass font-mono text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                    />
                  </div>

                  <div>
                    <label htmlFor="upi-payer-input" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
                      Payer Name / UPI App (Optional)
                    </label>
                    <input
                      id="upi-payer-input"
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
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{submitting ? 'Verifying Payment...' : `Verify & Activate ${plan.name}`}</span>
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
      )}
    </div>
  );
}
