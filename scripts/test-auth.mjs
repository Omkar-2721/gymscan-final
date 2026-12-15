import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateEmailStrict,
  validatePasswordStrength,
  normalizeEmail,
} from '../src/utils/emailValidation.js';
import { createRequireAuthMiddleware, createRateLimiter } from '../server/middleware/requireAuth.js';
import { createApp } from '../server/index.js';
import {
  callGeminiExtractionEndpoint,
  formatExtractErrorMessage,
} from '../src/scan/extractor.js';

function assertCase(name, fn) {
  fn();
  console.log(`  PASS  ${name}`);
}

async function runEmailAndPasswordTests() {
  console.log('\n--- 1. Email & Password Validation Tests ---');

  assertCase('Normalizes uppercase and whitespace cleanly', () => {
    assert.equal(normalizeEmail('  Athlete@Gmail.COM '), 'athlete@gmail.com');
  });

  assertCase('Rejects invalid formats (spaces, missing @, bad TLD)', () => {
    for (const bad of ['invalid', 'has space@gmail.com', 'a@b', 'user@domain.123', '']) {
      const res = validateEmailStrict(bad);
      assert.equal(res.valid, false, `Expected invalid for ${bad}`);
    }
  });

  assertCase('Catches typo domains and returns friendly suggestion', () => {
    const gmial = validateEmailStrict('rohit@gmial.com');
    assert.equal(gmial.valid, false);
    assert.equal(gmial.suggestion, 'rohit@gmail.com');

    const gco = validateEmailStrict('rohit@gmail.co');
    assert.equal(gco.valid, false);
    assert.equal(gco.suggestion, 'rohit@gmail.com');

    const yaho = validateEmailStrict('rohit@yaho.com');
    assert.equal(yaho.valid, false);
    assert.equal(yaho.suggestion, 'rohit@yahoo.com');
  });

  assertCase('Blocks disposable / temporary email domains', () => {
    for (const disp of ['fake@mailinator.com', 'test@yopmail.com', 'temp@10minutemail.com']) {
      const res = validateEmailStrict(disp);
      assert.equal(res.valid, false, `Expected disposable block for ${disp}`);
      assert.match(res.error, /Disposable/i);
    }
  });

  assertCase('Accepts clean real-format email', () => {
    const ok = validateEmailStrict('athlete.india@gmail.com');
    assert.equal(ok.valid, true);
    assert.equal(ok.email, 'athlete.india@gmail.com');
  });

  assertCase('Enforces password >=8 chars with letter and number', () => {
    assert.equal(validatePasswordStrength('short1').valid, false);
    assert.equal(validatePasswordStrength('onlyletters').valid, false);
    assert.equal(validatePasswordStrength('12345678').valid, false);
    const strong = validatePasswordStrength('GymPass99!');
    assert.equal(strong.valid, true);
    assert.ok(strong.score >= 3);
  });
}

async function runExpressAuthMiddlewareTests() {
  console.log('\n--- 2. Express requireAuth & Route Security Tests ---');

  const testUid = `uid_verified_test_${Date.now()}`;
  const verifier = async (token) => {
    if (token === 'token-verified') {
      return { uid: testUid, email: 'real@gmail.com', email_verified: true };
    }
    if (token === 'token-unverified') {
      return { uid: 'uid_unverified_02', email: 'fakebox@gmail.com', email_verified: false };
    }
    throw Object.assign(new Error('auth/invalid-id-token'), { code: 'auth/invalid-id-token' });
  };

  const app = createApp({ authMiddleware: createRequireAuthMiddleware(verifier) });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const protectedEndpoints = [
      { method: 'GET', path: '/api/user/me' },
      { method: 'POST', path: '/api/user/consume-scan', body: {} },
      { method: 'POST', path: '/api/payment/create-order', body: { planId: 'pro_monthly' } },
      { method: 'POST', path: '/api/scan/extract', body: { images: ['data:image/png;base64,AA=='] } },
      { method: 'POST', path: '/api/ml/classify', body: { ingredients: ['Whey'] } },
    ];

    for (const ep of protectedEndpoints) {
      const noTok = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(noTok.status, 401, `Expected 401 without token on ${ep.path}`);

      const badTok = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer bad-tampered-token',
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(badTok.status, 401, `Expected 401 for invalid token on ${ep.path}`);

      const unverifiedTok = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-unverified',
        },
        body: ep.body ? JSON.stringify(ep.body) : undefined,
      });
      assert.equal(unverifiedTok.status, 403, `Expected 403 for unverified email on ${ep.path}`);
    }
    console.log('  PASS  All 5 protected API groups return 401 without/invalid token and 403 for unverified emails');

    // Verified token succeeds cleanly on /api/user/me and ignores spoofed client uid/plan on /api/user/data
    const spoofRes = await fetch(`${baseUrl}/api/user/data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-verified',
      },
      body: JSON.stringify({
        uid: 'hijacked_uid',
        plan: { planId: 'premium_yearly', status: 'active' },
        scanHistory: [{ id: 'scan_1', name: 'Test Isolate', purityScore: 90 }],
      }),
    });
    assert.equal(spoofRes.status, 200);

    const meRes = await fetch(`${baseUrl}/api/user/me`, {
      headers: { Authorization: 'Bearer token-verified' },
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.uid, testUid);
    assert.equal(meJson.plan.planId, 'free', 'Client-spoofed plan must NEVER override server plan');
    assert.equal(meJson.scanHistory.length, 1);
    console.log('  PASS  Verified user UID attached server-side & client plan spoofing blocked cleanly');

    // Public health endpoint stays accessible cleanly
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    console.log('  PASS  GET /api/health accessible without blocking health checks');

    // UPI QR payment confirmation enforces server pricing (₹99/mo & ₹299/yr) and UTR validation
    const badUtrRes = await fetch(`${baseUrl}/api/payment/upi-confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-verified',
      },
      body: JSON.stringify({ planId: 'pro_monthly', utr: '123' }),
    });
    assert.equal(badUtrRes.status, 400);

    const upiMonthlyRes = await fetch(`${baseUrl}/api/payment/upi-confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-verified',
      },
      body: JSON.stringify({ planId: 'pro_monthly', utr: '434912345678', payerName: 'GPay' }),
    });
    assert.equal(upiMonthlyRes.status, 200);
    const upiMonthlyJson = await upiMonthlyRes.json();
    assert.equal(upiMonthlyJson.success, true);
    assert.equal(upiMonthlyJson.amount, 9900);

    const upiYearlyRes = await fetch(`${baseUrl}/api/payment/upi-confirm`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token-verified',
      },
      body: JSON.stringify({ planId: 'premium_yearly', utr: '434998765432', payerName: 'PhonePe' }),
    });
    assert.equal(upiYearlyRes.status, 200);
    const upiYearlyJson = await upiYearlyRes.json();
    assert.equal(upiYearlyJson.success, true);
    assert.equal(upiYearlyJson.amount, 29900);
    console.log('  PASS  UPI QR payment endpoint enforces ₹99/mo (9900) & ₹299/yr (29900) + UTR check');
  } finally {
    server.close();
    try {
      const storeFile = path.resolve('server/data/users.json');
      if (fs.existsSync(storeFile)) {
        const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          delete parsed[testUid];
          delete parsed.uid_verified_01;
          fs.writeFileSync(storeFile, JSON.stringify(parsed, null, 2));
        }
      }
    } catch (_) {}
  }
}

async function runPhase2ServerVisibilityTests() {
  console.log('\n--- 3. Phase 2 Scan Status, Distinct Error Codes & DEV_SKIP_AUTH Tests ---');

  const prevKey = process.env.GEMINI_API_KEY;
  const prevDevSkip = process.env.DEV_SKIP_AUTH;
  const prevNodeEnv = process.env.NODE_ENV;
  const verifier = async (token) => {
    if (token === 'token-verified') {
      return { uid: 'uid_verified_01', email: 'real@gmail.com', email_verified: true };
    }
    throw Object.assign(new Error('auth/invalid-id-token'), { code: 'auth/invalid-id-token' });
  };

  try {
    // 3a. /api/scan/status & /api/scan/extract no_key
    delete process.env.GEMINI_API_KEY;
    const app = createApp({ authMiddleware: createRequireAuthMiddleware(verifier) });
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const statusRes = await fetch(`${baseUrl}/api/scan/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = await statusRes.json();
      assert.equal(statusJson.geminiConfigured, false);
      assert.equal('firebaseAdminConfigured' in statusJson, true);
      assert.equal('model' in statusJson, true);
      console.log('  PASS  GET /api/scan/status returns geminiConfigured, firebaseAdminConfigured & model');

      const extractNoKey = await fetch(`${baseUrl}/api/scan/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token-verified',
        },
        body: JSON.stringify({ images: ['data:image/png;base64,AA=='] }),
      });
      assert.equal(extractNoKey.status, 503);
      const noKeyJson = await extractNoKey.json();
      assert.equal(noKeyJson.errorCode, 'no_key');
      assert.equal(noKeyJson.fallbackRequired, true);
      console.log('  PASS  POST /api/scan/extract returns 503 errorCode=no_key when GEMINI_API_KEY is missing');
    } finally {
      server.close();
    }

    // 3b. DEV_SKIP_AUTH=true allowed in dev, blocked in production, and default unconfigured returns auth_not_configured
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_SKIP_AUTH;
    const appNoAdmin = createApp();
    const srv2 = http.createServer(appNoAdmin);
    await new Promise((resolve) => srv2.listen(0, '127.0.0.1', resolve));
    const url2 = `http://127.0.0.1:${srv2.address().port}`;
    try {
      const hasAdmin =
        Boolean(process.env.FIREBASE_PROJECT_ID && !process.env.FIREBASE_PROJECT_ID.includes('your-project-id'));
      if (!hasAdmin) {
        const res503 = await fetch(`${url2}/api/scan/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer dummy' },
          body: JSON.stringify({ images: ['data:image/png;base64,AA=='] }),
        });
        assert.equal(res503.status, 503);
        const j503 = await res503.json();
        assert.equal(j503.errorCode, 'auth_not_configured');
        console.log('  PASS  Unconfigured Firebase Admin returns 503 errorCode=auth_not_configured');

        process.env.DEV_SKIP_AUTH = 'true';
        const resBypass = await fetch(`${url2}/api/scan/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,AA=='] }),
        });
        const jBypass = await resBypass.json();
        assert.equal(jBypass.errorCode, 'no_key');
        console.log('  PASS  DEV_SKIP_AUTH=true bypasses auth locally in development');

        process.env.NODE_ENV = 'production';
        const resProdBlock = await fetch(`${url2}/api/scan/extract`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,AA=='] }),
        });
        assert.equal(resProdBlock.status, 401);
        console.log('  PASS  DEV_SKIP_AUTH=true is strictly ignored when NODE_ENV=production');
      }
    } finally {
      srv2.close();
    }

    // 3c. Rate limiter emits errorCode=rate_limited (429)
    const rl = createRateLimiter({ windowMs: 10000, max: 1, prefix: `test_rl_${Date.now()}` });
    let hitStatus = 200;
    let hitBody = null;
    const mockRes = {
      status(c) {
        hitStatus = c;
        return this;
      },
      json(b) {
        hitBody = b;
        return this;
      },
    };
    rl({ user: { uid: 'u1' } }, mockRes, () => {});
    rl({ user: { uid: 'u1' } }, mockRes, () => {});
    assert.equal(hitStatus, 429);
    assert.equal(hitBody.errorCode, 'rate_limited');
    console.log('  PASS  Rate limiter returns 429 with errorCode=rate_limited');

    // 3d. Client auto-retry once on timeout + friendly error codes
    const origFetch = globalThis.fetch;
    try {
      let calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return {
          status: 504,
          headers: { get: () => 'application/json' },
          json: async () => ({ ok: false, errorCode: 'timeout', fallbackRequired: true }),
        };
      };
      const timeoutRes = await callGeminiExtractionEndpoint(['data:image/png;base64,AA==']);
      assert.equal(calls, 2, 'Should automatically retry once on timeout');
      assert.equal(timeoutRes.errorCode, 'timeout');
      assert.equal(timeoutRes.retriedOnce, true);

      calls = 0;
      globalThis.fetch = async () => {
        calls += 1;
        return {
          status: 429,
          headers: { get: () => 'application/json' },
          json: async () => ({ ok: false, errorCode: 'quota', fallbackRequired: true }),
        };
      };
      const quotaRes = await callGeminiExtractionEndpoint(['data:image/png;base64,AA==']);
      assert.equal(calls, 1, 'Should not retry permanent quota error');
      assert.equal(quotaRes.errorCode, 'quota');

      for (const code of ['no_key', 'auth_not_configured', 'timeout', 'rate_limited', 'bad_json', 'quota']) {
        const msg = formatExtractErrorMessage(code);
        assert.ok(msg && msg.length > 20, `Missing friendly message for ${code}`);
      }
      console.log('  PASS  Client retries once on timeout and maps all 6 Phase 2 error codes cleanly');
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevDevSkip === undefined) delete process.env.DEV_SKIP_AUTH;
    else process.env.DEV_SKIP_AUTH = prevDevSkip;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
}

async function main() {
  await runEmailAndPasswordTests();
  await runExpressAuthMiddlewareTests();
  await runPhase2ServerVisibilityTests();
  console.log('\nALL AUTHENTICATION & BACKEND SECURITY CHECKS PASSED!\n');
}

main().catch((err) => {
  console.error('test-auth failed:', err);
  process.exit(1);
});
