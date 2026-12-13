import fs from 'node:fs';
import path from 'node:path';

const SRC_DIR = path.resolve('src');
const BAD_PATTERN = /import\.meta\?\./;

function walk(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walk(full));
    } else if (/\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const violations = [];
for (const file of walk(SRC_DIR)) {
  const raw = fs.readFileSync(file, 'utf-8');
  // Strip block and single-line comments so warning comments (e.g. firebase.js) don't false-trigger
  const withoutBlock = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\r\n]/g, ' '));
  const lines = withoutBlock.split(/\r?\n/);
  lines.forEach((line, idx) => {
    const codeOnly = line.replace(/\/\/.*$/, '');
    if (BAD_PATTERN.test(codeOnly)) {
      violations.push({
        file: path.relative(process.cwd(), file),
        line: idx + 1,
        text: line.trim(),
      });
    }
  });
}

if (violations.length > 0) {
  console.error('\nERROR: Forbidden optional chaining "import.meta?." found in src/.');
  console.error('Vite cannot inject environment variables when import.meta uses optional chaining.\n');
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line} -> ${v.text}`);
  }
  console.error('\nUse `import.meta.env.VITE_XXX` or `import.meta.env` instead.\n');
  process.exit(1);
}

console.log('OK: All src/ files use direct import.meta.env without optional chaining.');
