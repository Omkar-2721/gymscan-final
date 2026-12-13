import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Crown, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PLAN_LIST, formatInrFromPaise } from '../data/plans';
import { loadRazorpayScript, createRazorpayOrder, openRazorpayCheckout } from '../utils/paymentService';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
  SkeletonCard,
} from '../components/ui/Primitives';

const FAQS = [
  {
    q: 'Are payments real on this academic demo?',
    a: 'GymScan uses Razorpay Test Mode verified with HMAC-SHA256 on the Express server. No real money is charged when using test UPI/cards.',
  },
  {
    q: 'What happens if I stay on Free Lifter?',
    a: 'You keep 5 AI label scans every day, WADA banned-substance detection, Smart Swaps, and Compare mode.',
  },
  {
    q: 'Does upgrading unlock PDF clinical audit export?',
    a: 'Yes — Pro Athlete and Premium Elite unlock unlimited daily scans, full amino-spiking audits, and priority multi-angle checks.',
  },
];

export default function PricingPage() {
  const { user, currentPlanId, currentPlan, activatePaidPlan } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [billingMode, setBillingMode] = useState('monthly'); // monthly | yearly
  const [status, setStatus] = useState('idle'); // idle | loading | error | success
  const [errorMsg, setErrorMsg] = useState('');
  const [openFaq, setOpenFaq] = useState(0);

  const handleCheckout = async (plan) => {
    if (!plan || plan.id === 'free' || status === 'loading') return;
    if (!user) {
      addToast('Sign in first to link your plan subscription.', 'info');
      navigate('/auth?redirect=/pricing');
      return;
    }

    setStatus('loading');
    setErrorMsg('');
    try {
      const orderData = await createRazorpayOrder({ planId: plan.id, userEmail: user.email });
      const loaded = await loadRazorpayScript();
      if (!loaded) throw new Error('Razorpay Checkout SDK could not load. Check network access.');

      openRazorpayCheckout({
        orderData,
        plan,
        userEmail: user.email,
        onVerifying: () => setStatus('loading'),
        onSuccess: (verified) => {
          activatePaidPlan({
            planId: plan.id,
            paymentId: verified.paymentId,
            orderId: verified.orderId,
            amount: verified.amount || orderData.amount,
            currency: verified.currency || orderData.currency,
            verifiedAt: verified.verifiedAt,
          });
          setStatus('success');
          addToast(`Activated ${plan.name}!`, 'success');
        },
        onFailure: (reason) => {
          setStatus('error');
          setErrorMsg(reason || 'Payment verification failed.');
        },
        onDismiss: () => {
          setStatus('idle');
        },
      });
    } catch (err) {
      setStatus('error');
      setErrorMsg(err?.message || 'Unable to start Razorpay checkout. Ensure Express backend is running.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <SectionHeader
          eyebrow="PLANS & SCAN CREDITS"
          title="Simple plans for daily lifters and coaches"
          subtitle={`Current plan: ${currentPlan.name}. Test mode checkout verified by Express HMAC-SHA256.`}
        />

        <div className="inline-flex p-1 rounded-2xl gs-glass text-xs font-medium self-start">
          <button
            type="button"
            onClick={() => setBillingMode('monthly')}
            className={`px-4 py-2 rounded-xl cursor-pointer transition ${
              billingMode === 'monthly' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : 'text-zinc-500'
            }`}
          >
            Monthly View
          </button>
          <button
            type="button"
            onClick={() => setBillingMode('yearly')}
            className={`px-4 py-2 rounded-xl cursor-pointer transition ${
              billingMode === 'yearly' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : 'text-zinc-500'
            }`}
          >
            Yearly (Save 37%)
          </button>
        </div>
      </div>

      {status === 'loading' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <SkeletonCard rows={4} />
          <SkeletonCard rows={4} />
          <SkeletonCard rows={4} />
        </div>
      )}

      {status === 'error' && errorMsg && (
        <GlassCard className="p-4 border border-red-500/40 bg-red-500/10 flex items-center gap-3 text-xs text-red-700 dark:text-red-200">
          <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
          <span>{errorMsg}</span>
        </GlassCard>
      )}

      {status === 'success' && (
        <GlassCard className="p-4 border border-emerald-500/40 bg-emerald-500/10 flex items-center gap-3 text-xs text-emerald-700 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>Plan upgraded and active on your account!</span>
        </GlassCard>
      )}

      {status !== 'loading' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLAN_LIST.map((plan) => {
            const isCurrent = currentPlanId === plan.id;
            const highlighted =
              (billingMode === 'yearly' && plan.id === 'premium_yearly') ||
              (billingMode === 'monthly' && plan.id === 'pro_monthly');

            return (
              <GlassCard
                key={plan.id}
                className={`p-6 flex flex-col justify-between gap-6 ${
                  highlighted ? 'border-2 border-limebolt-400' : ''
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                      {plan.badge}
                    </span>
                    {isCurrent && <StatusPill status="SAFE">CURRENT</StatusPill>}
                    {highlighted && !isCurrent && <StatusPill status="ACCENT">RECOMMENDED</StatusPill>}
                  </div>

                  <div>
                    <h3 className="text-xl font-display font-bold text-zinc-950 dark:text-white">{plan.name}</h3>
                    <p className="text-xs text-zinc-500 mt-1">{plan.description}</p>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-display font-bold text-zinc-950 dark:text-white">
                        {plan.amountPaise === 0 ? '₹0' : formatInrFromPaise(plan.amountPaise)}
                      </span>
                      <span className="text-xs font-mono text-zinc-500">{plan.periodLabel}</span>
                    </div>
                    {billingMode === 'yearly' && plan.id === 'premium_yearly' && (
                      <p className="text-[11px] font-mono text-limebolt-600 dark:text-limebolt-400">
                        ~₹125/month billed annually
                      </p>
                    )}
                  </div>

                  <ul className="space-y-2.5 text-xs text-zinc-700 dark:text-zinc-300">
                    {plan.features.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {plan.id === 'free' ? (
                  <Button
                    variant={isCurrent ? 'secondary' : 'ghost'}
                    onClick={() => navigate('/scan')}
                  >
                    {isCurrent ? 'Active Starter Plan' : 'Start Free Scan'}
                  </Button>
                ) : (
                  <Button
                    variant={highlighted ? 'primary' : 'secondary'}
                    disabled={isCurrent || status === 'loading'}
                    onClick={() => handleCheckout(plan)}
                  >
                    {status === 'loading' ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Crown className="w-4 h-4" />
                    )}
                    <span>{isCurrent ? 'Current Plan Active' : `Upgrade to ${plan.name}`}</span>
                  </Button>
                )}
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* FAQ Accordion */}
      <div className="max-w-3xl space-y-3">
        <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white">Frequently Asked Questions</h3>
        {FAQS.map((faq, idx) => (
          <GlassCard key={idx} className="overflow-hidden">
            <button
              type="button"
              onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
              className="w-full p-4 flex items-center justify-between text-left text-sm font-semibold cursor-pointer"
            >
              <span>{faq.q}</span>
              <ChevronDown className={`w-4 h-4 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
            </button>
            {openFaq === idx && (
              <p className="px-4 pb-4 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">{faq.a}</p>
            )}
          </GlassCard>
        ))}
      </div>
    </div>
  );
}
