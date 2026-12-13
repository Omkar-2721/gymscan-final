/**
 * Step 3 Fidelity Verification:
 * Runs real scans on:
 *   1. Back panel with ingredients & nutrition (test-images/01_whey_isolate.png)
 *   2. Front + Back merged (test-images/e2e_front_muscleblaze.png + test-images/01_whey_isolate.png)
 *   3. Front-only photo (test-images/e2e_front_muscleblaze.png)
 *   4. Blurry photo (test-images/e2e_blurry_photo.png)
 *
 * Verifies canonical normalizeResult() fidelity (what ResultPage renders) AND
 * generates PDFs to /tests/output/step3_*.pdf, inflating their PDF streams to prove
 * product name, ingredients, nutrition values, and score / "Not enough data" are inside.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { buildPreprocessedVariantsFromRGBA } from '../../src/utils/imagePreprocess.js';
import { recognizeWithVariants } from '../../src/utils/ocrEngine.js';
import { extractProductData, mergeFrontAndBackExtraction } from '../../src/scan/extractor.js';
import { normalizeExtractedIngredients } from '../../src/scan/normalizer.js';
import { analyzeNormalizedProduct } from '../../src/scan/analyzer.js';
import { normalizeResult } from '../../src/scan/resultSchema.js';
import { generateScanReportPdfBytes } from '../../src/utils/pdfReport.js';

const OUT_DIR = path.resolve('tests/output');
const TEST_IMAGES = path.resolve('test-images');

function encodePng(rgba, w, h) {
  const png = new PNG({ width: w, height: h });
  png.data = Buffer.from(rgba);
  return PNG.sync.write(png);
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

async function scanPng(pngPath) {
  const dec = PNG.sync.read(fs.readFileSync(pngPath));
  const prep = buildPreprocessedVariantsFromRGBA(
    new Uint8ClampedArray(dec.data),
    dec.width,
    dec.height
  );
  const ocrRes = await recognizeWithVariants(
    prep.variants.map((v) => ({ ...v, buffer: encodePng(v.rgba, prep.width, prep.height) })),
    { fastMode: true, imgWidth: prep.width, imgHeight: prep.height }
  );
  const rawText = (ocrRes?.text || '').trim();
  if (!rawText) {
    return {
      isProductLabel: false,
      photoTypes: ['other'],
      missingBackPanel: false,
      productName: null,
      nameSource: 'Unknown',
      brand: null,
      category: null,
      frontClaims: [],
      ingredients: [],
      proprietaryBlends: [],
      nutritionPerServing: null,
      rawText: '',
      engineUsed: 'tesseract.js',
      ocrMeta: { confidence: ocrRes?.confidence ?? 0 },
    };
  }
  return extractProductData({
    manualText: rawText,
    ocrLines: ocrRes?.lines || [],
    skipCache: true,
  });
}

function pad(s, n) {
  const str = String(s ?? '');
  return str.length >= n ? str.slice(0, n - 1) + '…' : str + ' '.repeat(n - str.length);
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const results = [];

  // 1. Back panel with ingredients & nutrition
  const backExt = await scanPng(path.join(TEST_IMAGES, '01_whey_isolate.png'));
  const backRes = normalizeResult(
    await analyzeNormalizedProduct({
      extracted: backExt,
      normalized: normalizeExtractedIngredients(backExt.ingredients, backExt.proprietaryBlends),
      useMLService: false,
    })
  );
  results.push({ label: '1. Back panel (ing + nut)', pdfFile: 'step3_01_back_panel.pdf', scan: backRes });

  // 2. Front + Back merged
  const frontExt = await scanPng(path.join(TEST_IMAGES, 'e2e_front_muscleblaze.png'));
  const frontAnalyzed = await analyzeNormalizedProduct({
    extracted: frontExt,
    normalized: normalizeExtractedIngredients(frontExt.ingredients, frontExt.proprietaryBlends),
    useMLService: false,
  });
  const mergedExt = mergeFrontAndBackExtraction(frontAnalyzed, backExt);
  const mergedRes = normalizeResult(
    await analyzeNormalizedProduct({
      extracted: mergedExt,
      normalized: normalizeExtractedIngredients(mergedExt.ingredients, mergedExt.proprietaryBlends),
      useMLService: false,
    })
  );
  results.push({ label: '2. Front + Back merged', pdfFile: 'step3_02_front_plus_back.pdf', scan: mergedRes });

  // 3. Front-only photo
  const frontOnlyRes = normalizeResult(frontAnalyzed);
  results.push({ label: '3. Front-only photo', pdfFile: 'step3_03_front_only.pdf', scan: frontOnlyRes });

  // 4. Blurry photo
  const blurryExt = await scanPng(path.join(TEST_IMAGES, 'e2e_blurry_photo.png'));
  const blurryRes = normalizeResult(
    await analyzeNormalizedProduct({
      extracted: blurryExt,
      normalized: normalizeExtractedIngredients(blurryExt.ingredients, blurryExt.proprietaryBlends),
      useMLService: false,
    })
  );
  results.push({ label: '4. Blurry photo', pdfFile: 'step3_04_blurry_photo.pdf', scan: blurryRes });

  // 5. Partial blocked label (score blocked, yet Carbs/Fat/Claims/Profile/Spiking MUST all render & export)
  const partialExt = await extractProductData({
    userTypedProductName: 'Nitro Mass 3000 Chocolate',
    manualText:
      'Sugar Free 24g Protein\nSupplement Facts\nServing Size: 35g\nCalories: 140 kcal\nProtein: 24g\nTotal Carbohydrates: 6g\nSugars: 2g\nTotal Fat: 1.5g\nIngredients: Whey Protein Isolate, Glycine, WeirdUnrecognizedTokenA, WeirdUnrecognizedTokenB.',
    skipCache: true,
  });
  const partialRes = normalizeResult(
    await analyzeNormalizedProduct({
      extracted: partialExt,
      normalized: normalizeExtractedIngredients(partialExt.ingredients, partialExt.proprietaryBlends),
      healthProfile: { vegan: true, diabetic: true },
      useMLService: false,
    })
  );
  assert.equal(partialRes.scoreBlocked, true);
  assert.equal(partialRes.isPartialResult, true);
  assert.equal(partialRes.carbs, '6g');
  assert.equal(partialRes.fat, '1.5g');
  assert.ok(partialRes.claimChecks.length > 0, 'Partial result must preserve claimChecks');
  assert.ok(partialRes.personalizationAlerts.length > 0, 'Partial result must preserve health profile alerts');
  results.push({ label: '5. Partial blocked + macros', pdfFile: 'step3_05_partial_blocked.pdf', scan: partialRes });

  console.log('\n==============================================================================================================================');
  console.log('STEP 3 VERIFICATION: RESULT PAGE SCHEMA & PDF CONTENT FIDELITY');
  console.log('==============================================================================================================================');
  console.log(
    `${pad('Scan Case', 26)} | ${pad('Extracted Name', 30)} | ${pad('Ing', 4)} | ${pad('Nutrition Found', 26)} | ${pad('Score / Status', 17)} | Result & PDF Match`
  );
  console.log('-'.repeat(126));

  let failures = 0;
  for (const item of results) {
    const s = item.scan;
    const pdfBytes = await generateScanReportPdfBytes(s);
    const outPath = path.join(OUT_DIR, item.pdfFile);
    fs.writeFileSync(outPath, pdfBytes);

    const pdfText = inflatePdfStrings(pdfBytes);
    const nutFound = [];
    if (s.servingSize !== 'Unknown') nutFound.push(`Srv:${s.servingSize}`);
    if (s.calories !== 'Unknown') nutFound.push(s.calories);
    if (s.claimedProtein !== 'Unknown') nutFound.push(`P:${s.claimedProtein}`);
    if (s.carbs !== 'Unknown') nutFound.push(`C:${s.carbs}`);
    if (s.sugar !== 'Unknown') nutFound.push(`Sug:${s.sugar}`);
    if (s.fat !== 'Unknown') nutFound.push(`F:${s.fat}`);
    if (s.caffeine !== 'Unknown') nutFound.push(`Caf:${s.caffeine}`);

    const nameToken = s.name.split(/\s+/)[0];
    const hasNameInPdf = pdfText.toLowerCase().includes(nameToken.toLowerCase());
    const hasFirstIngInPdf =
      s.ingredientsList.length === 0 ||
      pdfText.toLowerCase().includes(s.ingredientsList[0].name.split(/\s+/)[0].toLowerCase());
    const hasNutritionInPdf =
      nutFound.length === 0 ||
      (s.claimedProtein === 'Unknown' || pdfText.includes(s.claimedProtein));
    const hasScoreOrBlockedInPdf = s.scoreBlocked
      ? /Not enough data|NOT ENOUGH/i.test(pdfText)
      : pdfText.includes(String(s.purityScore));

    // Also assert empty stacking noise is NOT present when 0 ingredients were scanned
    const noBogusStackingWhenZero =
      s.ingredientsList.length > 0 || !pdfText.includes('No multi-ingredient stacking risks detected');

    const ok =
      pdfBytes.length > 4000 &&
      hasNameInPdf &&
      hasFirstIngInPdf &&
      hasNutritionInPdf &&
      hasScoreOrBlockedInPdf &&
      noBogusStackingWhenZero;

    if (!ok) failures++;

    console.log(
      `${pad(item.label, 26)} | ${pad(s.name, 30)} | ${pad(s.ingredientsList.length, 4)} | ${pad(nutFound.join(', ') || 'None (Unknown)', 26)} | ${pad(s.scoreBlocked ? 'Not enough data' : `${s.purityScore}/100`, 17)} | ${ok ? 'YES (UI+PDF Match)' : 'FAIL'}`
    );
    console.log(`   -> Saved ${item.pdfFile} (${pdfBytes.length} bytes) | Sample PDF tokens verified: name=${hasNameInPdf}, ing=${hasFirstIngInPdf}, nut=${hasNutritionInPdf}, status=${hasScoreOrBlockedInPdf}`);
  }
  console.log('==============================================================================================================================');
  console.log(`Fidelity Summary: ${results.length - failures}/${results.length} passed (${failures} failed)`);

  assert.equal(failures, 0);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
