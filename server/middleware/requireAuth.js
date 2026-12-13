import { getFirebaseAdmin } from '../firebaseAdmin.js';

const ipRateBuckets = new Map();
let loggedDevSkipWarning = false;

/**
 * Dev-only bypass guard. Strictly disabled whenever NODE_ENV === 'production'.
 */
export function isDevSkipAuthEnabled() {
  const requested = String(process.env.DEV_SKIP_AUTH || '').trim().toLowerCase() === 'true';
  if (!requested) return false;
  if (String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production') {
    if (!loggedDevSkipWarning) {
      console.error(
        '[SECURITY] DEV_SKIP_AUTH=true is ignored when NODE_ENV=production. Firebase Auth enforcement stays active.'
      );
      loggedDevSkipWarning = true;
    }
    return false;
  }
  return true;
}

/**
 * Simple in-memory per-IP/UID sliding-window rate limiter.
 */
export function createRateLimiter({ windowMs = 60_000, max = 30, prefix = 'api' } = {}) {
  return (req, res, next) => {
    const key = `${prefix}:${req.user?.uid || req.ip || req.socket?.remoteAddress || 'local'}`;
    const now = Date.now();
    const hits = (ipRateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (hits.length >= max) {
      ipRateBuckets.set(key, hits);
      return res.status(429).json({
        ok: false,
        errorCode: 'rate_limited',
        code: 'rate_limited',
        fallbackRequired: true,
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }
    hits.push(now);
    ipRateBuckets.set(key, hits);
    next();
  };
}

/**
 * Factory creating Express requireAuth middleware (accepts optional custom verifier for unit tests).
 */
export function createRequireAuthMiddleware(customVerifier = null) {
  return async function requireAuth(req, res, next) {
    try {
      // Dev-only bypass for local testing without Firebase Admin credentials (never allowed in production)
      if (typeof customVerifier !== 'function' && isDevSkipAuthEnabled()) {
        if (!loggedDevSkipWarning) {
          console.warn(
            '[DEV ONLY] DEV_SKIP_AUTH=true is active — bypassing Firebase ID token verification. NEVER enable in production!'
          );
          loggedDevSkipWarning = true;
        }
        req.user = {
          uid: 'dev_local_user',
          email: 'dev@gymscan.local',
          emailVerified: true,
          name: 'Local Developer',
          picture: null,
          isDevBypass: true,
        };
        return next();
      }

      const authHeader = String(req.headers?.authorization || '');
      if (!authHeader.startsWith('Bearer ')) {
        return res.status(401).json({
          errorCode: 'auth_required',
          error: 'Missing or invalid Authorization Bearer token.',
        });
      }

      const idToken = authHeader.slice(7).trim();
      if (!idToken) {
        return res.status(401).json({
          errorCode: 'auth_required',
          error: 'Authentication token is empty.',
        });
      }

      let decoded;
      if (typeof customVerifier === 'function') {
        decoded = await customVerifier(idToken);
      } else {
        const { configured, adminAuth } = getFirebaseAdmin();
        if (!configured || !adminAuth) {
          return res.status(503).json({
            ok: false,
            errorCode: 'auth_not_configured',
            code: 'auth_not_configured',
            fallbackRequired: true,
            error:
              'Server authentication is not configured. Set Firebase Admin credentials in server/.env (or DEV_SKIP_AUTH=true for local dev).',
          });
        }
        decoded = await adminAuth.verifyIdToken(idToken, true);
      }

      if (!decoded || !decoded.uid) {
        return res.status(401).json({
          errorCode: 'auth_required',
          error: 'Invalid or expired authentication token.',
        });
      }

      if (decoded.email_verified !== true) {
        return res.status(403).json({
          errorCode: 'EMAIL_NOT_VERIFIED',
          code: 'EMAIL_NOT_VERIFIED',
          error: 'Please verify your email address before accessing GymScan services.',
        });
      }

      req.user = {
        uid: decoded.uid,
        email: decoded.email || null,
        emailVerified: true,
        name: decoded.name || null,
        picture: decoded.picture || null,
      };

      return next();
    } catch (err) {
      const code = err?.code || '';
      if (
        code.startsWith('auth/') ||
        /token|expired|revoked|jwt/i.test(String(err?.message || ''))
      ) {
        return res.status(401).json({
          errorCode: 'auth_required',
          error: 'Session expired or invalid token. Please sign in again.',
        });
      }
      return res.status(401).json({
        errorCode: 'auth_required',
        error: 'Unable to verify authentication token.',
      });
    }
  };
}

export const requireAuth = createRequireAuthMiddleware();
