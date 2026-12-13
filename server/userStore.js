import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getFirebaseAdmin } from './firebaseAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'users.json');

export const DAILY_FREE_SCAN_LIMIT = 5;

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function defaultUserDoc(uid, email = null) {
  return {
    uid,
    email,
    plan: {
      planId: 'free',
      planName: 'Free Lifter',
      status: 'active',
      activatedAt: null,
      expiresAt: null,
      lastPaymentId: null,
      lastOrderId: null,
    },
    dailyUsage: { date: getTodayKey(), count: 0 },
    paymentHistory: [],
    scanHistory: [],
    savedItems: [],
    healthProfile: {
      drug_tested_athlete: false,
      vegan: false,
      under_18: false,
      kidney_conscious: false,
      diabetic: false,
      allergies: [],
    },
    updatedAt: new Date().toISOString(),
  };
}

function normalizeUserDoc(raw, uid, email = null) {
  const base = defaultUserDoc(uid, email);
  if (!raw || typeof raw !== 'object') return base;
  const today = getTodayKey();
  const planId = raw.plan?.planId || 'free';
  const expiresAt = raw.plan?.expiresAt || null;
  const isExpired = planId !== 'free' && expiresAt && new Date(expiresAt).getTime() < Date.now();
  const effPlanId = isExpired ? 'free' : planId;
  const usage =
    raw.dailyUsage?.date === today
      ? { date: today, count: Number(raw.dailyUsage.count) || 0 }
      : { date: today, count: 0 };

  return {
    uid,
    email: raw.email || email || null,
    plan: {
      planId: effPlanId,
      planName: isExpired ? 'Free Lifter' : raw.plan?.planName || 'Free Lifter',
      status: isExpired ? 'expired' : 'active',
      activatedAt: isExpired ? null : raw.plan?.activatedAt || null,
      expiresAt: isExpired ? null : expiresAt,
      lastPaymentId: raw.plan?.lastPaymentId || null,
      lastOrderId: raw.plan?.lastOrderId || null,
    },
    dailyUsage: usage,
    paymentHistory: Array.isArray(raw.paymentHistory) ? raw.paymentHistory : [],
    scanHistory: Array.isArray(raw.scanHistory) ? raw.scanHistory : [],
    savedItems: Array.isArray(raw.savedItems) ? raw.savedItems : [],
    healthProfile: { ...base.healthProfile, ...(raw.healthProfile || {}) },
    updatedAt: raw.updatedAt || base.updatedAt,
  };
}

function readLocalFileMap() {
  try {
    if (!fs.existsSync(STORE_FILE)) return {};
    return JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8')) || {};
  } catch {
    return {};
  }
}

function writeLocalFileMap(map) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_FILE, JSON.stringify(map, null, 2));
}

export async function getUserRecord(uid, email = null) {
  const { configured, adminDb } = getFirebaseAdmin();
  if (configured && adminDb) {
    try {
      const ref = adminDb.collection('users').doc(uid);
      const snap = await ref.get();
      if (snap.exists) {
        return normalizeUserDoc(snap.data(), uid, email);
      }
      const created = defaultUserDoc(uid, email);
      await ref.set(created, { merge: true });
      return created;
    } catch (_) {
      // Fallback safely to local per-uid JSON store if Firestore API isn't enabled in Firebase Console
    }
  }
  const map = readLocalFileMap();
  const normalized = normalizeUserDoc(map[uid], uid, email);
  if (!map[uid]) {
    map[uid] = normalized;
    writeLocalFileMap(map);
  }
  return normalized;
}

export async function saveUserRecord(uid, doc) {
  const updated = { ...doc, uid, updatedAt: new Date().toISOString() };
  const { configured, adminDb } = getFirebaseAdmin();
  if (configured && adminDb) {
    try {
      await adminDb.collection('users').doc(uid).set(updated, { merge: true });
      return updated;
    } catch (_) {}
  }
  const map = readLocalFileMap();
  map[uid] = updated;
  writeLocalFileMap(map);
  return updated;
}

export async function consumeUserScan(uid, email = null) {
  const doc = await getUserRecord(uid, email);
  const unlimited = doc.plan.planId === 'pro_monthly' || doc.plan.planId === 'premium_yearly';
  if (!unlimited && doc.dailyUsage.count >= DAILY_FREE_SCAN_LIMIT) {
    return { allowed: false, doc };
  }
  if (!unlimited) {
    doc.dailyUsage = {
      date: getTodayKey(),
      count: (doc.dailyUsage.count || 0) + 1,
    };
    await saveUserRecord(uid, doc);
  }
  return { allowed: true, doc };
}

export async function activateUserPaidPlan(uid, email, { plan, orderId, paymentId, verifiedAt }) {
  const doc = await getUserRecord(uid, email);
  const now = verifiedAt ? new Date(verifiedAt) : new Date();
  const days = plan.billingCycle === 'yearly' ? 365 : 30;
  const expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();

  doc.plan = {
    planId: plan.id,
    planName: plan.name,
    status: 'active',
    activatedAt: now.toISOString(),
    expiresAt,
    lastPaymentId: paymentId,
    lastOrderId: orderId,
  };
  doc.paymentHistory = [
    {
      id: `txn_${Date.now()}`,
      planId: plan.id,
      planName: plan.name,
      orderId,
      paymentId,
      amount: plan.amount,
      currency: plan.currency,
      status: 'verified',
      paidAt: now.toISOString(),
    },
    ...(doc.paymentHistory || []),
  ].slice(0, 50);

  return saveUserRecord(uid, doc);
}
