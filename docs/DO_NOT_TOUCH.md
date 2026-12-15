# Protected Files & Coding Rules (DO NOT TOUCH)

This document lists files and code patterns in GymScan that must **never** be automatically overwritten, reset, deleted, committed to Git, or modified unless the project owner explicitly requests a specific change.

---

## 1. Protected Files

| File / Pattern | Why It Is Protected |
| :--- | :--- |
| `.env`, `.env.local`, `.env.*` | Holds local Firebase Web SDK identifiers and environment configuration. Overwriting or deleting it breaks Firebase Auth initialization; committing it leaks workspace configuration. |
| `server/.env`, `server/.env.local`, `server/.env.*` | Holds private backend secrets (`GEMINI_API_KEY`, `RAZORPAY_KEY_SECRET`, Firebase Admin private key, `DEV_SKIP_AUTH`). Never edit, print, log, or commit. |
| `serviceAccountKey.json`, `*firebase-adminsdk*.json` | Contains Google Cloud / Firebase Admin private credentials with project write privileges. Kept local only and gitignored. |
| `src/lib/firebase.js` | Initializes Firebase Auth (`browserLocalPersistence`), Firestore, and Google OAuth (`prompt: 'select_account'`). Must preserve `const env = import.meta.env;` verbatim so Vite bundles Firebase keys correctly. |
| `src/context/AuthContext.jsx` | Manages Firebase Auth session state, email verification gate, password reset, Google Sign-In account chooser/redirect, and daily scan quota sync. Any unintended edit can bypass authentication or lock users out. |
| `src/pages/AuthPage.jsx` | Renders sign-in, sign-up, password strength validation, email typo hints, and Google sign-in UI. Must remain stable unless an explicit auth UI update is requested. |

---

## 2. Protected Code Pattern

- **NEVER use `import.meta?.env` or `import.meta?.` anywhere under `src/`.**
  - Vite replaces `import.meta.env.VITE_*` statically at build/transform time. Using optional chaining (`import.meta?.env`) prevents Vite from injecting `.env` variables, causing `apiKey` / `projectId` / `appId` to become `undefined` at runtime and breaking Firebase sign-in.
- Always write **`const env = import.meta.env;`** (as in `src/lib/firebase.js`) or **`import.meta.env.VITE_XXX`**.
- The guard script [`scripts/check-protected.mjs`](../scripts/check-protected.mjs) enforces this automatically on every `npm run prebuild` and `npm run dev:all`.
