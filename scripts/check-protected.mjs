/**
 * Protected Configuration & Pattern Guard (scripts/check-protected.mjs)
 *
 * Runs automatically via `npm run prebuild` and at the start of `npm run dev:all`.
 * Never prints any secret or .env value — outputs only variable/file names and plain fix steps.
 */

import fs from 'node:fs';
import path from 'node:path';

export function checkProtectedConfig({
  rootDir = process.cwd(),
} = {}) {
  const srcDir = path.join(rootDir, 'src');
  const firebasePath = path.join(srcDir, 'lib', 'firebase.js');
  const rootEnvPath = path.join(rootDir, '.env');
  const serverEnvPath = path.join(rootDir, 'server', '.env');

  const errors = [];

  // 1. Scan src/ for forbidden `import.meta?.` optional chaining (ignoring comments)
  const walk = (dir) => {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(entry.name)) out.push(full);
    }
    return out;
  };

  for (const file of walk(srcDir)) {
    const raw = fs.readFileSync(file, 'utf-8');
    const withoutBlock = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\r\n]/g, ' '));
    const lines = withoutBlock.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const codeOnly = line.replace(/\/\/.*$/, '');
      if (/import\.meta\?\./.test(codeOnly)) {
        errors.push(
          `Forbidden optional chaining "import.meta?." found in ${path.relative(rootDir, file)}:${idx + 1}. Replace it with direct \`import.meta.env.VITE_NAME\` so Vite injects your environment variables.`
        );
      }
    });
  }

  // 2. Verify src/lib/firebase.js keeps `const env = import.meta.env;`
  if (!fs.existsSync(firebasePath)) {
    errors.push('Missing src/lib/firebase.js. Restore the Firebase client setup file.');
  } else {
    const fbRaw = fs.readFileSync(firebasePath, 'utf-8');
    const withoutComments = fbRaw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    if (!/const\s+env\s*=\s*import\.meta\.env\s*;/.test(withoutComments)) {
      errors.push(
        'src/lib/firebase.js must contain the exact line `const env = import.meta.env;` (never `import.meta?.env`). Restore that line without modifying your Firebase config logic.'
      );
    }
  }

  // 3. Verify Firebase client keys (from root .env locally, or process.env in Vercel/CI builds)
  const requiredRootVars = [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID',
  ];
  const isCiEnv = Boolean(process.env.VERCEL || process.env.CI || process.env.NETLIFY);

  if (isCiEnv) {
    const missingCiKeys = requiredRootVars.filter((k) => {
      const val = String(process.env[k] || '').trim();
      return !val || /^your_.*_here$/i.test(val) || /^paste_.*_here$/i.test(val);
    });
    if (missingCiKeys.length > 0) {
      console.warn(
        `[GymScan Protected Guard] Warning (CI/Vercel): Set ${missingCiKeys.join(', ')} in Project Settings -> Environment Variables for live Firebase Auth.`
      );
    }
  } else {
    if (!fs.existsSync(rootEnvPath)) {
      errors.push(
        'Missing root `.env` file. Copy `.env.example` to `.env` and fill in your Firebase Web SDK keys (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`).'
      );
    } else {
      const envMap = new Map();
      const envLines = fs.readFileSync(rootEnvPath, 'utf-8').split(/\r?\n/);
      for (const rawLine of envLines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1).trim();
        }
        envMap.set(key, val);
      }

      const missingKeys = requiredRootVars.filter((k) => {
        const val = envMap.get(k);
        return (
          !val ||
          /^your_.*_here$/i.test(val) ||
          /^paste_.*_here$/i.test(val)
        );
      });
      if (missingKeys.length > 0) {
        errors.push(
          `Root \`.env\` is missing or still has empty/placeholder values for: ${missingKeys.join(', ')}. Copy real values from Firebase Console -> Project Settings -> Your Apps (Web App).`
        );
      }
    }

    // 4. Verify server/.env exists locally (never inspect or print any secret values)
    if (!fs.existsSync(serverEnvPath)) {
      errors.push(
        'Missing `server/.env` file. Copy `server/.env.example` to `server/.env` and set your backend configuration (e.g. `PORT`, `CLIENT_ORIGIN`, `ML_SERVICE_URL`, `FIREBASE_PROJECT_ID`, `GEMINI_API_KEY`).'
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase() === path.resolve(import.meta.url.replace(/^file:\/\/\//, '').replace(/\//g, path.sep)).toLowerCase();

if (isDirectRun || process.argv[1]?.endsWith('check-protected.mjs')) {
  const result = checkProtectedConfig();
  if (!result.ok) {
    console.error('\n[GymScan Protected Guard] FAILED — Fix the items below before running or building:\n');
    result.errors.forEach((msg, i) => {
      console.error(`  ${i + 1}. ${msg}`);
    });
    console.error('\nNothing sensitive was printed. Re-run `node scripts/check-protected.mjs` after fixing.\n');
    process.exit(1);
  }
  console.log('OK: All protected files, .env variables, and import.meta.env rules verified.');
}
