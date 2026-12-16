import React from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import { PLANS, formatInrFromPaise } from '../data/plans';
import UpiPaymentPanel from '../components/UpiPaymentPanel';
import { Button, GlassCard, SectionHeader, StatusPill } from '../components/ui/Primitives';

export default function UpiCheckoutPage() {
  const { planId } = useParams();
  const navigate = useNavigate();

  const plan = PLANS[planId] && PLANS[planId].id !== 'free' ? PLANS[planId] : null;

  if (!plan) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <GlassCard className="p-8 space-y-4">
          <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
          <h2 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
            Plan not found
          </h2>
          <p className="text-xs text-zinc-500">
            Select a valid Pro Monthly (₹99) or Premium Yearly (₹199) plan to continue.
          </p>
          <Button onClick={() => navigate('/pricing')}>
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Pricing</span>
          </Button>
        </GlassCard>
      </div>
    );
  }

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

        <div className="flex flex-col sm:items-end gap-2">
          <div className="inline-flex p-1 rounded-2xl gs-glass text-xs font-medium">
            <button
              type="button"
              onClick={() => navigate('/checkout/pro_monthly')}
              className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition ${
                plan.id === 'pro_monthly'
                  ? 'bg-limebolt-400 text-zinc-950 font-semibold'
                  : 'text-zinc-500'
              }`}
            >
              Pro Monthly (₹99)
            </button>
            <button
              type="button"
              onClick={() => navigate('/checkout/premium_yearly')}
              className={`px-3.5 py-1.5 rounded-xl cursor-pointer transition ${
                plan.id === 'premium_yearly'
                  ? 'bg-limebolt-400 text-zinc-950 font-semibold'
                  : 'text-zinc-500'
              }`}
            >
              Premium Yearly (₹199)
            </button>
          </div>
          <StatusPill status="ACCENT">
            Total: {formatInrFromPaise(plan.amountPaise)} {plan.periodLabel}
          </StatusPill>
        </div>
      </div>

      <UpiPaymentPanel plan={plan} showPlanBreakdown />
    </div>
  );
}
