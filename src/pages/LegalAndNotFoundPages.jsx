import React from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Shield, FileText } from 'lucide-react';
import { Button, GlassCard, SectionHeader } from '../components/ui/Primitives';

export function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <SectionHeader
        eyebrow="LEGAL"
        title="Terms of Service"
        subtitle="Academic & informational usage terms for GymScan."
      />
      <GlassCard className="p-6 sm:p-8 space-y-4 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
        <div className="flex items-center gap-2 text-limebolt-600 dark:text-limebolt-400 font-semibold">
          <FileText className="w-4 h-4" />
          <span>1. Informational Estimates Only</span>
        </div>
        <p>
          GymScan scores, ingredient classifications, and WADA screening alerts are strictly informational estimates generated from OCR text and rules. They do not constitute medical, nutritional, legal, or anti-doping clearance.
        </p>
        <p className="font-semibold text-zinc-950 dark:text-white">2. User Verification</p>
        <p>
          Always confirm printed ingredients on physical supplement tubs, check third-party laboratory batch certificates, and consult the official current WADA Prohibited List before competitive sport use.
        </p>
        <p className="font-semibold text-zinc-950 dark:text-white">3. Prototype Billing &amp; Credits</p>
        <p>
          Pro and Elite plan upgrades run via Razorpay Test Mode verified with HMAC-SHA256 signatures on Express without real financial charges during academic demonstration.
        </p>
      </GlassCard>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      <SectionHeader
        eyebrow="DATA PROTECTION"
        title="Privacy Policy"
        subtitle="How label images, profile preferences, and scan history are handled."
      />
      <GlassCard className="p-6 sm:p-8 space-y-4 text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
        <div className="flex items-center gap-2 text-limebolt-600 dark:text-limebolt-400 font-semibold">
          <Shield className="w-4 h-4" />
          <span>1. Local Storage &amp; Browser OCR</span>
        </div>
        <p>
          Personal health profile toggles, saved items, and scan history are stored locally in your browser (`localStorage`) keyed per signed-in account.
        </p>
        <p className="font-semibold text-zinc-950 dark:text-white">2. Vision &amp; Barcode API Processing</p>
        <p>
          When Gemini Vision extraction is configured in `server/.env`, uploaded label images are forwarded strictly server-side for OCR transcription and are not persisted in server databases. Barcode lookups query the public Open Food Facts API by EAN/UPC code.
        </p>
      </GlassCard>
    </div>
  );
}

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <div className="max-w-md mx-auto px-4 py-24 text-center">
      <GlassCard className="p-8 space-y-5">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <span className="font-mono text-xs text-limebolt-600 dark:text-limebolt-400">ERROR 404</span>
          <h1 className="text-2xl font-display font-bold text-zinc-950 dark:text-white">Page not found</h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            The route you requested does not exist on GymScan.
          </p>
        </div>
        <Button onClick={() => navigate('/')}>Back to Home</Button>
      </GlassCard>
    </div>
  );
}
