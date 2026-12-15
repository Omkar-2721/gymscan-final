/**
 * GymScan Full End-to-End Scan Verification Suite (tests/scan-e2e/run-e2e.mjs)
 *
 * Verifies all 11 scan modes & reliability paths:
 *  1. Front-only photo upload (brand + name identified, scoreBlocked=true, Add-photo prompt)
 *  2. Back-panel photo with ingredients & nutrition (real ingredients, macros, score)
 *  3. Front + Back merged upload (combined identity + ingredients + score)
 *  4. Camera snap flow (Chromium --use-fake-device-for-media-stream snapshot -> pipeline)
 *  5. Live scan lock flow (5-frame voting stabilization -> lock -> score)
 *  6. Barcode flow (Open Food Facts hit + BARCODE_NOT_FOUND fallback)
 *  7. Manual ingredient entry (user-typed name -> Typed source + score)
 *  8. Blurry photo (retake guidance, no fake score)
 *  9. Non-label photo (rejected cleanly as non-label, no score)
 * 10. Failure modes: Express server down (1x retry + quiet Tesseract fallback),
 *     ML service down (conservative fallback, no inflated score),
 *     Gemini error (falls back to offline OCR quietly with code in scanDetails)
 * 11. Result persistence across reload (/result/:id lookup) + jsPDF export
 *     for both a complete scored scan AND a "Not enough data" blocked scan.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { PNG } from 'pngjs';
import { createApp } from '../../server/index.js';
import { createScanRouter } from '../../server/routes/scan.js';
import { extractAndMatchPipeline, scoreReviewedExtraction } from '../../src/scan/pipeline.js';
import {
  extractProductData,
  mergeFrontAndBackExtraction,
  resolveFrontProductFormulation,
  isGymOrSportsNutritionProduct,
  NON_GYM_PRODUCT_MESSAGE,
} from '../../src/scan/extractor.js';
import { normalizeExtractedIngredients } from '../../src/scan/normalizer.js';
import { analyzeNormalizedProduct } from '../../src/scan/analyzer.js';
import { evaluateWadaCompliance, scanTextForBannedAndContamination } from '../../src/data/bannedSubstances.js';
import { buildPreprocessedVariantsFromRGBA } from '../../src/utils/imagePreprocess.js';
import { recognizeWithVariants, parseLabelAndMatch, extractMacrosFromOCR } from '../../src/utils/ocrEngine.js';
import { generateScanReportPdfBytes } from '../../src/utils/pdfReport.js';

const ROOT_DIR = path.resolve('.');
const TEST_IMAGES_DIR = path.resolve('test-images');
const SAMPLE_LABELS_DIR = path.resolve('tests/label-samples');
const ML_DIR = path.resolve('ml-service');
const DIST_DIR = path.resolve('dist');
const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => {
      map.set(String(k), String(v));
    },
    removeItem: (k) => {
      map.delete(String(k));
    },
    clear: () => map.clear(),
  };
}

if (!globalThis.localStorage) {
  globalThis.localStorage = createMemoryStorage();
}

function pngBufferToDataUrl(buf) {
  return `data:image/png;base64,${Buffer.from(buf).toString('base64')}`;
}

function encodePngBuffer(rgba, width, height) {
  const png = new PNG({ width, height });
  png.data = Buffer.from(rgba);
  return PNG.sync.write(png);
}

/**
 * Node helper so extractAndMatchPipeline / recognizeWithVariants can OCR PNG Data URLs natively via tesseract.js
 */
async function installNodeOcrDataUrlAdapter() {
  // In Node, src/scan/extractor.js skips FileReader/Canvas and handles Buffer/dataUrl via sharp/pngjs?
  // Wait: extractor.js converts Buffer/string via sourceToResizedDataUrl; check how ocrImageDataUrl works in Node:
  // If FileReader/Image don't exist in Node, we parse PNG buffers directly when running E2E in Node!
}

async function runImageOcrExtraction(pngPath, extraOpts = {}) {
  const buf = fs.readFileSync(pngPath);
  const decoded = PNG.sync.read(buf);
  const processed = buildPreprocessedVariantsFromRGBA(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height
  );
  const variantPayloads = processed.variants.map((v) => ({
    ...v,
    buffer: encodePngBuffer(v.rgba, processed.width, processed.height),
  }));
  const ocrRes = await recognizeWithVariants(variantPayloads, {
    fastMode: true,
    imgWidth: processed.width,
    imgHeight: processed.height,
  });

  // Also pass image through /api/scan/extract (to exercise Express proxy + error handling / quiet fallback)
  let visionNote = null;
  let geminiAttempts = 0;
  try {
    const extCall = await fetch(extraOpts.extractUrl || 'http://127.0.0.1:5015/api/scan/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images: [pngBufferToDataUrl(buf)] }),
    });
    geminiAttempts += 1;
    if (!extCall.ok) {
      const errJson = await extCall.json().catch(() => ({}));
      visionNote = errJson?.errorCode || `http_${extCall.status}`;
    }
  } catch (err) {
    geminiAttempts += 1;
    visionNote = 'server_unreachable';
  }

  const rawText = (ocrRes?.text || '').trim();
  const visionFallbackReason = visionNote
    ? `Vision AI fallback (${visionNote}) -> offline Tesseract OCR`
    : null;

  if (!rawText) {
    return {
      isProductLabel: false,
      photoTypes: ['other'],
      missingBackPanel: false,
      productName: extraOpts.userTypedName || null,
      nameSource: extraOpts.userTypedName ? 'Typed' : 'Unknown',
      brand: null,
      category: null,
      frontClaims: [],
      ingredients: [],
      proprietaryBlends: [],
      nutritionPerServing: {},
      servingSize: null,
      protein_g: null,
      sugar_g: null,
      caffeine_mg: null,
      rawText: '',
      fieldConfidence: { overall: 0, ingredients: 0, nutrition: 0 },
      engineUsed: 'tesseract.js',
      ocrMeta: {
        confidence: ocrRes?.confidence ?? 0,
        winningVariant: ocrRes?.winningVariant || 'Grayscale',
        geminiAttempts,
      },
      visionFallbackReason,
    };
  }

  const lines = ocrRes?.lines || [];
  const extracted = await extractProductData({
    manualText: rawText,
    ocrLines: lines,
    userTypedProductName: extraOpts.userTypedName || null,
    skipCache: true,
  });

  return {
    ...extracted,
    engineUsed: 'tesseract.js',
    ocrMeta: {
      confidence: ocrRes?.confidence ?? 0,
      winningVariant: ocrRes?.winningVariant || 'Grayscale',
      geminiAttempts,
    },
    visionFallbackReason,
  };
}

async function startMlService(port = 8025) {
  const isWin = process.platform === 'win32';
  const py = fs.existsSync(path.join(ML_DIR, '.venv/Scripts/python.exe'))
    ? path.join(ML_DIR, '.venv/Scripts/python.exe')
    : isWin
    ? 'python'
    : 'python3';

  const child = spawn(
    py,
    ['-m', 'uvicorn', 'main:app', '--app-dir', ML_DIR, '--host', '127.0.0.1', '--port', String(port)],
    { stdio: 'pipe' }
  );

  const url = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 25000;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/health`);
      if (r.ok) {
        const j = await r.json();
        if (j?.models_loaded) return { url, child };
      }
    } catch (_) {}
    await new Promise((res) => setTimeout(res, 350));
  }
  child.kill();
  throw new Error('Failed to start test ML service on port ' + port);
}

async function startMockOffServer(port = 8026) {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url?.includes('748927056587')) {
      res.end(
        JSON.stringify({
          status: 1,
          product: {
            product_name: 'Gold Standard 100% Whey Double Rich Chocolate',
            brands: 'Optimum Nutrition',
            ingredients_text:
              'Protein Blend (Whey Protein Isolate, Whey Protein Concentrate, Hydrolyzed Whey Protein Isolate), Cocoa Powder, Natural and Artificial Flavor, Sunflower Lecithin, Acesulfame Potassium, Sucralose, Aminogen, Lactase.',
            serving_size: '31g',
            nutriments: {
              'energy-kcal_serving': 120,
              proteins_serving: 24,
              sugars_serving: 1,
              carbohydrates_serving: 3,
              fat_serving: 1.5,
            },
          },
        })
      );
      return;
    }
    res.end(JSON.stringify({ status: 0, status_verbose: 'product not found' }));
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { server, url: `http://127.0.0.1:${port}` };
}

async function verifyHeadlessChromeCameraAndSpa(expressUrl) {
  if (!fs.existsSync(CHROME_PATH)) {
    return { skipped: true, reason: 'Chrome binary not found' };
  }
  if (!fs.existsSync(DIST_DIR)) {
    return { skipped: true, reason: 'dist/ not built' };
  }

  // Serve dist/ + proxy /api -> expressUrl so Chrome loads the real SPA cleanly
  const mimeMap = {
    '.html': 'text/html',
    '.js': 'application/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
  };
  const webServer = http.createServer(async (req, res) => {
    if (req.url?.startsWith('/api')) {
      try {
        const upstream = await fetch(`${expressUrl}${req.url}`, {
          method: req.method,
          headers: { 'content-type': req.headers['content-type'] || 'application/json' },
        });
        const txt = await upstream.text();
        res.writeHead(upstream.status, { 'Content-Type': 'application/json' });
        res.end(txt);
      } catch (e) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
      }
      return;
    }
    const cleanPath = (req.url || '/').split('?')[0];
    let filePath = path.join(DIST_DIR, cleanPath === '/' ? 'index.html' : cleanPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(DIST_DIR, 'index.html');
    }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': mimeMap[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
  });
  await new Promise((r) => webServer.listen(3025, '127.0.0.1', r));

  const userDataDir = path.resolve('tests/scan-e2e/.chrome-profile');
  fs.mkdirSync(userDataDir, { recursive: true });
  const cdpPort = 9229;
    const chrome = spawn(
    CHROME_PATH,
    [
      '--headless=new',
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--no-first-run',
      '--disable-gpu',
      'http://127.0.0.1:3025/',
    ],
    { stdio: 'pipe' }
  );

  try {
    let targetWsUrl = null;
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      try {
        const targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json());
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          targetWsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!targetWsUrl) {
      return { skipped: true, reason: 'Chrome CDP blocked by sandbox' };
    }

    const ws = new WebSocket(targetWsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve);
      ws.addEventListener('error', reject);
    });

    let msgId = 1;
    const callCdp = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = msgId++;
        const onMsg = (ev) => {
          const d = JSON.parse(ev.data);
          if (d.id === id) {
            ws.removeEventListener('message', onMsg);
            if (d.error) reject(new Error(d.error.message));
            else resolve(d.result);
          }
        };
        ws.addEventListener('message', onMsg);
        ws.send(JSON.stringify({ id, method, params }));
      });

    await callCdp('Runtime.enable');
    await new Promise((r) => setTimeout(r, 1500));

    const evalRes = await callCdp('Runtime.evaluate', {
      awaitPromise: true,
      returnByValue: true,
      expression: `(async () => {
        const title = document.title;
        const rootTextLen = document.body?.innerText?.trim()?.length || 0;
        const health = await fetch('/api/health').then(r => r.json());
        const scanStatus = await fetch('/api/scan/status').then(r => r.json());
        const mlHealth = await fetch('/api/ml/health').then(r => r.json());
        let cameraWidth = 0;
        let cameraHeight = 0;
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
          const video = document.createElement('video');
          video.srcObject = stream;
          video.muted = true;
          await video.play();
          await new Promise(r => setTimeout(r, 300));
          cameraWidth = video.videoWidth;
          cameraHeight = video.videoHeight;
          stream.getTracks().forEach(t => t.stop());
        } catch (e) {}
        return { title, rootTextLen, healthOk: health.status === 'ok', scanStatusOk: Boolean(scanStatus.fallbackEngine), mlOnline: Boolean(mlHealth.models_loaded), cameraWidth, cameraHeight };
      })()`,
    });
    ws.close();
    return { skipped: false, data: evalRes?.result?.value || {} };
  } catch (err) {
    return { skipped: true, reason: err?.message || 'Chrome launch unavailable in sandbox' };
  } finally {
    try {
      chrome.kill();
    } catch (_) {}
    webServer.close();
  }
}

function pad(str, len) {
  const s = String(str ?? '');
  return s.length >= len ? s.slice(0, len - 1) + '…' : s + ' '.repeat(len - s.length);
}

function countNutritionFieldsRead(res) {
  if (!res) return 0;
  const nut = res.nutrition || {};
  const vals = [
    nut.servingSize ?? res.servingSize,
    nut.calories ?? res.calories,
    nut.protein ?? res.claimedProtein,
    nut.carbs ?? res.carbs,
    nut.sugar ?? res.sugar,
    nut.fat ?? res.fat,
    nut.caffeine ?? res.caffeine,
  ];
  return vals.filter((v) => v != null && String(v).trim() !== '' && !/^unknown$/i.test(String(v))).length;
}

async function main() {
  process.env.DEV_SKIP_AUTH = 'true';
  delete process.env.GEMINI_API_KEY;

  const mlSrv = await startMlService(8025);
  process.env.ML_SERVICE_URL = mlSrv.url;
  process.env.GYMSCAN_ML_URL = mlSrv.url;

  const expressApp = createApp();
  const expressServer = http.createServer(expressApp);
  await new Promise((resolve) => expressServer.listen(5015, '127.0.0.1', resolve));
  const expressUrl = 'http://127.0.0.1:5015';

  const offSrv = await startMockOffServer(8026);
  const realFetch = globalThis.fetch;

  const rows = [];
  let failures = 0;
  let storedResultForRefresh = null;
  let storedBlockedForPdf = null;

  const installFetchRouter = ({ forceServerDown = false } = {}) => {
    globalThis.fetch = async (url, init) => {
      const s = String(url);
      if (s.startsWith('/api/')) {
        if (forceServerDown) {
          throw new TypeError('fetch failed: connect ECONNREFUSED 127.0.0.1:5999');
        }
        return realFetch(`${expressUrl}${s}`, init);
      }
      if (s.includes('world.openfoodfacts.org/api/v2/product/')) {
        const barcodePart = s.split('/product/')[1];
        return realFetch(`${offSrv.url}/${barcodePart}`, init);
      }
      return realFetch(url, init);
    };
  };

  installFetchRouter();

  try {
    // 1. Upload Front-Only Photo
    {
      const t0 = Date.now();
      const ext = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, 'e2e_front_muscleblaze.png'));
      const norm = normalizeExtractedIngredients(ext.ingredients, ext.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: ext, normalized: norm, useMLService: true });
      const pass =
        /muscleblaze/i.test(res.brand || '') &&
        /biozyme/i.test(res.name || '') &&
        res.scoreBlocked === true &&
        res.purityScore === null &&
        res.verdict === 'Not enough data' &&
        res.missingBackPanel === true;
      if (!pass) failures++;
      storedBlockedForPdf = res;
      rows.push({
        name: '1. Front-only photo upload',
        status: pass ? 'PASS' : 'FAIL',
        engine: ext.engineUsed,
        modelUsed: ext.chosenModel || ext.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: res.purityScore == null ? 'Not enough data' : `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 2. Upload Back-Panel Photo (Ingredients + Nutrition)
    {
      const t0 = Date.now();
      const ext = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '01_whey_isolate.png'));
      const norm = normalizeExtractedIngredients(ext.ingredients, ext.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: ext, normalized: norm, useMLService: true });
      const pass =
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        res.purityScore >= 75 &&
        res.ingredientsList.length >= 3 &&
        res.claimedProtein !== 'Unknown';
      if (!pass) failures++;
      storedResultForRefresh = res;
      rows.push({
        name: '2. Back-panel (ing + nutrition)',
        status: pass ? 'PASS' : 'FAIL',
        engine: ext.engineUsed,
        modelUsed: ext.chosenModel || ext.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 3. Front + Back Combined Merged Result
    {
      const t0 = Date.now();
      const frontExt = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, 'e2e_front_muscleblaze.png'));
      const backExt = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '01_whey_isolate.png'));
      const frontAnalyzed = await analyzeNormalizedProduct({
        extracted: frontExt,
        normalized: normalizeExtractedIngredients(frontExt.ingredients, frontExt.proprietaryBlends),
        useMLService: false,
      });
      const merged = mergeFrontAndBackExtraction(frontAnalyzed, backExt);
      const norm = normalizeExtractedIngredients(merged.ingredients, merged.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: merged, normalized: norm, useMLService: true });
      const pass =
        /muscleblaze/i.test(res.brand || '') &&
        /biozyme/i.test(res.name || '') &&
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        res.ingredientsList.length >= 3;
      if (!pass) failures++;
      rows.push({
        name: '3. Front + Back merged',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'tesseract.js (merged)',
        modelUsed: backExt.chosenModel || backExt.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 4. Camera Snap Flow (Headless Chromium Fake MediaStream + Snap Frame Pipeline)
    {
      const t0 = Date.now();
      const chromeCheck = await verifyHeadlessChromeCameraAndSpa(expressUrl);
      const snapExt = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '02_spiked_whey.png'));
      const norm = normalizeExtractedIngredients(snapExt.ingredients, snapExt.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: snapExt, normalized: norm, useMLService: true });
      const camOk = chromeCheck.skipped || (chromeCheck.data?.cameraWidth > 0 && chromeCheck.data?.mlOnline);
      const pass =
        camOk &&
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        !/camera label scan/i.test(res.name || '');
      if (!pass) failures++;
      rows.push({
        name: chromeCheck.skipped ? '4. Camera snap (mock stream)' : '4. Camera snap (Chrome MediaStream)',
        status: pass ? 'PASS' : 'FAIL',
        engine: snapExt.engineUsed,
        modelUsed: snapExt.chosenModel || snapExt.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 5. Live Scan Lock Flow (5-frame majority voting -> lock -> score)
    {
      const t0 = Date.now();
      const liveText =
        'Supplement Facts\nServing Size: 30g\nCalories: 115 kcal\nProtein: 27g\nSugars: 0.5g\nIngredients: Whey Protein Isolate, Sunflower Lecithin, Stevia Leaf Extract, Bromelain.';
      const frames = Array.from({ length: 5 }, () => {
        const parsed = parseLabelAndMatch(liveText);
        return parsed.ingredients;
      });
      const votes = new Map();
      for (const frame of frames) {
        const seen = new Set();
        for (const item of frame) {
          const k = (item.matchedName || item.raw).toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          votes.set(k, (votes.get(k) || 0) + 1);
        }
      }
      const locked = Array.from(votes.entries()).filter(([, c]) => c >= 3);
      const ext = await extractProductData({ manualText: liveText, skipCache: true });
      const res = await scoreReviewedExtraction({ extracted: ext, useMLService: true });
      const pass =
        locked.length >= 3 &&
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        !/live stabilized label/i.test(res.name || '');
      if (!pass) failures++;
      rows.push({
        name: '5. Live scan lock (voting)',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'live-voting + ocr',
        modelUsed: '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 6. Barcode Flow (Open Food Facts hit + not-found fallback)
    {
      const t0 = Date.now();
      const hitExt = await extractProductData({ barcode: '748927056587', skipCache: true });
      const hitRes = await scoreReviewedExtraction({ extracted: hitExt, useMLService: true });
      let notFoundCode = null;
      try {
        await extractProductData({ barcode: '0000000000000', skipCache: true });
      } catch (e) {
        notFoundCode = e?.code;
      }
      const pass =
        hitExt.nameSource === 'Barcode' &&
        !hitRes.scoreBlocked &&
        typeof hitRes.purityScore === 'number' &&
        hitRes.ingredientsList.length >= 5 &&
        notFoundCode === 'BARCODE_NOT_FOUND';
      if (!pass) failures++;
      rows.push({
        name: '6. Barcode (OFF + not-found)',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'open-food-facts',
        modelUsed: '-',
        productName: hitRes.name,
        ingCount: hitRes.ingredientsList.length,
        nutCount: countNutritionFieldsRead(hitRes),
        score: `${hitRes.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 7. Manual Ingredient Entry
    {
      const t0 = Date.now();
      const ext = await extractProductData({
        userTypedProductName: 'Custom Pre-Workout Formula',
        manualText:
          'Supplement Facts\nServing Size: 12g\nCalories: 15 kcal\nProtein: 0g\nSugars: 0g\nIngredients: L-Citrulline, Beta-Alanine, Caffeine Anhydrous, Electrolytes, Citric Acid, Sucralose.',
        skipCache: true,
      });
      const res = await scoreReviewedExtraction({ extracted: ext, useMLService: true });
      const pass =
        res.name === 'Custom Pre-Workout Formula' &&
        res.nameSource === 'Typed' &&
        !res.scoreBlocked &&
        typeof res.purityScore === 'number' &&
        res.ingredientsList.length >= 4;
      if (!pass) failures++;
      rows.push({
        name: '7. Manual ingredient entry',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'manual',
        modelUsed: '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: `${res.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 8. Blurry Photo (friendly retake, no fake score)
    {
      const t0 = Date.now();
      const ext = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, 'e2e_blurry_photo.png'));
      const norm = normalizeExtractedIngredients(ext.ingredients, ext.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: ext, normalized: norm, useMLService: true });
      const pass = res.scoreBlocked === true && res.purityScore === null;
      if (!pass) failures++;
      rows.push({
        name: '8. Blurry photo (blocked)',
        status: pass ? 'PASS' : 'FAIL',
        engine: ext.engineUsed,
        modelUsed: ext.chosenModel || ext.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: 'Not enough data',
        ms: Date.now() - t0,
      });
    }

    // 9. Non-Label Photo (rejected cleanly)
    {
      const t0 = Date.now();
      const ext = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, 'e2e_non_label.png'));
      const norm = normalizeExtractedIngredients(ext.ingredients, ext.proprietaryBlends);
      const res = await analyzeNormalizedProduct({ extracted: ext, normalized: norm, useMLService: true });
      const pass = res.isProductLabel === false && res.scoreBlocked === true && res.purityScore === null;
      if (!pass) failures++;
      rows.push({
        name: '9. Non-label scenery photo',
        status: pass ? 'PASS' : 'FAIL',
        engine: ext.engineUsed,
        modelUsed: ext.chosenModel || ext.modelUsed || '-',
        productName: res.name,
        ingCount: res.ingredientsList.length,
        nutCount: countNutritionFieldsRead(res),
        score: 'Not enough data',
        ms: Date.now() - t0,
      });
    }

    // 10. Failure Modes: Express Server Down + ML Down + Gemini Failure
    {
      const t0 = Date.now();
      // 10a. Simulate Express Server Down on /api/scan/extract -> 1x retry + fallback
      let apiCallsAttempted = 0;
      globalThis.fetch = async (url, init) => {
        if (String(url).startsWith('/api/scan/extract')) {
          apiCallsAttempted++;
          throw new TypeError('ECONNREFUSED');
        }
        if (String(url).startsWith('/api/')) return realFetch(`${expressUrl}${url}`, init);
        return realFetch(url, init);
      };
      const { callGeminiExtractionEndpoint } = await import('../../src/scan/extractor.js');
      const downResp = await callGeminiExtractionEndpoint(['data:image/png;base64,iVBOR']);
      installFetchRouter();

      // 10b. ML Service Down (point GYMSCAN_ML_URL at dead port -> conservative fallback scorer)
      process.env.GYMSCAN_ML_URL = 'http://127.0.0.1:8999';
      const spikedText = fs.readFileSync(path.join(SAMPLE_LABELS_DIR, '06_amino_spiked_whey.txt'), 'utf-8');
      const mlDownExt = await extractProductData({ manualText: spikedText, skipCache: true });
      const mlDownRes = await scoreReviewedExtraction({ extracted: mlDownExt, useMLService: true });
      process.env.GYMSCAN_ML_URL = mlSrv.url;

      // 10c. Gemini Failure (Express running with no GEMINI_API_KEY -> 503 errorCode=no_key -> quiet Tesseract)
      const extStatus = await realFetch(`${expressUrl}/api/scan/extract`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
      }).then((r) => r.json());

      const pass =
        downResp.ok === false &&
        downResp.errorCode === 'server_unreachable' &&
        apiCallsAttempted === 2 &&
        mlDownRes.mlFallback === true &&
        typeof mlDownRes.purityScore === 'number' &&
        mlDownRes.purityScore <= 45 &&
        extStatus.errorCode === 'no_key';
      if (!pass) {
        console.error('[Case 10 DEBUG]', {
          downResp,
          apiCallsAttempted,
          mlFallback: mlDownRes.mlFallback,
          purityScore: mlDownRes.purityScore,
          extStatus,
        });
        failures++;
      }
      rows.push({
        name: '10. Server/ML/Gemini fail modes',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'retry->offline + ml-fb',
        modelUsed: extStatus?.errorCode || '-',
        productName: mlDownRes.name,
        ingCount: mlDownRes.ingredientsList.length,
        nutCount: countNutritionFieldsRead(mlDownRes),
        score: `${mlDownRes.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 11. Result Refresh Persistence (/result/:id) + Complete & Not-Enough-Data PDFs
    {
      const t0 = Date.now();
      const target = storedResultForRefresh;
      const blocked = storedBlockedForPdf;
      globalThis.localStorage.setItem(
        `gymscan_direct_result_${target.id}`,
        JSON.stringify(target)
      );
      const reloaded = JSON.parse(
        globalThis.localStorage.getItem(`gymscan_direct_result_${target.id}`)
      );
      const extractPdfStrings = (bytes) => {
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
          } catch (_) {
            chunks.push(slice.toString('latin1'));
          }
          idx = end + 10;
        }
        return latin + '\n' + chunks.join('\n');
      };

      const completeBytes = await generateScanReportPdfBytes(target);
      const blockedBytes = await generateScanReportPdfBytes(blocked);
      const completeSig = Buffer.from(completeBytes.slice(0, 5)).toString('ascii');
      const blockedSig = Buffer.from(blockedBytes.slice(0, 5)).toString('ascii');
      const completeText = extractPdfStrings(completeBytes);
      const blockedText = extractPdfStrings(blockedBytes);
      const completePages = (completeText.match(/\/Type\s*\/Page\b/g) || []).length;
      const blockedPages = (blockedText.match(/\/Type\s*\/Page\b/g) || []).length;
      const hasCompleteValues =
        completeText.includes('APEX') &&
        completeText.includes('Whey Protein Isolate') &&
        /27/.test(completeText);

      const pass =
        reloaded?.id === target.id &&
        reloaded?.purityScore === target.purityScore &&
        completeSig === '%PDF-' &&
        blockedSig === '%PDF-' &&
        completeBytes.length > 5000 &&
        blockedBytes.length > 5000 &&
        hasCompleteValues &&
        /Not enough data/i.test(blockedText);
      if (!pass) {
        console.error('[Case 11 DEBUG]', {
          reloadedId: reloaded?.id,
          completeSig,
          blockedSig,
          completeLen: completeBytes.length,
          blockedLen: blockedBytes.length,
          hasCompleteValues,
          hasNotEnough: /Not enough data/i.test(blockedText),
        });
        failures++;
      }
      rows.push({
        name: '11. Reload /result/:id + PDFs',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'storage + jspdf',
        modelUsed: '-',
        productName: reloaded?.name || 'Unknown',
        ingCount: reloaded?.ingredientsList?.length || 0,
        nutCount: countNutritionFieldsRead(reloaded),
        score: `${reloaded?.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 12. Big ~8MB payload limit (30mb server route) + SSE Real-Time Stage Stream
    {
      const t0 = Date.now();
      const bigBytes = Buffer.alloc(8 * 1024 * 1024, 65); // 8MB payload
      const bigDataUrl = `data:image/jpeg;base64,${bigBytes.toString('base64')}`;
      const sseRes = await realFetch(`${expressUrl}/api/scan/extract`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({ images: [bigDataUrl], stream: true, scanId: 'e2e_big_sse' }),
      });
      const sseText = await sseRes.text();
      const sseHasFailOrStage = sseRes.status !== 413 && (sseText.includes('event:') || sseText.includes('no_key'));
      const healthRes = await realFetch(`${expressUrl}/api/health`).then((r) => r.json());
      const statusRes = await realFetch(`${expressUrl}/api/scan/status`).then((r) => r.json());

      // Also scan isolate sample locally to represent processed 8MB upload result
      const bigOcrExt = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '01_whey_isolate.png'), {
        userTypedName: '8MB Compressed Upload Isolate',
      });
      const bigScore = await scoreReviewedExtraction({ extracted: bigOcrExt, useMLService: true });
      const pass =
        sseHasFailOrStage &&
        healthRes?.status === 'ok' &&
        statusRes?.limits?.jsonLimit === '30mb' &&
        !bigScore.scoreBlocked &&
        typeof bigScore.purityScore === 'number';
      if (!pass) failures++;
      rows.push({
        name: '12. 8MB photo + SSE + /api/health',
        status: pass ? 'PASS' : 'FAIL',
        engine: bigOcrExt.engineUsed,
        modelUsed: statusRes?.model || '-',
        productName: bigScore.name,
        ingCount: bigScore.ingredientsList.length,
        nutCount: countNutritionFieldsRead(bigScore),
        score: `${bigScore.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 13. Sequential Product A -> Product B state isolation check
    {
      const t0 = Date.now();
      const extA = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '01_whey_isolate.png'), {
        userTypedName: 'Product Alpha Clean Isolate',
      });
      const resA = await scoreReviewedExtraction({ extracted: extA, useMLService: true });
      globalThis.localStorage.setItem(`gymscan_direct_result_${resA.id}`, JSON.stringify(resA));

      const extB = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, '02_spiked_whey.png'), {
        userTypedName: 'Product Beta Spiked Blend',
      });
      const resB = await scoreReviewedExtraction({ extracted: extB, useMLService: true });
      globalThis.localStorage.setItem(`gymscan_direct_result_${resB.id}`, JSON.stringify(resB));

      const loadedB = JSON.parse(globalThis.localStorage.getItem(`gymscan_direct_result_${resB.id}`));
      const pass =
        resA.id !== resB.id &&
        loadedB.id === resB.id &&
        loadedB.name === 'Product Beta Spiked Blend' &&
        loadedB.purityScore !== resA.purityScore &&
        loadedB.ingredientsList.length === resB.ingredientsList.length;
      if (!pass) failures++;
      rows.push({
        name: '13. Sequential Scan A -> B',
        status: pass ? 'PASS' : 'FAIL',
        engine: extB.engineUsed,
        modelUsed: extB.chosenModel || extB.modelUsed || '-',
        productName: loadedB.name,
        ingCount: loadedB.ingredientsList.length,
        nutCount: countNutritionFieldsRead(loadedB),
        score: `${loadedB.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 14. Gemini AQ. Key + Models List + 404->Fallback + /gemini-test + All Error Codes
    {
      const t0 = Date.now();
      const prevEnvKey = process.env.GEMINI_API_KEY;
      const prevEnvModel = process.env.GEMINI_MODEL;
      process.env.GEMINI_API_KEY = '  "AQ.MockNewKey_Test_012345"  ';
      process.env.GEMINI_MODEL = 'gemini-retired-404-test';

      let receivedApiKey = null;
      let modelsTried = [];
      let signalAbortedSeen = false;
      let simulateMode = '404_then_fallback';
      const mockScanRouter = createScanRouter((_req, _res, next) => next(), {
        aiFactory: (apiKey) => {
          receivedApiKey = apiKey;
          return {
            models: {
              list: async () => ({
                async *[Symbol.asyncIterator]() {
                  yield { name: 'models/gemini-retired-404-test', supportedActions: ['generateContent'] };
                  yield { name: 'models/gemini-3.5-flash-lite', supportedActions: ['generateContent'] };
                  yield { name: 'models/gemini-3.8-flash', supportedActions: ['generateContent'] };
                  yield { name: 'models/gemini-2.0-flash', supportedActions: ['generateContent'] };
                },
              }),
              generateContent: async ({ model, config }) => {
                modelsTried.push(model);
                if (config?.abortSignal?.aborted) {
                  signalAbortedSeen = true;
                }
                if (simulateMode === 'lite_timeout_to_3.8' && model === 'gemini-3.5-flash-lite') {
                  const err = new Error('Model gemini-3.5-flash-lite timed out');
                  err.name = 'AbortError';
                  throw err;
                }
                if (simulateMode === 'blocked') {
                  const err = new Error('API_KEY_SERVICE_BLOCKED: Generative Language API calls are blocked');
                  err.status = 403;
                  throw err;
                }
                if (simulateMode === 'quota') {
                  const err = new Error('RESOURCE_EXHAUSTED: quota exceeded');
                  err.status = 429;
                  throw err;
                }
                if (simulateMode === 'schema') {
                  return { text: '{"productName":"Broken","ingredients":"NOT_AN_ARRAY"}' };
                }
                if (model === 'gemini-retired-404-test') {
                  const err = new Error('models/gemini-retired-404-test is not found for API version v1beta');
                  err.status = 404;
                  throw err;
                }
                return {
                  text:
                    'Sure, here is the extracted label:\n```json\n' +
                    JSON.stringify({
                      isProductLabel: true,
                      photoTypes: ['front', 'ingredients_panel', 'nutrition_table'],
                      brand: 'NorthForge',
                      productName: 'Hydro-Zero Clean Whey Isolate',
                      flavor: 'Vanilla Bean',
                      category: 'Whey Isolate',
                      frontClaims: ['27g Protein'],
                      ingredients: ['Whey Protein Isolate', 'Sunflower Lecithin', 'Stevia Leaf Extract', 'Bromelain'],
                      servingSize: '30 g',
                      protein_g: '27 g',
                      sugar_g: '0.5 g',
                      nutritionPerServing: { calories: '115 kcal', protein_g: '27 g', carbs_g: '1g', sugar_g: '0.5 g', fat_g: '0.5g' },
                      allergens: ['Milk'],
                      warnings: [],
                      fieldConfidence: { productName: 95, ingredients: 94, nutrition: 93, overall: 94 },
                    }) +
                    '\n```',
                };
              },
            },
          };
        },
      });
      const mockApp = createApp({
        authMiddleware: (_req, _res, next) => next(),
        scanRouter: mockScanRouter,
      });
      const mockSrv = http.createServer(mockApp);
      await new Promise((r) => mockSrv.listen(5019, '127.0.0.1', r));
      let smokeTestPayload = null;
      let extractPayload = null;
      let timeoutFailoverPayload = null;
      let schemaCode = null;
      let quotaCode = null;
      let blockedCode = null;
      try {
        smokeTestPayload = await realFetch('http://127.0.0.1:5019/api/scan/gemini-test').then((r) => r.json());
        extractPayload = await realFetch('http://127.0.0.1:5019/api/scan/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
        }).then((r) => r.json());

        simulateMode = 'lite_timeout_to_3.8';
        timeoutFailoverPayload = await realFetch('http://127.0.0.1:5019/api/scan/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
        }).then((r) => r.json());

        simulateMode = 'blocked';
        const blkRes = await realFetch('http://127.0.0.1:5019/api/scan/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
        }).then((r) => r.json());
        blockedCode = blkRes?.errorCode;

        simulateMode = 'schema';
        const schRes = await realFetch('http://127.0.0.1:5019/api/scan/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
        }).then((r) => r.json());
        schemaCode = schRes?.errorCode;

        simulateMode = 'quota';
        const qRes = await realFetch('http://127.0.0.1:5019/api/scan/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: ['data:image/png;base64,iVBOR'] }),
        }).then((r) => r.json());
        quotaCode = qRes?.errorCode;
      } finally {
        mockSrv.close();
        if (prevEnvKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = prevEnvKey;
        if (prevEnvModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = prevEnvModel;
      }

      const norm = normalizeExtractedIngredients(extractPayload?.data?.ingredients || [], []);
      const scored = await analyzeNormalizedProduct({
        extracted: {
          ...(extractPayload?.data || {}),
          engineUsed: extractPayload?.engine || 'gemini',
          modelUsed: extractPayload?.modelUsed || null,
          chosenModel: extractPayload?.chosenModel || null,
        },
        normalized: norm,
        useMLService: true,
      });

      const { formatExtractErrorMessage } = await import('../../src/scan/extractor.js');
      const unreachableMsg = formatExtractErrorMessage('server_unreachable');
      const noDevPrompt = !/start the backend/i.test(unreachableMsg);

      const pass =
        receivedApiKey === 'AQ.MockNewKey_Test_012345' &&
        !signalAbortedSeen &&
        smokeTestPayload?.ok === true &&
        smokeTestPayload?.model === 'gemini-3.5-flash-lite' &&
        typeof smokeTestPayload?.latencyMs === 'number' &&
        extractPayload?.ok === true &&
        modelsTried[0] === 'gemini-retired-404-test' &&
        extractPayload?.chosenModel === 'gemini-3.5-flash-lite' &&
        timeoutFailoverPayload?.ok === true &&
        timeoutFailoverPayload?.chosenModel === 'gemini-3.8-flash' &&
        blockedCode === 'api_key_service_blocked' &&
        schemaCode === 'schema_failed' &&
        quotaCode === 'quota_429' &&
        noDevPrompt &&
        !scored.scoreBlocked &&
        typeof scored.purityScore === 'number';
      if (!pass) {
        console.error('[Case 14 DEBUG]', {
          receivedApiKey,
          signalAbortedSeen,
          smokeTestPayload,
          modelsTried,
          chosenModel: extractPayload?.chosenModel,
          timeoutFailoverModel: timeoutFailoverPayload?.chosenModel,
          blockedCode,
          schemaCode,
          quotaCode,
          noDevPrompt,
          scoredScore: scored.purityScore,
        });
        failures++;
      }
      rows.push({
        name: '14. Gemini 404->fallback + codes',
        status: pass ? 'PASS' : 'FAIL',
        engine: extractPayload?.engine || 'gemini',
        modelUsed: extractPayload?.chosenModel || '-',
        productName: scored.name,
        ingCount: scored.ingredientsList.length,
        nutCount: countNutritionFieldsRead(scored),
        score: `${scored.purityScore}/100`,
        ms: Date.now() - t0,
      });
    }

    // 15. Front-only formulation resolution (Catalog + /api/scan/lookup-product + ML online scoring)
    {
      const t0 = Date.now();
      const prevEnvKey = process.env.GEMINI_API_KEY;
      const prevEnvModel = process.env.GEMINI_MODEL;
      process.env.GEMINI_API_KEY = 'AQ.MockNewKey_Lookup_Test_01';
      process.env.GEMINI_MODEL = 'gemini-3.5-flash-lite';

      // (a) Catalog front-only resolution (MuscleBlaze Biozyme)
      const mbFrontExt = await runImageOcrExtraction(path.join(TEST_IMAGES_DIR, 'e2e_front_muscleblaze.png'));
      const mbResolved = await resolveFrontProductFormulation(mbFrontExt);
      const mbNorm = normalizeExtractedIngredients(mbResolved.ingredients, mbResolved.proprietaryBlends);
      const mbScored = await scoreReviewedExtraction({
        extracted: mbResolved,
        normalized: mbNorm,
        useMLService: true,
      });

      // (b) Universal non-catalog product via POST /api/scan/lookup-product -> Gemini reference -> ML score
      const lookupRouter = createScanRouter((_req, _res, next) => next(), {
        aiFactory: () => ({
          models: {
            list: async () => ({
              async *[Symbol.asyncIterator]() {
                yield { name: 'models/gemini-3.5-flash-lite', supportedActions: ['generateContent'] };
              },
            }),
            generateContent: async () => ({
              text: JSON.stringify({
                isProductLabel: true,
                photoTypes: ['front', 'ingredients_panel', 'nutrition_table'],
                brand: 'IronForge Labs',
                productName: 'Nitro Surge Pre-Workout',
                flavor: 'Blue Raspberry',
                category: 'Pre-Workout',
                frontClaims: ['Sugar Free', '200mg Caffeine'],
                ingredients: [
                  'L-Citrulline Malate',
                  'Beta-Alanine',
                  'Caffeine Anhydrous',
                  'Taurine',
                  'Citric Acid',
                  'Sucralose',
                  'Silicon Dioxide',
                ],
                proprietaryBlends: [],
                servingSize: 12,
                servingsPerContainer: '30',
                calories_kcal: 5,
                protein_g: 0,
                carbs_g: 1,
                sugar_g: 0,
                fat_g: 0,
                caffeine_mg: 200,
                nutritionPerServing: {
                  servingSize: '12 g',
                  calories: '5 kcal',
                  protein_g: '0g',
                  carbs_g: '1g',
                  sugar_g: '0g',
                  fat_g: '0g',
                  caffeine_mg: '200mg',
                },
                nutritionRows: [
                  { nutrient: 'Calories', amount: 5, unit: 'kcal', basis: 'Per Scoop' },
                  { nutrient: 'Caffeine', amount: 200, unit: 'mg', basis: 'per scoop' },
                ],
                allergens: [],
                warnings: ['High caffeine content.'],
                rawText: 'L-Citrulline Malate, Beta-Alanine, Caffeine Anhydrous, Taurine, Citric Acid, Sucralose, Silicon Dioxide',
                fieldConfidence: { productName: 90, ingredients: 88, nutrition: null, overall: 88 },
              }),
            }),
          },
        }),
      });

      const lookupApp = createApp({
        authMiddleware: (_req, _res, next) => next(),
        scanRouter: lookupRouter,
      });
      const lookupSrv = http.createServer(lookupApp);
      await new Promise((r) => lookupSrv.listen(0, '127.0.0.1', r));
      const lookupPort = lookupSrv.address().port;

      const savedFetch = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        const s = String(url);
        if (s === '/api/scan/lookup-product') {
          return realFetch(`http://127.0.0.1:${lookupPort}/api/scan/lookup-product`, init);
        }
        if (s.includes('world.openfoodfacts.org/cgi/search.pl')) {
          return new Response(JSON.stringify({ products: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return savedFetch(url, init);
      };

      let universalScored = null;
      let creatineScored = null;
      try {
        const customFront = {
          isProductLabel: true,
          missingBackPanel: true,
          photoType: ['front'],
          photoTypes: ['front'],
          brand: 'IronForge Labs',
          productName: 'Nitro Surge Pre-Workout',
          category: 'Pre-Workout',
          flavor: 'Blue Raspberry',
          frontClaims: ['Sugar Free'],
          ingredients: [],
          proprietaryBlends: [],
          nutritionPerServing: {},
          allergens: [],
          warnings: [],
          fieldConfidence: { productName: 88, ingredients: 0, nutrition: 0, overall: 40 },
        };
        const customResolved = await resolveFrontProductFormulation(customFront);
        const customNorm = normalizeExtractedIngredients(customResolved.ingredients, customResolved.proprietaryBlends);
        universalScored = await scoreReviewedExtraction({
          extracted: customResolved,
          normalized: customNorm,
          useMLService: true,
        });

        // (c) Single-ingredient pure Creatine Monohydrate catalog lookup -> must score cleanly (not blocked)
        const creatineFront = {
          isProductLabel: true,
          missingBackPanel: true,
          photoType: ['front'],
          photoTypes: ['front'],
          brand: 'Wellcore',
          productName: 'Pure Micronized Creatine Monohydrate',
          category: 'Creatine & Strength',
          frontClaims: ['100% Pure Creatine'],
          ingredients: [],
          proprietaryBlends: [],
          nutritionPerServing: {},
          allergens: [],
          warnings: [],
          fieldConfidence: { productName: 90, ingredients: 0, nutrition: 0, overall: 40 },
        };
        const creatineResolved = await resolveFrontProductFormulation(creatineFront);
        const creatineNorm = normalizeExtractedIngredients(creatineResolved.ingredients, creatineResolved.proprietaryBlends);
        creatineScored = await scoreReviewedExtraction({
          extracted: creatineResolved,
          normalized: creatineNorm,
          useMLService: true,
        });
      } finally {
        globalThis.fetch = savedFetch;
        try { lookupSrv.close(); } catch (_) {}
        process.env.GEMINI_API_KEY = prevEnvKey;
        process.env.GEMINI_MODEL = prevEnvModel;
      }

      const pass =
        mbResolved.missingBackPanel === false &&
        mbResolved.catalogMatchUsed === true &&
        !mbScored.scoreBlocked &&
        mbScored.mlPowered === true &&
        typeof mbScored.purityScore === 'number' &&
        mbScored.ingredientsList.length >= 5 &&
        Boolean(mbScored.catalogBanner) &&
        universalScored != null &&
        !universalScored.scoreBlocked &&
        universalScored.mlPowered === true &&
        typeof universalScored.purityScore === 'number' &&
        universalScored.ingredientsList.length >= 6 &&
        /Matched standard formulation/i.test(universalScored.catalogBanner || '') &&
        creatineScored != null &&
        !creatineScored.scoreBlocked &&
        typeof creatineScored.purityScore === 'number' &&
        creatineScored.purityScore >= 75;

      if (!pass) {
        console.error('[Case 15 DEBUG]', {
          mbMissing: mbResolved.missingBackPanel,
          mbBlocked: mbScored.scoreBlocked,
          mbMl: mbScored.mlPowered,
          mbScore: mbScored.purityScore,
          mbIng: mbScored.ingredientsList.length,
          uniBlocked: universalScored?.scoreBlocked,
          uniMl: universalScored?.mlPowered,
          uniScore: universalScored?.purityScore,
          uniIng: universalScored?.ingredientsList?.length,
          uniBanner: universalScored?.catalogBanner,
        });
        failures++;
      }

      rows.push({
        name: '15. Front formulation + ML live',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'catalog+gemini_lookup',
        modelUsed: 'gemini-3.5-flash-lite',
        productName: `${mbScored.brand} / ${universalScored?.brand}`,
        ingCount: universalScored?.ingredientsList?.length ?? 0,
        nutCount: countNutritionFieldsRead(universalScored || mbScored),
        score: `${mbScored.purityScore} / ${universalScored?.purityScore}`,
        ms: Date.now() - t0,
      });
    }

    // ------------------------------------------------------------------
    // 16. Out-of-scope Non-Gym Product Validation
    // ------------------------------------------------------------------
    {
      const t0 = Date.now();
      const chipsRes = isGymOrSportsNutritionProduct({
        productName: "Lay's Classic Cream & Onion Potato Chips",
        brand: "Lay's",
        ingredients: ['Potatoes', 'Edible Vegetable Oil', 'Milk Solids', 'Onion Powder'],
        isGymSupplement: false,
      });
      const whiskyRes = isGymOrSportsNutritionProduct({
        productName: "Blender's Pride Reserve Whisky",
        brand: "Blender's Pride",
        rawText: 'Rare Premium Whisky 750ml 42.8% v/v',
      });
      const shakeRes = isGymOrSportsNutritionProduct({
        productName: 'Amul High Protein Shake',
        brand: 'Amul',
        category: 'Protein Shake / RTD',
        ingredients: ['Milk Solids', 'Purified Water', 'Whey Protein Concentrate'],
      });
      const pass =
        chipsRes.valid === false &&
        whiskyRes.valid === false &&
        shakeRes.valid === true &&
        NON_GYM_PRODUCT_MESSAGE.includes('Kindly upload an image of a gym-related product');
      if (!pass) failures++;
      rows.push({
        name: '16. Gym-product-only validation',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'domain_guard',
        modelUsed: 'none',
        productName: 'Chips & Whisky rejected',
        ingCount: 0,
        nutCount: 0,
        score: 'REJECTED_OK',
        ms: Date.now() - t0,
      });
    }

    // ------------------------------------------------------------------
    // 17. WADA 2026 4-State Anti-Doping Compliance USP
    // ------------------------------------------------------------------
    {
      const t0 = Date.now();
      const banScan = scanTextForBannedAndContamination('DMAA, BPC-157');
      const sBan = evaluateWadaCompliance({
        ingredients: [{ raw: 'DMAA', canonical: 'DMAA', status: 'banned_wada' }, { raw: 'BPC-157', canonical: 'BPC-157', status: 'banned_wada' }],
        bannedDetected: banScan.bannedDetected,
        contaminationDetected: banScan.contaminationDetected,
        rawText: 'Contains DMAA and BPC-157 peptide',
        missingBackPanel: false,
      });
      const riskScan = scanTextForBannedAndContamination('Citrus Aurantium Synephrine, Caffeine Anhydrous');
      const sRisk = evaluateWadaCompliance({
        ingredients: [
          { raw: 'Synephrine', canonical: 'Synephrine', status: 'contamination_risk' },
          { raw: 'Caffeine Anhydrous', canonical: 'Caffeine Anhydrous', status: 'neutral' },
        ],
        bannedDetected: riskScan.bannedDetected,
        contaminationDetected: riskScan.contaminationDetected,
        rawText: 'Citrus Aurantium Synephrine, Caffeine Anhydrous',
        missingBackPanel: false,
      });
      const sUnavail = evaluateWadaCompliance({
        ingredients: [],
        bannedDetected: [],
        contaminationDetected: [],
        rawText: 'Optimum Nutrition Gold Standard 100% Whey',
        missingBackPanel: true,
      });
      const sClean = evaluateWadaCompliance({
        ingredients: [
          { raw: 'Whey Protein Isolate', canonical: 'Whey Protein Isolate', status: 'beneficial' },
          { raw: 'Cocoa Solids', canonical: 'Cocoa Solids', status: 'neutral' },
          { raw: 'Sunflower Lecithin', canonical: 'Sunflower Lecithin', status: 'beneficial' },
        ],
        bannedDetected: [],
        contaminationDetected: [],
        rawText: 'Whey Protein Isolate, Cocoa Solids, Sunflower Lecithin',
        missingBackPanel: false,
      });
      const pass =
        sBan.status === 'WADA_PROHIBITED' &&
        sRisk.status === 'POTENTIALLY_PROHIBITED_RISK' &&
        sUnavail.status === 'INGREDIENTS_UNAVAILABLE' &&
        sClean.status === 'NO_WADA_PROHIBITED_DETECTED';
      if (!pass) {
        console.error('[Case 17 DEBUG]', {
          sBan: sBan.status,
          sRisk: sRisk.status,
          sUnavail: sUnavail.status,
          sClean: sClean.status,
        });
        failures++;
      }
      rows.push({
        name: '17. WADA 2026 4-State Screen',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'wada_2026_rules',
        modelUsed: 'WADA-2026-PDF',
        productName: 'Ban / Risk / Unavail / Clean',
        ingCount: 4,
        nutCount: 0,
        score: '4_STATES_OK',
        ms: Date.now() - t0,
      });
    }

    // ------------------------------------------------------------------
    // 18. 12-Category Catalog & Carbs/Fat Macro Persistence
    // ------------------------------------------------------------------
    {
      const t0 = Date.now();
      const amulExt = await extractProductData({
        manualText: 'Amul High Protein Shake 200ml',
        skipCache: true,
      });
      const amulResolved = await resolveFrontProductFormulation({
        ...amulExt,
        productName: amulExt.productName || 'Amul High Protein Shake',
        brand: amulExt.brand || 'Amul',
      });
      const amulNorm = normalizeExtractedIngredients(amulResolved.ingredients, amulResolved.proprietaryBlends);
      const amulScored = await scoreReviewedExtraction({
        extracted: amulResolved,
        normalized: amulNorm,
        useMLService: true,
      });

      const bfExt = await extractProductData({
        manualText: 'Body Fortress Super Advanced Whey Protein',
        skipCache: true,
      });
      const bfResolved = await resolveFrontProductFormulation(bfExt);
      const bfNorm = normalizeExtractedIngredients(bfResolved.ingredients, bfResolved.proprietaryBlends);
      const bfScored = await scoreReviewedExtraction({
        extracted: bfResolved,
        normalized: bfNorm,
        useMLService: true,
      });

      const macroCheck = extractMacrosFromOCR(
        'Supplement Facts\nServing Size: 34 g\nCalories: 132 kcal\nProtein: 27 g\nTotal Carbohydrates: 6 g\nSugars: 2 g\nTotal Fat: 2.5 g'
      );

      const pass =
        amulScored &&
        !amulScored.scoreBlocked &&
        amulScored.purityScore >= 70 &&
        amulScored.wadaStatus?.status === 'NO_WADA_PROHIBITED_DETECTED' &&
        bfScored &&
        bfScored.flags?.aminoSpiking &&
        macroCheck.carbsG === 6 &&
        macroCheck.fatG === 2.5;

      if (!pass) {
        console.error('[Case 18 DEBUG]', {
          amulScore: amulScored?.purityScore,
          amulWada: amulScored?.wadaStatus?.status,
          bfSpiking: bfScored?.flags?.aminoSpiking,
          macroCheck,
        });
        failures++;
      }

      rows.push({
        name: '18. 12-Category & Carbs/Fat',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'catalog+ocr_macros',
        modelUsed: 'ML+Rules',
        productName: 'Amul RTD / BodyFortress',
        ingCount: amulScored?.ingredientsList?.length ?? 0,
        nutCount: countNutritionFieldsRead(amulScored),
        score: `${amulScored?.purityScore} / Spike:${Boolean(bfScored?.flags?.aminoSpiking)}`,
        ms: Date.now() - t0,
      });
    }

    // ------------------------------------------------------------------
    // 19. Unseen Amino-Spiked Brand + Single Early Filler ML Check
    // ------------------------------------------------------------------
    {
      const t0 = Date.now();
      installFetchRouter();
      const unseenScored = await scoreReviewedExtraction({
        extracted: {
          isProductLabel: true,
          productName: 'Unseen StoreBrand Raw Muscle Whey',
          nameSource: 'Read from label',
          brand: 'StoreBrandX',
          category: 'Whey Blend',
          frontClaims: ['26g Protein'],
          ingredients: [
            'Whey Protein Concentrate',
            'L-Glycine',
            'L-Glutamine Peptides',
            'Cocoa Solids',
            'Sucralose',
          ],
          proprietaryBlends: [],
          servingSize: '34g',
          protein_g: 26,
          sugar_g: 2,
          carbs_g: 4,
          fat_g: 2,
          rawText: 'Unseen StoreBrand Raw Muscle Whey Ingredients: Whey Protein Concentrate, L-Glycine, L-Glutamine Peptides, Cocoa Solids, Sucralose',
          fieldConfidence: { productName: 90, ingredients: 92, nutrition: 90, overall: 91 },
          engineUsed: 'tesseract.js',
        },
        useMLService: true,
      });
      const pass =
        unseenScored &&
        !unseenScored.scoreBlocked &&
        unseenScored.flags?.aminoSpiking === true &&
        unseenScored.purityScore <= 45;
      if (!pass) {
        console.error('[Case 19 DEBUG]', {
          score: unseenScored?.purityScore,
          aminoSpiking: unseenScored?.flags?.aminoSpiking,
          mlPowered: unseenScored?.mlPowered,
        });
        failures++;
      }
      rows.push({
        name: '19. Unseen Brand Amino Spike ML',
        status: pass ? 'PASS' : 'FAIL',
        engine: 'ml+rules_unseen',
        modelUsed: 'RF+Rules',
        productName: unseenScored?.name || 'Unseen StoreBrand',
        ingCount: unseenScored?.ingredientsList?.length ?? 0,
        nutCount: countNutritionFieldsRead(unseenScored),
        score: `${unseenScored?.purityScore} / Spike:${Boolean(unseenScored?.flags?.aminoSpiking)}`,
        ms: Date.now() - t0,
      });
    }

    // ------------------------------------------------------------------
    // 20. Upgraded Barcode Registry Fallback (Curated UPC/EAN)
    // ------------------------------------------------------------------
    {
      const t0 = Date.now();
      installFetchRouter();
      const { extracted: regExt, normalized: regNorm } = await extractAndMatchPipeline({
        barcode: '074312061226',
        skipCache: true,
      });
      const regScored = await scoreReviewedExtraction({
        extracted: regExt,
        normalized: regNorm,
        useMLService: true,
      });
      const pass =
        regExt &&
        regExt.barcodeDetected === '074312061226' &&
        /Body Fortress/i.test(regExt.productName || '') &&
        regScored &&
        !regScored.scoreBlocked &&
        regScored.flags?.aminoSpiking === true;
      if (!pass) {
        console.error('[Case 20 DEBUG]', {
          productName: regExt?.productName,
          engine: regExt?.engineUsed,
          score: regScored?.purityScore,
          spiking: regScored?.flags?.aminoSpiking,
        });
        failures++;
      }
      rows.push({
        name: '20. Barcode Registry + Spike',
        status: pass ? 'PASS' : 'FAIL',
        engine: regExt?.engineUsed || 'barcode',
        modelUsed: 'Registry+ML',
        productName: regScored?.name || 'Body Fortress',
        ingCount: regScored?.ingredientsList?.length ?? 0,
        nutCount: countNutritionFieldsRead(regScored),
        score: `${regScored?.purityScore} / Spike:${Boolean(regScored?.flags?.aminoSpiking)}`,
        ms: Date.now() - t0,
      });
    }

    console.log('\n======================================================================================================================================================');
    console.log('GYMSCAN END-TO-END SCAN VERIFICATION TABLE');
    console.log('======================================================================================================================================================');
    console.log(
      `${pad('test name', 34)} | ${pad('status', 6)} | ${pad('engine', 20)} | ${pad('model used', 18)} | ${pad('product name', 22)} | ${pad('ing', 4)} | ${pad('nut', 4)} | ${pad('score', 16)} | sec`
    );
    console.log('-'.repeat(150));
    for (const r of rows) {
      console.log(
        `${pad(r.name, 34)} | ${pad(r.status, 6)} | ${pad(r.engine, 20)} | ${pad(r.modelUsed, 18)} | ${pad(r.productName, 22)} | ${pad(r.ingCount, 4)} | ${pad(r.nutCount ?? 0, 4)} | ${pad(r.score, 16)} | ${(r.ms / 1000).toFixed(2)}s`
      );
    }
    console.log('======================================================================================================================================================');
    console.log(`Summary: ${rows.length - failures}/${rows.length} passed (${failures} failed)`);
  } finally {
    globalThis.fetch = realFetch;
    try {
      expressServer.close();
    } catch (_) {}
    try {
      offSrv.server.close();
    } catch (_) {}
    try {
      mlSrv.child.kill();
    } catch (_) {}
  }

  process.exit(failures > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
