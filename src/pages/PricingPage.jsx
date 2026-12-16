import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, ChevronDown, Crown } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { PLAN_LIST, PLANS, formatInrFromPaise } from '../data/plans';
import UpiPaymentPanel from '../components/UpiPaymentPanel';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
} from '../components/ui/Primitives';

const FAQS = [
  {
    q: 'How do payments work on GymScan?',
    a: 'Clicking Buy opens the UPI QR checkout directly below your selected plan where you can scan and pay via GPay, PhonePe, Paytm, or BHIM UPI (₹99/month or ₹199/year), or use Razorpay Test Mode.',
  },
  {
    q: 'What happens if I stay on Free Lifter?',
    a: 'You keep 5 AI label scans every day, WADA banned-substance detection, Smart Swaps, and Compare mode.',
  },
  {
    q: 'Does upgrading unlock PDF clinical audit export?',
    a: 'Yes — Pro Athlete (₹99/mo) and Premium Elite (₹199/yr) unlock unlimited daily scans, full amino-spiking audits, and priority multi-angle checks.',
  },
];

export default function PricingPage() {
  const { user, currentPlanId, currentPlan } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [billingMode, setBillingMode] = useState('monthly'); // monthly | yearly
  const [activeCheckoutPlanId, setActiveCheckoutPlanId] = useState(null);
  const [openFaq, setOpenFaq] = useState(0);
  const paymentRefs = useRef({});

  useEffect(() => {
    const preselect = searchParams.get('checkout');
    if (preselect && PLANS[preselect] && preselect !== 'free') {
      setBillingMode(preselect === 'premium_yearly' ? 'yearly' : 'monthly');
      setActiveCheckoutPlanId(preselect);
    }
  }, [searchParams]);

  const scrollToPlanPayment = (planId) => {
    setTimeout(() => {
      paymentRefs.current[planId]?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const handleToggleMode = (mode) => {
    setBillingMode(mode);
    const mappedPlanId = mode === 'yearly' ? 'premium_yearly' : 'pro_monthly';
    if (activeCheckoutPlanId) {
      setActiveCheckoutPlanId(mappedPlanId);
      scrollToPlanPayment(mappedPlanId);
    }
  };

  const handleSelectPlanCheckout = (plan) => {
    if (!plan || plan.id === 'free') return;
    if (!user) {
      addToast('Sign in first to link your plan subscription.', 'info');
      navigate(`/auth?redirect=${encodeURIComponent(`/pricing?checkout=${plan.id}`)}`);
      return;
    }
    setBillingMode(plan.id === 'premium_yearly' ? 'yearly' : 'monthly');
    setActiveCheckoutPlanId((prev) => {
      const next = prev === plan.id ? null : plan.id;
      if (next) scrollToPlanPayment(next);
      return next;
    });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <SectionHeader
          eyebrow="PLANS & SCAN CREDITS"
          title="Simple plans for daily lifters and coaches"
          subtitle={`Current plan: ${currentPlan.name}. Instant UPI QR checkout — ₹99/month or ₹199/year.`}
        />

        <div className="inline-flex p-1 rounded-2xl gs-glass text-xs font-medium self-start">
          <button
            type="button"
            onClick={() => handleToggleMode('monthly')}
            className={`px-4 py-2 rounded-xl cursor-pointer transition ${
              billingMode === 'monthly' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : 'text-zinc-500'
            }`}
          >
            Monthly (₹99)
          </button>
          <button
            type="button"
            onClick={() => handleToggleMode('yearly')}
            className={`px-4 py-2 rounded-xl cursor-pointer transition ${
              billingMode === 'yearly' ? 'bg-limebolt-400 text-zinc-950 font-semibold' : 'text-zinc-500'
            }`}
          >
            Yearly (₹199 • Save 83%)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-start">
        {PLAN_LIST.map((plan) => {
          const isCurrent = currentPlanId === plan.id;
          const isPaymentOpen = activeCheckoutPlanId === plan.id;
          const highlighted =
            isPaymentOpen ||
            (billingMode === 'yearly' && plan.id === 'premium_yearly') ||
            (billingMode === 'monthly' && plan.id === 'pro_monthly');

          return (
            <div key={plan.id} className="space-y-4">
              <GlassCard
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
                    <h3 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
                      {plan.name}
                    </h3>
                    <p className="text-xs text-zinc-500 mt-1">{plan.description}</p>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl font-display font-bold text-zinc-950 dark:text-white">
                        {plan.amountPaise === 0 ? '₹0' : formatInrFromPaise(plan.amountPaise)}
                      </span>
                      <span className="text-xs font-mono text-zinc-500">{plan.periodLabel}</span>
                    </div>
                    {plan.id === 'premium_yearly' && (
                      <p className="text-[11px] font-mono text-limebolt-600 dark:text-limebolt-400">
                        ~₹17/month billed annually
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
                    disabled={isCurrent}
                    onClick={() => handleSelectPlanCheckout(plan)}
                  >
                    <Crown className="w-4 h-4" />
                    <span>
                      {isCurrent
                        ? 'Current Plan Active'
                        : isPaymentOpen
                        ? `Hide ${plan.priceDisplay} Payment Details`
                        : `Buy ${plan.name} — ${plan.priceDisplay}`}
                    </span>
                  </Button>
                )}
              </GlassCard>

              {/* Mobile & Desktop: payment details open IMMEDIATELY underneath the selected plan card */}
              {isPaymentOpen && (
                <div ref={(el) => { paymentRefs.current[plan.id] = el; }}>
                  <UpiPaymentPanel
                    plan={plan}
                    compact
                    onClose={() => setActiveCheckoutPlanId(null)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* FAQ Accordion */}
      <div className="max-w-3xl space-y-3">
        <h3 className="text-lg font-display font-bold text-zinc-950 dark:text-white">
          Frequently Asked Questions
        </h3>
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
