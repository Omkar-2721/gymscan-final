/**
 * Retrieves a fresh Firebase ID token for the currently signed-in user (never logs token).
 * Avoids importing firebase.js in headless Node test scripts where import.meta.env is undefined.
 */
export async function getFreshIdToken(forceRefresh = false) {
  if (typeof window === 'undefined') return null;
  try {
    const { auth } = await import('./firebase.js');
    const cur = auth?.currentUser;
    if (!cur) return null;
    return await cur.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

/**
 * Authenticated fetch helper attaching `Authorization: Bearer <idToken>` automatically.
 */
export async function authFetch(url, options = {}) {
  const token = await getFreshIdToken(false);
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(url, { ...options, headers });
}

/**
 * Maps Firebase Auth error codes to safe, friendly messages (never exposing account existence on sign-in).
 */
export function mapFirebaseAuthError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-credential':
    case 'auth/invalid-email':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in or using Google.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters with at least one letter and one number.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser — switching to redirect sign-in...';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using password login. Sign in with your password to link Google.';
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}
