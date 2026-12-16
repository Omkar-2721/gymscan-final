import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import Razorpay from 'razorpay';
import { initFirebaseAdmin } from './firebaseAdmin.js';
import {
  requireAuth as defaultRequireAuth,
  createRateLimiter,
  isDevSkipAuthEnabled,
} from './middleware/requireAuth.js';
import { createScanRouter, getGeminiConfig, validateGeminiAtStartup } from './routes/scan.js';
import {
  getUserRecord,
  saveUserRecord,
  consumeUserScan,
  activateUserPaidPlan,
} from './userStore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables exclusively from /server/.env
dotenv.config({ path: path.join(__dirname, '.env') });

const PLAN_CATALOG = {
  pro_monthly: {
    id: 'pro_monthly',
    name: 'Pro Athlete (Monthly)',
    amount: 9900,
    currency: 'INR',
    billingCycle: 'monthly',
  },
  premium_yearly: {
    id: 'premium_yearly',
    name: 'Premium Elite (Yearly)',
    amount: 19900,
    currency: 'INR',
    billingCycle: 'yearly',
  },
};

function getRazorpayConfig() {
  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

  if (!keyId || !keySecret || keyId.includes('your_key_id_here') || keySecret.includes('your_test_key_secret_here')) {
    return {
      ok: false,
      status: 503,
      error: 'Razorpay test keys are not configured. Copy server/.env.example to server/.env and set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
    };
  }

  if (!keyId.startsWith('rzp_test_')) {
    return {
      ok: false,
      status: 400,
      error: 'Only Razorpay TEST MODE keys (starting with rzp_test_) are permitted in this environment.',
    };
  }

  return { ok: true, keyId, keySecret };
}

function resolveServerPlan({ planId, amount, currency }) {
  if (typeof planId === 'string' && planId.trim()) {
    const cleanId = planId.trim().toLowerCase();
    return PLAN_CATALOG[cleanId] || null;
  }
  if (amount !== undefined && currency) {
    const numericAmount = Number(amount);
    const upperCurrency = String(currency).trim().toUpperCase();
    return (
      Object.values(PLAN_CATALOG).find(
        (plan) => plan.amount === numericAmount && plan.currency === upperCurrency
      ) || null
    );
  }
  return null;
}

export function createApp({ authMiddleware = defaultRequireAuth, scanRouter = null } = {}) {
  const ML_SERVICE_URL = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');
  const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:3000';
  const adminStatus = initFirebaseAdmin();

  const app = express();
  const authRateLimiter = createRateLimiter({ windowMs: 60_000, max: 40, prefix: 'user_auth' });
  const paymentRateLimiter = createRateLimiter({ windowMs: 60_000, max: 20, prefix: 'payment' });
  const mlRateLimiter = createRateLimiter({ windowMs: 60_000, max: 35, prefix: 'ml_proxy' });

  const allowedOrigins = new Set([
    CLIENT_ORIGIN,
    'http://localhost:3000',
    'http://127.0.0.1:3000',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://localhost:5173',
    'http://127.0.0.1:5173',
  ]);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          return callback(null, true);
        }
        return callback(new Error(`Origin ${origin} not allowed by CORS`));
      },
      methods: ['GET', 'POST', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  // Mount Vision Extraction routes (requires verified Firebase user on POST /extract)
  app.use('/api/scan', scanRouter || createScanRouter(authMiddleware));
  app.use(express.json({ limit: '5mb' }));

  // Public system health endpoint
  app.get('/api/health', (_req, res) => {
    const config = getRazorpayConfig();
    const gemini = getGeminiConfig();
    res.json({
      status: 'ok',
      mode: 'test',
      razorpayConfigured: config.ok,
      firebaseAdminConfigured: adminStatus.configured,
      devSkipAuth: isDevSkipAuthEnabled(),
      geminiConfigured: gemini.configured,
      geminiModel: gemini.configured ? gemini.model : null,
    });
  });

  // Protected User Account & Plan State Endpoints (never trusts body uid or plan)
  app.get('/api/user/me', authMiddleware, authRateLimiter, async (req, res, next) => {
    try {
      const record = await getUserRecord(req.user.uid, req.user.email);
      res.json({
        uid: req.user.uid,
        email: req.user.email,
        emailVerified: true,
        plan: record.plan,
        dailyUsage: record.dailyUsage,
        paymentHistory: record.paymentHistory,
        scanHistory: record.scanHistory,
        savedItems: record.savedItems,
        healthProfile: record.healthProfile,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/user/consume-scan', authMiddleware, mlRateLimiter, async (req, res, next) => {
    try {
      const result = await consumeUserScan(req.user.uid, req.user.email);
      if (!result.allowed) {
        return res.status(403).json({
          allowed: false,
          error: 'Daily free scan quota reached. Upgrade to Pro or Premium for unlimited scans.',
          dailyUsage: result.doc.dailyUsage,
        });
      }
      return res.json({ allowed: true, dailyUsage: result.doc.dailyUsage });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/user/data', authMiddleware, authRateLimiter, async (req, res, next) => {
    try {
      const record = await getUserRecord(req.user.uid, req.user.email);
      // Only update user collections; ignore any spoofed plan/uid fields
      if (Array.isArray(req.body?.scanHistory)) {
        record.scanHistory = req.body.scanHistory.slice(0, 50);
      }
      if (Array.isArray(req.body?.savedItems)) {
        record.savedItems = req.body.savedItems.slice(0, 50);
      }
      if (req.body?.healthProfile && typeof req.body.healthProfile === 'object') {
        record.healthProfile = req.body.healthProfile;
      }
      const saved = await saveUserRecord(req.user.uid, record);
      return res.json({ ok: true, updatedAt: saved.updatedAt });
    } catch (err) {
      return next(err);
    }
  });

  // Protected Payment Endpoints (verified Firebase user + HMAC verification)
  app.post('/api/payment/create-order', authMiddleware, paymentRateLimiter, async (req, res, next) => {
    try {
      const config = getRazorpayConfig();
      if (!config.ok) {
        return res.status(config.status).json({ error: config.error });
      }

      const { planId, amount, currency } = req.body || {};
      const plan = resolveServerPlan({ planId, amount, currency });

      if (!plan) {
        return res.status(400).json({
          error: 'Invalid or unsupported plan. Choose pro_monthly or premium_yearly.',
        });
      }

      const razorpay = new Razorpay({
        key_id: config.keyId,
        key_secret: config.keySecret,
      });

      const receipt = `gymscan_${plan.id}_${Date.now()}`.slice(0, 40);
      const order = await razorpay.orders.create({
        amount: plan.amount,
        currency: plan.currency,
        receipt,
        notes: {
          planId: plan.id,
          planName: plan.name,
          billingCycle: plan.billingCycle,
          uid: req.user.uid,
          userEmail: req.user.email || 'verified-user',
          mode: 'test',
        },
      });

      return res.status(200).json({
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        keyId: config.keyId,
        planId: plan.id,
        planName: plan.name,
      });
    } catch (err) {
      return next(err);
    }
  });

  app.post('/api/payment/verify', authMiddleware, paymentRateLimiter, async (req, res, next) => {
    try {
      const config = getRazorpayConfig();
      if (!config.ok) {
        return res.status(config.status).json({ success: false, error: config.error });
      }

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId } = req.body || {};

      if (
        typeof razorpay_order_id !== 'string' ||
        !razorpay_order_id.trim() ||
        typeof razorpay_payment_id !== 'string' ||
        !razorpay_payment_id.trim() ||
        typeof razorpay_signature !== 'string' ||
        !razorpay_signature.trim()
      ) {
        return res.status(400).json({
          success: false,
          error: 'Missing required payment verification fields.',
        });
      }

      const payload = `${razorpay_order_id.trim()}|${razorpay_payment_id.trim()}`;
      const expectedSignature = crypto
        .createHmac('sha256', config.keySecret)
        .update(payload)
        .digest('hex');

      const expectedBuf = Buffer.from(expectedSignature, 'utf8');
      const receivedBuf = Buffer.from(razorpay_signature.trim(), 'utf8');

      const isValid =
        expectedBuf.length === receivedBuf.length &&
        crypto.timingSafeEqual(expectedBuf, receivedBuf);

      if (!isValid) {
        return res.status(400).json({
          success: false,
          error: 'Signature verification failed. Payment could not be verified.',
        });
      }

      const plan = PLAN_CATALOG[String(planId || '').trim().toLowerCase()] || null;
      if (plan) {
        await activateUserPaidPlan(req.user.uid, req.user.email, {
          plan,
          orderId: razorpay_order_id.trim(),
          paymentId: razorpay_payment_id.trim(),
          verifiedAt: new Date().toISOString(),
        });
      }

      return res.status(200).json({
        success: true,
        orderId: razorpay_order_id.trim(),
        paymentId: razorpay_payment_id.trim(),
        planId: plan ? plan.id : null,
        planName: plan ? plan.name : null,
        amount: plan ? plan.amount : null,
        currency: plan ? plan.currency : 'INR',
        verifiedAt: new Date().toISOString(),
      });
    } catch (err) {
      return next(err);
    }
  });

  // Protected UPI QR Confirmation Endpoint (server-authoritative ₹99 / ₹199 plan activation via UTR)
  app.post('/api/payment/upi-confirm', authMiddleware, paymentRateLimiter, async (req, res, next) => {
    try {
      const { planId, utr, payerName } = req.body || {};
      const plan = resolveServerPlan({ planId });
      if (!plan) {
        return res.status(400).json({
          success: false,
          error: 'Invalid or unsupported plan. Choose pro_monthly or premium_yearly.',
        });
      }

      const cleanUtr = String(utr || '').trim().replace(/\s+/g, '');
      if (!/^[a-zA-Z0-9_-]{8,35}$/.test(cleanUtr)) {
        return res.status(400).json({
          success: false,
          error: 'Enter a valid UPI Transaction / UTR Reference ID (8–35 characters).',
        });
      }

      const orderId = `upi_ord_${Date.now()}`;
      const paymentId = `upi_${cleanUtr}`;
      const verifiedAt = new Date().toISOString();

      await activateUserPaidPlan(req.user.uid, req.user.email, {
        plan,
        orderId,
        paymentId,
        method: 'upi_qr',
        payerName: String(payerName || '').trim().slice(0, 60) || undefined,
        verifiedAt,
      });

      return res.status(200).json({
        success: true,
        method: 'upi_qr',
        orderId,
        paymentId,
        utr: cleanUtr,
        planId: plan.id,
        planName: plan.name,
        amount: plan.amount,
        currency: plan.currency,
        verifiedAt,
      });
    } catch (err) {
      return next(err);
    }
  });

  // ML Proxy: GET /api/ml/health stays public for system status indicator; all ML inference endpoints require verified auth
  app.use(
    '/api/ml',
    (req, res, next) => {
      const subPath = req.path || '/';
      if (req.method === 'GET' && subPath === '/health') {
        return next();
      }
      return authMiddleware(req, res, () => mlRateLimiter(req, res, next));
    },
    async (req, res) => {
      try {
        const targetPath = req.originalUrl.replace(/^\/api\/ml/, '') || '/health';
        const targetUrl = `${ML_SERVICE_URL}${targetPath}`;
        const headers = { 'Content-Type': 'application/json' };
        const fetchOpts = { method: req.method, headers };
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          fetchOpts.body = JSON.stringify(req.body || {});
        }
        const upstream = await fetch(targetUrl, fetchOpts);
        const text = await upstream.text();
        res
          .status(upstream.status)
          .set('Content-Type', upstream.headers.get('content-type') || 'application/json')
          .send(text);
      } catch (err) {
        res.status(503).json({
          status: 'offline',
          models_loaded: false,
          error: `ML service unreachable at ${ML_SERVICE_URL}: ${err.message}`,
        });
      }
    }
  );

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err, _req, res, _next) => {
    console.error('[GymScan Server Error]:', err?.message || 'Unexpected error');
    const isTooLarge = err?.type === 'entity.too.large' || err?.status === 413 || err?.statusCode === 413;
    const statusCode = isTooLarge ? 413 : err.statusCode || err.status || 500;
    const message = isTooLarge
      ? 'Photos are too large, please retake or upload smaller photos'
      : err?.error?.description ||
        err?.message ||
        'Unexpected server error.';
    res.status(statusCode).json({
      success: false,
      error: message,
    });
  });

  return app;
}

async function logStartupDiagnostics() {
  const geminiLive = await validateGeminiAtStartup();
  const adminStatus = initFirebaseAdmin();
  const devSkip = isDevSkipAuthEnabled();
  const mlUrl = (process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/$/, '');

  let mlStatusText = `OFFLINE (unreachable at ${mlUrl})`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch(`${mlUrl}/health`, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      mlStatusText = `ONLINE (${mlUrl}, models_loaded=${Boolean(data?.models_loaded)})`;
    } else {
      mlStatusText = `DEGRADED (HTTP ${res.status} at ${mlUrl})`;
    }
  } catch (err) {
    mlStatusText = `OFFLINE (${err?.message || 'connection refused'} at ${mlUrl})`;
  }

  console.log('--- GymScan Server Startup Diagnostics ---');
  console.log(
    `[API] Gemini Vision       : ${
      geminiLive.liveReady
        ? `READY (${geminiLive.detail})`
        : `${String(geminiLive.status || 'unknown').toUpperCase()} (${geminiLive.detail})`
    }`
  );
  if (geminiLive.lastTestResult) {
    const t = geminiLive.lastTestResult;
    console.log(
      `[API] Gemini /gemini-test : ok=${t.ok} model=${t.model || 'none'} latencyMs=${t.latencyMs}ms reason=${t.reason}`
    );
  }
  console.log(
    `[API] Firebase Admin      : ${
      adminStatus.configured
        ? 'READY (token verification active)'
        : devSkip
        ? 'DEV_SKIP_AUTH=true (LOCAL DEV BYPASS — NEVER USE IN PRODUCTION)'
        : 'UNCONFIGURED (protected routes return 503 auth_not_configured)'
    }`
  );
  console.log(`[API] ML Service          : ${mlStatusText}`);
  console.log('------------------------------------------');
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const PORT = Number(process.env.PORT) || 5000;
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`GymScan Auth, Scan & Payment Server listening on http://localhost:${PORT}`);
    logStartupDiagnostics().catch(() => {});
  });
}
