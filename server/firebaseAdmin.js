import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import admin from 'firebase-admin';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let adminApp = null;
let adminAuth = null;
let adminDb = null;

function resolveCredential() {
  const saJsonRaw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (saJsonRaw) {
    const parsed = JSON.parse(saJsonRaw);
    return admin.credential.cert(parsed);
  }

  const gacPath = (process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (gacPath) {
    const absPath = path.isAbsolute(gacPath) ? gacPath : path.resolve(__dirname, gacPath);
    if (fs.existsSync(absPath)) {
      const parsed = JSON.parse(fs.readFileSync(absPath, 'utf-8'));
      return admin.credential.cert(parsed);
    }
  }

  const projectId = (process.env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKeyRaw = (process.env.FIREBASE_PRIVATE_KEY || '').trim();

  if (
    projectId &&
    clientEmail &&
    privateKeyRaw &&
    !projectId.includes('your-project-id') &&
    !clientEmail.includes('xxxxx@') &&
    !privateKeyRaw.includes('YOUR_PRIVATE_KEY_LINES')
  ) {
    return admin.credential.cert({
      projectId,
      clientEmail,
      privateKey: privateKeyRaw.replace(/\\n/g, '\n'),
    });
  }

  return null;
}

export function initFirebaseAdmin() {
  if (adminApp) {
    return { adminApp, adminAuth, adminDb, configured: Boolean(adminAuth) };
  }

  try {
    const credential = resolveCredential();
    if (!credential) {
      return { adminApp: null, adminAuth: null, adminDb: null, configured: false };
    }
    adminApp =
      admin.apps.length > 0
        ? admin.app()
        : admin.initializeApp({ credential });
    adminAuth = admin.auth(adminApp);
    adminDb = admin.firestore(adminApp);
    return { adminApp, adminAuth, adminDb, configured: true };
  } catch (err) {
    console.warn('[Firebase Admin] Initialization skipped:', err.message);
    return { adminApp: null, adminAuth: null, adminDb: null, configured: false };
  }
}

export function getFirebaseAdmin() {
  return initFirebaseAdmin();
}
