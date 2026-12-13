/**
 * Demo Product Library Verification Suite (scripts/test-demo.mjs)
 *
 * Runs all 20 fictional demo products in src/data/demoProducts.json through the
 * live GymScan analysis pipeline (normalization, dictionary match, banned WADA screening,
 * amino-spiking detector, combination & claim rules, and ML service with conservative fallback).
 *
 * Asserts:
 *  - Every product returns a complete non-empty normalized result
 *  - Banned products (DMAA + SARM disguised) are flagged BANNED with score <= 20
 *  - Amino-spiked proteins trigger flags.aminoSpiking === true
 *  - Every score falls inside expectedScoreRange
 *  - Score spread across all 20 products > 15 points
 *  - Generates 5 PDFs into tests/output/demo_*.pdf and verifies compressed PDF text contains
 *    product name, ingredients, nutrition values, score/BANNED status, and "Sample data - not a real product"
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { runDemoProductScan } from '../src/scan/pipeline.js';
import { generateScanReportPdfBytes } from '../src/utils/pdfReport.js';

const DEMO_JSON_PATH = path.resolve('src/data/demoProducts.json');
const ML_DIR = path.resolve('ml-service');
const OUT_DIR = path.resolve('tests/output');

async function startMlTestServer() {
  const isWin = process.platform === 'win32';
  const py = fs.existsSync(path.join(ML_DIR, '.venv/Scripts/python.exe'))
    ? path.join(ML_DIR, '.venv/Scripts/python.exe')
    : fs.existsSync(path.join(ML_DIR, '.venv/bin/python'))
    ? path.join(ML_DIR, '.venv/bin/python')
    : isWin
    ? 'python'
    : 'python3';

  const port = 8029;
  const child = spawn(
    py,
    ['-m', 'uvicorn', 'main:app', '--app-dir', ML_DIR, '--host', '127.0.0.1', '--port', String(port)],
    { stdio: 'pipe' }
  );

  const testUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${testUrl}/health`);
      if (res.ok) {
        const j = await res.json();
        if (j?.models_loaded) return { url: testUrl, child };
      }
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 350));
  }
  child.kill();
  return null;
}

function inflatePdfStrings(bytes) {
  const chunks = [];
  const latin = Buffer.from(bytes).toString('latin1');
  let idx = 0;
  while ((idx = latin.indexOf('stream\n', idx)) !== -1) {
    const start = idx + 7;
    const end = latin.indexOf('\nendstream', start);
    if (end === -1) break;
    const slice = Buffer.from(bytes.slice(start, end));
    try {
      chunks.push(zlib.inflateSync(slice).toString('latin1'));
    } catch {
      chunks.push(slice.toString('latin1'));
    }
    idx = end + 10;
  }
  return (latin + '\n' + chunks.join('\n')).replace(/\s+/g, ' ');
}

function pad(str, len) {
  const s = String(str ?? '');
  return s.length >= len ? s.slice(0, len - 1) + '…' : s + ' '.repeat(len - s.length);
}

async function main() {
  const srv = await startMlTestServer();
  if (srv) process.env.GYMSCAN_ML_URL = srv.url;

  const demoProducts = JSON.parse(fs.readFileSync(DEMO_JSON_PATH, 'utf-8'));
  assert.equal(demoProducts.length, 20, `Expected exactly 20 demo products, got ${demoProducts.length}`);

  const resultsById = new Map();
  const scores = [];
  let failures = 0;

  try {
    console.log('\n========================================================================================================================================');
    console.log(`GYMSCAN 20-PRODUCT DEMO LIBRARY PIPELINE SUITE (ML Service: ${srv ? srv.url : 'OFFLINE CONSERVATIVE FALLBACK'})`);
    console.log('========================================================================================================================================');
    console.log(
      `${pad('Product', 34)} | ${pad('Category', 20)} | ${pad('Score', 7)} | ${pad('Range', 9)} | ${pad('Flags', 22)} | ${pad('Verdict', 28)} | Status`
    );
    console.log('-'.repeat(136));

    for (const prod of demoProducts) {
      const res = await runDemoProductScan(prod, { useMLService: Boolean(srv) });
      resultsById.set(prod.id, res);

      const hasCoreFields =
        res &&
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        res.ingredientsList.length >= 3 &&
        res.source === 'demo' &&
        res.isDemoSample === true &&
        Boolean(res.name) &&
        Boolean(res.verdict);

      const [minExp, maxExp] = prod.expectedScoreRange;
      const inRange = typeof res.purityScore === 'number' && res.purityScore >= minExp && res.purityScore <= maxExp;

      const isExpectedBanned =
        prod.id === 'demo-16-hardline-dmaa-banned' ||
        prod.id === 'demo-17-apexforge-sarm-disguised';
      const isExpectedSpiked =
        prod.id === 'demo-08-voltedge-spiked-whey-1' ||
        prod.id === 'demo-09-hardline-spiked-whey-2';

      const bannedOk = !isExpectedBanned || (res.flags?.bannedSubstances === true && res.purityScore <= 20);
      const spikeOk = !isExpectedSpiked || res.flags?.aminoSpiking === true;

      const pass = hasCoreFields && inRange && bannedOk && spikeOk;
      if (!pass) failures++;
      if (typeof res.purityScore === 'number') scores.push(res.purityScore);

      const flagsStr = [
        res.flags?.bannedSubstances ? 'BANNED' : '',
        res.flags?.aminoSpiking ? 'SPIKED' : '',
        res.flags?.contaminationRisk ? 'CONTAM' : '',
        (res.claimChecks || []).some((c) => c.verdict === 'MISLEADING') ? 'CLAIM_MISMATCH' : '',
      ]
        .filter(Boolean)
        .join(',') || 'CLEAN';

      console.log(
        `${pad(`${prod.brand} ${prod.name}`, 34)} | ${pad(prod.category, 20)} | ${pad(`${res.purityScore}/100`, 7)} | ${pad(`${minExp}..${maxExp}`, 9)} | ${pad(flagsStr, 22)} | ${pad(res.verdict, 28)} | ${pass ? 'PASS' : 'FAIL'}`
      );
    }

    const minScore = Math.min(...scores);
    const maxScore = Math.max(...scores);
    const spread = maxScore - minScore;
    console.log('-'.repeat(136));
    console.log(`Score Range: ${minScore}..${maxScore}/100 (Total Spread: ${spread} pts)`);
    assert.ok(spread > 15, `Scores are clustered too tightly (spread=${spread} <= 15)!`);

    // Generate 5 representative PDFs to /tests/output and extract/verify their text
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const pdfTargets = [
      { id: 'demo-01-ironpeak-isolate', file: 'demo_01_clean_isolate.pdf' },
      { id: 'demo-07-megatorque-sugary-gainer', file: 'demo_02_sugary_gainer.pdf' },
      { id: 'demo-08-voltedge-spiked-whey-1', file: 'demo_03_amino_spiked.pdf' },
      { id: 'demo-16-hardline-dmaa-banned', file: 'demo_04_dmaa_banned.pdf' },
      { id: 'demo-17-apexforge-sarm-disguised', file: 'demo_05_sarm_disguised.pdf' },
    ];

    console.log('\nDEMO PDF GENERATION & TEXT VERIFICATION (5 CASES -> tests/output/)');
    console.log('-'.repeat(136));
    for (const pt of pdfTargets) {
      const scan = resultsById.get(pt.id);
      const bytes = await generateScanReportPdfBytes(scan);
      const outPath = path.join(OUT_DIR, pt.file);
      fs.writeFileSync(outPath, bytes);
      const pdfText = inflatePdfStrings(bytes);

      const hasName = pdfText.toLowerCase().includes(scan.brand.toLowerCase());
      const hasFirstIng = pdfText.toLowerCase().includes(scan.ingredientsList[0].name.split(/\s+/)[0].toLowerCase());
      const hasScore = pdfText.includes(String(scan.purityScore));
      const hasNutrition = scan.servingSize !== 'Unknown' && pdfText.includes(scan.servingSize);
      const hasDemoFooter = pdfText.includes('Sample data - not a real product');
      const hasBannedAlert = !scan.flags?.bannedSubstances || pdfText.includes('BANNED SUBSTANCE ALERT');

      const pdfPass =
        bytes.length > 5000 && hasName && hasFirstIng && hasScore && hasNutrition && hasDemoFooter && hasBannedAlert;
      if (!pdfPass) failures++;

      console.log(
        `  ${pdfPass ? 'PASS' : 'FAIL'}  ${pad(pt.file, 30)} | ${String(bytes.length).padStart(6)} bytes | brand=${hasName} ing=${hasFirstIng} score=${hasScore} nut=${hasNutrition} footer="${hasDemoFooter}" banned=${hasBannedAlert}`
      );
    }
    console.log('========================================================================================================================================\n');

    assert.equal(failures, 0, `${failures} Demo Product Library test assertions failed.`);
  } finally {
    if (srv?.child) srv.child.kill();
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('test-demo failed:', err);
  process.exit(1);
});
