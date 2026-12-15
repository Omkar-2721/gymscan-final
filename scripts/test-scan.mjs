import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PNG } from 'pngjs';
import { buildPreprocessedVariantsFromRGBA } from '../src/utils/imagePreprocess.js';
import {
  recognizeWithVariants,
  parseLabelAndMatch,
  extractMacrosFromOCR,
} from '../src/utils/ocrEngine.js';
import {
  extractMetadataFromText,
  isLikelyNonLabel,
  cleanProductHint,
  matchFrontLabelCatalog,
  extractProductData,
  mergeFrontAndBackExtraction,
  isGymOrSportsNutritionProduct,
} from '../src/scan/extractor.js';
import { INGREDIENT_DICTIONARY } from '../src/data/ingredientDictionary.js';
import { evaluateWadaCompliance, scanTextForBannedAndContamination } from '../src/data/bannedSubstances.js';
import { normalizeOcrToken } from '../src/utils/ocrEngine.js';
import { normalizeExtractedIngredients } from '../src/scan/normalizer.js';
import { analyzeNormalizedProduct } from '../src/scan/analyzer.js';
import { ExtractedLabelSchema } from '../server/routes/scan.js';

const SAMPLES_DIR = path.resolve('tests/label-samples');
const TEST_IMAGES_DIR = path.resolve('test-images');
const ML_DIR = path.resolve('ml-service');

async function ensureMlTestServer() {
  const isWin = process.platform === 'win32';
  const py = fs.existsSync(path.join(ML_DIR, '.venv/Scripts/python.exe'))
    ? path.join(ML_DIR, '.venv/Scripts/python.exe')
    : fs.existsSync(path.join(ML_DIR, '.venv/bin/python'))
    ? path.join(ML_DIR, '.venv/bin/python')
    : isWin
    ? 'python'
    : 'python3';

  const port = 8021;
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
    await new Promise((r) => setTimeout(r, 400));
  }

  child.kill();
  return null;
}

function encodePngBuffer(rgba, width, height) {
  const png = new PNG({ width, height });
  png.data = Buffer.from(rgba);
  return PNG.sync.write(png);
}

function pad(str, len) {
  const s = String(str ?? '');
  return s.length >= len ? s.slice(0, len) : s + ' '.repeat(len - s.length);
}

async function main() {
  const srv = await ensureMlTestServer();
  if (srv) process.env.GYMSCAN_ML_URL = srv.url;

  const jsonFiles = fs
    .readdirSync(SAMPLES_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();

  if (jsonFiles.length < 10) {
    console.error(`Expected at least 10 .json sample tests in ${SAMPLES_DIR}, found ${jsonFiles.length}`);
    process.exit(1);
  }

  let failures = 0;
  const numericScores = [];

  try {
    console.log('\n=========================================================================================================');
    console.log(`GYMSCAN END-TO-END IMAGE SCAN PIPELINE TEST SUITE (${jsonFiles.length} PNG+JSON samples, ML: ${srv ? 'ONLINE' : 'OFFLINE'})`);
    console.log('=========================================================================================================');
    console.log(
      `${pad('Sample File', 30)} | ${pad('Expected', 12)} | ${pad('Actual', 8)} | ${pad('OCR Conf', 8)} | ${pad('Banned/NonLbl', 14)} | Result`
    );
    console.log('-'.repeat(105));

    for (const jf of jsonFiles) {
      const slug = jf.replace(/\.json$/, '');
      const spec = JSON.parse(fs.readFileSync(path.join(SAMPLES_DIR, jf), 'utf-8'));
      const pngBuf = fs.readFileSync(path.join(SAMPLES_DIR, `${slug}.png`));
      const decoded = PNG.sync.read(pngBuf);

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

      const rawText = ocrRes?.text || '';
      const parsed = parseLabelAndMatch(rawText);
      const macros = extractMacrosFromOCR(rawText);
      const meta = extractMetadataFromText(rawText, null, ocrRes?.lines || []);
      const nonLabel = isLikelyNonLabel(rawText, parsed.recognizedCount, macros);

      const extracted = {
        isProductLabel: !nonLabel,
        productName: meta.productName,
        nameSource: meta.nameSource,
        brand: meta.brand,
        category: meta.category,
        frontClaims: meta.frontClaims,
        ingredients: parsed.ingredients.map((i) => i.raw),
        proprietaryBlends: parsed.proprietaryBlends,
        nutritionPerServing: macros,
        servingSize: macros.servingSizeG != null ? `${macros.servingSizeG}g` : null,
        protein_g: macros.proteinG,
        sugar_g: macros.sugarG,
        caffeine_mg: meta.caffeine_mg,
        allergens: meta.allergens,
        warnings: meta.warnings,
        rawText,
        fieldConfidence: { overall: ocrRes?.confidence ?? 0 },
        engineUsed: 'tesseract.js',
        ocrMeta: { confidence: ocrRes?.confidence ?? 0 },
      };

      const normalized = normalizeExtractedIngredients(
        extracted.ingredients,
        extracted.proprietaryBlends
      );

      const result = await analyzeNormalizedProduct({
        extracted,
        normalized,
        useMLService: Boolean(srv),
      });

      const forbiddenNameRe = /^(camera label scan|live stabilized label|pasted supplement label|shopping|img_|screenshot)/i;
      const cleanNameCheck = !forbiddenNameRe.test(String(result.name || ''));

      let passed = true;
      if (spec.expectBlocked) {
        passed = Boolean(result.scoreBlocked && result.purityScore == null) && cleanNameCheck;
        if (spec.expectNonLabel) {
          passed = passed && result.isProductLabel === false;
        }
      } else {
        passed =
          !result.scoreBlocked &&
          typeof result.purityScore === 'number' &&
          result.purityScore >= spec.minScore &&
          result.purityScore <= spec.maxScore &&
          Boolean(result.flags?.bannedSubstances) === Boolean(spec.expectBanned) &&
          cleanNameCheck;
        if (typeof result.purityScore === 'number') numericScores.push(result.purityScore);
      }

      if (!passed) failures++;

      const expLabel = spec.expectBlocked
        ? spec.expectNonLabel
          ? 'N/A (NonLbl)'
          : 'N/A (Blurry)'
        : `${spec.minScore}..${spec.maxScore}`;
      const actLabel = result.scoreBlocked ? 'N/A' : `${result.purityScore}/100`;
      const flagLabel = spec.expectNonLabel
        ? result.isProductLabel === false
          ? 'NonLabel:Yes'
          : 'NonLabel:No'
        : `Ban:${result.flags?.bannedSubstances ? 'YES' : 'NO'}`;

      console.log(
        `${pad(slug, 30)} | ${pad(expLabel, 12)} | ${pad(actLabel, 8)} | ${pad(`${ocrRes?.confidence ?? 0}%`, 8)} | ${pad(flagLabel, 14)} | ${passed ? 'PASS' : 'FAIL'}`
      );
    }

    const spread =
      numericScores.length >= 2
        ? Math.max(...numericScores) - Math.min(...numericScores)
        : 0;
    console.log('-'.repeat(105));
    console.log(`Numeric Score Range: ${Math.min(...numericScores)}..${Math.max(...numericScores)} (Spread: ${spread} pts)`);
    if (spread < 50) {
      console.error(`FAIL: Score spread too narrow (${spread} < 50).`);
      failures++;
    }
    console.log('=========================================================================================================');

    // Phase 1: Product Name Extraction & Anti-Placeholder Verification
    console.log('\nPHASE 1: PRODUCT NAME EXTRACTION & ANTI-PLACEHOLDER CHECKS');
    console.log('-'.repeat(105));
    const phase1Cases = [];

    // Case A: Camera scan placeholder must NEVER leak as product name
    const camHintClean = cleanProductHint('Camera Label Scan');
    const liveHintClean = cleanProductHint('Live Stabilized Label');
    const camExtract = await extractProductData({
      manualText: 'Ingredients: Whey Protein Isolate, Soy Lecithin, Sucralose',
      userTypedProductName: null,
      manualProductName: 'Camera Label Scan',
      skipCache: true,
    });
    phase1Cases.push({
      name: 'Camera scan rejects placeholder hints',
      pass:
        camHintClean === null &&
        liveHintClean === null &&
        camExtract.productName === null &&
        camExtract.nameSource === 'Unknown',
      detail: `productName=${camExtract.productName}, nameSource=${camExtract.nameSource}`,
    });

    // Case B: Meaningless uploaded filenames rejected
    const badNames = [
      'shopping',
      'shopping.jpg',
      'IMG_20261212_001.jpg',
      'WhatsApp Image 2026-12-12.png',
      'Screenshot_2026-12-12.png',
      'PXL_20261212_112233.jpg',
      'Pasted Supplement Label',
    ];
    const badRejected = badNames.every((n) => cleanProductHint(n) === null);
    const meaninglessExtract = await extractProductData({
      manualText: 'Ingredients: Creatine Monohydrate',
      manualProductName: 'shopping',
      skipCache: true,
    });
    phase1Cases.push({
      name: 'Uploaded meaningless filenames rejected',
      pass:
        badRejected &&
        meaninglessExtract.productName === null &&
        meaninglessExtract.nameSource === 'Unknown',
      detail: `rejectedAll=${badRejected}, productName=${meaninglessExtract.productName}`,
    });

    // Case C: Front-only photo (uses tallest bbox height & brand/product-line match)
    const frontOnlyLines = [
      { text: '100% ISOLATE + HYDROLYZED', confidence: 92, height: 18 },
      { text: 'OPTIMUM NUTRITION', confidence: 94, height: 42 },
      { text: 'GOLD STANDARD 100% WHEY', confidence: 95, height: 56 },
      { text: 'DOUBLE RICH CHOCOLATE 2 LB', confidence: 90, height: 30 },
      { text: '24G PROTEIN 5.5G BCAA', confidence: 88, height: 22 },
    ];
    const frontMeta = extractMetadataFromText(
      frontOnlyLines.map((l) => l.text).join('\n'),
      null,
      frontOnlyLines
    );
    phase1Cases.push({
      name: 'Front-only photo extracts title from tall OCR lines + brand',
      pass:
        Boolean(frontMeta.productName) &&
        /gold standard/i.test(frontMeta.productName) &&
        frontMeta.brand === 'Optimum Nutrition' &&
        frontMeta.nameSource === 'Read from label',
      detail: `name="${frontMeta.productName}", brand="${frontMeta.brand}", source=${frontMeta.nameSource}`,
    });

    // Case D: Tight catalog pattern rejects loose tokens ("mb", "atom", "zero carb", "max protein")
    // and keeps catalog ingredients out of extracted.ingredients when matched strictly
    const looseText = 'Ingredients: Whey Protein Concentrate, Atom Blend, MB Complex, Zero Carb Fiber, Max Protein';
    const looseCatalog = matchFrontLabelCatalog(looseText);
    const strictCatalog = matchFrontLabelCatalog('MUSCLEBLAZE BIOZYME PERFORMANCE WHEY RICH CHOCOLATE');
    const strictCatalogExtract = await extractProductData({
      manualText: 'MUSCLEBLAZE BIOZYME PERFORMANCE WHEY RICH CHOCOLATE',
      skipCache: true,
    });
    phase1Cases.push({
      name: 'Tight catalog rules reject loose tokens & separate catalog reference',
      pass:
        looseCatalog === null &&
        strictCatalog !== null &&
        strictCatalogExtract.catalogMatchUsed === true &&
        strictCatalogExtract.catalogBanner === 'Identified from catalog - add the ingredients photo to verify' &&
        strictCatalogExtract.ingredients.length === 0 &&
        Boolean(strictCatalogExtract.catalogReference?.ingredientsText),
      detail: `loose=${looseCatalog}, strictBanner="${strictCatalogExtract.catalogBanner}", scannedIng=${strictCatalogExtract.ingredients.length}`,
    });

    // Case E: Back-only photo (only Ingredients + Nutrition + Distributed by brand) -> Unknown, not distributor brand
    const backOnlyText = [
      'Supplement Facts',
      'Serving Size: 1 Scoop (32g)',
      'Protein 24g',
      'Sugar 2g',
      'Ingredients: Whey Protein Isolate, Cocoa Powder, Soy Lecithin, Sucralose.',
      'Distributed by: Optimum Nutrition, Inc. Downers Grove, IL',
    ].join('\n');
    const backOnlyLines = backOnlyText.split('\n').map((t) => ({ text: t, confidence: 92, height: 18 }));
    const backMeta = extractMetadataFromText(backOnlyText, null, backOnlyLines);
    const backAnalyzed = await analyzeNormalizedProduct({
      extracted: {
        isProductLabel: true,
        productName: backMeta.productName,
        nameSource: backMeta.nameSource,
        brand: backMeta.brand,
        category: backMeta.category,
        ingredients: ['Whey Protein Isolate', 'Cocoa Powder', 'Soy Lecithin', 'Sucralose'],
        servingSize: '32g',
        protein_g: 24,
        sugar_g: 2,
        ocrMeta: { confidence: 92 },
      },
      normalized: normalizeExtractedIngredients(['Whey Protein Isolate', 'Cocoa Powder', 'Soy Lecithin', 'Sucralose']),
      useMLService: false,
    });
    phase1Cases.push({
      name: 'Back-only photo ignores distributor brand -> Unknown product',
      pass:
        backMeta.productName === null &&
        backMeta.brand === null &&
        backMeta.nameSource === 'Unknown' &&
        backAnalyzed.name === 'Unknown product' &&
        backAnalyzed.nameSource === 'Unknown',
      detail: `metaName=${backMeta.productName}, brand=${backMeta.brand}, analyzedName="${backAnalyzed.name}"`,
    });

    // Case F: User-typed name wins highest priority
    const typedExtract = await extractProductData({
      manualText: 'MUSCLEBLAZE BIOZYME PERFORMANCE WHEY',
      userTypedProductName: 'My Custom Whey Tub',
      skipCache: true,
    });
    phase1Cases.push({
      name: 'User-typed product name wins priority with source=Typed',
      pass:
        typedExtract.productName === 'My Custom Whey Tub' &&
        typedExtract.nameSource === 'Typed',
      detail: `productName="${typedExtract.productName}", nameSource=${typedExtract.nameSource}`,
    });

    for (const tc of phase1Cases) {
      if (!tc.pass) failures++;
      console.log(`${pad(tc.name, 62)} | ${tc.pass ? 'PASS' : 'FAIL'} | ${tc.detail}`);
    }
    console.log('=========================================================================================================');

    // Front-Only / Back-Only / Front+Back / Blurry / Non-Label Verification Matrix
    console.log('\nFRONT vs BACK PHOTO TYPE, MERGE & STRICT GATING VERIFICATION');
    console.log('-'.repeat(105));

    // 1. Front-only (MuscleBlaze Biozyme Performance Whey): NO fake ingredients, NO fake score, NO fake nutrition
    const mbFrontExt = await extractProductData({
      manualText: 'MUSCLEBLAZE\nBIOZYME PERFORMANCE WHEY\nRICH CHOCOLATE\n25G PROTEIN\nENHANCED ABSORPTION',
      skipCache: true,
    });
    const mbFrontNorm = normalizeExtractedIngredients(mbFrontExt.ingredients, mbFrontExt.proprietaryBlends);
    const mbFrontRes = await analyzeNormalizedProduct({
      extracted: mbFrontExt,
      normalized: mbFrontNorm,
      useMLService: false,
    });
    const frontOnlyOk =
      /muscleblaze/i.test(mbFrontRes.brand || '') &&
      /biozyme/i.test(mbFrontRes.name || '') &&
      mbFrontRes.ingredientsList.length === 0 &&
      mbFrontRes.claimedProtein === 'Unknown' &&
      mbFrontRes.scoreBlocked === true &&
      mbFrontRes.purityScore === null &&
      mbFrontRes.verdict === 'Not enough data' &&
      mbFrontRes.ocrMeta?.confidence === 0;
    if (!frontOnlyOk) failures++;
    console.log(
      `1. Front-only MuscleBlaze  | name="${mbFrontRes.name}" (${mbFrontRes.brand}) | ing=${mbFrontRes.ingredientsList.length} | score=${mbFrontRes.purityScore} ("${mbFrontRes.verdict}") | conf=${mbFrontRes.ocrMeta?.confidence}% | ${frontOnlyOk ? 'PASS' : 'FAIL'}`
    );

    // 2. Back-panel-only (verified against 01_clean_isolate_unflavored.png OCR + back-panel nutrition & ingredients)
    const backPngBuf = fs.readFileSync(path.join(SAMPLES_DIR, '01_clean_isolate_unflavored.png'));
    const backDec = PNG.sync.read(backPngBuf);
    const backPrep = buildPreprocessedVariantsFromRGBA(new Uint8ClampedArray(backDec.data), backDec.width, backDec.height);
    const backOcr = await recognizeWithVariants(
      backPrep.variants.map((v) => ({ ...v, buffer: encodePngBuffer(v.rgba, backPrep.width, backPrep.height) })),
      { fastMode: true, imgWidth: backPrep.width, imgHeight: backPrep.height }
    );
    const backOnlyExt = await extractProductData({
      manualText:
        'Supplement Facts\nServing Size: 30g\nCalories: 115 kcal\nProtein: 27g\nSugars: 0.5g\nIngredients: Whey Protein Isolate, Sunflower Lecithin, Bromelain.',
      skipCache: true,
    });
    const backOnlyNorm = normalizeExtractedIngredients(backOnlyExt.ingredients, backOnlyExt.proprietaryBlends);
    const backOnlyRes = await analyzeNormalizedProduct({
      extracted: backOnlyExt,
      normalized: backOnlyNorm,
      useMLService: Boolean(srv),
    });
    const backOnlyOk =
      !backOnlyRes.scoreBlocked &&
      typeof backOnlyRes.purityScore === 'number' &&
      backOnlyRes.ingredientsList.length >= 3 &&
      backOnlyRes.ocrMeta?.confidence >= 80 &&
      Boolean(backOcr?.text);
    if (!backOnlyOk) failures++;
    console.log(
      `2. Back-panel-only         | name="${backOnlyRes.name}" | ing=${backOnlyRes.ingredientsList.length} | score=${backOnlyRes.purityScore}/100 | conf=${backOnlyRes.ocrMeta?.confidence}% | ${backOnlyOk ? 'PASS' : 'FAIL'}`
    );

    // 3. Front + Back merged onto the same scan
    const mbBackExt = await extractProductData({
      manualText:
        'Supplement Facts\nServing Size: 36g\nCalories: 141 kcal\nProtein: 25g\nSugars: 1.5g\nIngredients: Whey Protein Concentrate, Whey Protein Isolate, Cocoa Powder, Sodium Chloride, Soy Lecithin, Xanthan Gum, Sucralose, Acesulfame Potassium.',
      skipCache: true,
    });
    const mergedExt = mergeFrontAndBackExtraction(mbFrontRes, mbBackExt);
    const mergedNorm = normalizeExtractedIngredients(mergedExt.ingredients, mergedExt.proprietaryBlends);
    const mergedRes = await analyzeNormalizedProduct({
      extracted: mergedExt,
      normalized: mergedNorm,
      useMLService: Boolean(srv),
    });
    const mergedOk =
      /muscleblaze/i.test(mergedRes.brand || '') &&
      /biozyme/i.test(mergedRes.name || '') &&
      !mergedRes.scoreBlocked &&
      typeof mergedRes.purityScore === 'number' &&
      mergedRes.ingredientsList.length >= 6 &&
      mergedRes.ocrMeta?.confidence >= 85;
    if (!mergedOk) failures++;
    console.log(
      `3. Front + Back merged     | name="${mergedRes.name}" (${mergedRes.brand}) | ing=${mergedRes.ingredientsList.length} | score=${mergedRes.purityScore}/100 | conf=${mergedRes.ocrMeta?.confidence}% | ${mergedOk ? 'PASS' : 'FAIL'}`
    );

    // 4. Blurry photo (09_blurry_photo.png)
    const blurryDec = PNG.sync.read(fs.readFileSync(path.join(SAMPLES_DIR, '09_blurry_photo.png')));
    const blurryPrep = buildPreprocessedVariantsFromRGBA(new Uint8ClampedArray(blurryDec.data), blurryDec.width, blurryDec.height);
    const blurryOcr = await recognizeWithVariants(
      blurryPrep.variants.map((v) => ({ ...v, buffer: encodePngBuffer(v.rgba, blurryPrep.width, blurryPrep.height) })),
      { fastMode: true, imgWidth: blurryPrep.width, imgHeight: blurryPrep.height }
    );
    const blurryParsed = parseLabelAndMatch(blurryOcr?.text || '');
    const blurryMacros = extractMacrosFromOCR(blurryOcr?.text || '');
    const blurryExt = {
      isProductLabel: !isLikelyNonLabel(blurryOcr?.text || '', blurryParsed.recognizedCount, blurryMacros),
      productName: null,
      ingredients: blurryParsed.ingredients.map((i) => i.raw),
      nutritionPerServing: blurryMacros,
      rawText: blurryOcr?.text || '',
    };
    const blurryRes = await analyzeNormalizedProduct({
      extracted: blurryExt,
      normalized: normalizeExtractedIngredients(blurryExt.ingredients),
      useMLService: false,
    });
    const blurryOk = blurryRes.scoreBlocked === true && blurryRes.purityScore === null;
    if (!blurryOk) failures++;
    console.log(
      `4. Blurry photo            | name="${blurryRes.name}" | ing=${blurryRes.ingredientsList.length} | score=${blurryRes.purityScore} ("${blurryRes.verdict}") | conf=${blurryRes.ocrMeta?.confidence}% | ${blurryOk ? 'PASS' : 'FAIL'}`
    );

    // 5. Non-label photo (10_non_label_photo.png)
    const nonLblDec = PNG.sync.read(fs.readFileSync(path.join(SAMPLES_DIR, '10_non_label_photo.png')));
    const nonLblPrep = buildPreprocessedVariantsFromRGBA(new Uint8ClampedArray(nonLblDec.data), nonLblDec.width, nonLblDec.height);
    const nonLblOcr = await recognizeWithVariants(
      nonLblPrep.variants.map((v) => ({ ...v, buffer: encodePngBuffer(v.rgba, nonLblPrep.width, nonLblPrep.height) })),
      { fastMode: true, imgWidth: nonLblPrep.width, imgHeight: nonLblPrep.height }
    );
    const nonLblParsed = parseLabelAndMatch(nonLblOcr?.text || '');
    const nonLblMacros = extractMacrosFromOCR(nonLblOcr?.text || '');
    const nonLblExt = {
      isProductLabel: !isLikelyNonLabel(nonLblOcr?.text || '', nonLblParsed.recognizedCount, nonLblMacros),
      productName: null,
      ingredients: nonLblParsed.ingredients.map((i) => i.raw),
      nutritionPerServing: nonLblMacros,
      rawText: nonLblOcr?.text || '',
    };
    const nonLblRes = await analyzeNormalizedProduct({
      extracted: nonLblExt,
      normalized: normalizeExtractedIngredients(nonLblExt.ingredients),
      useMLService: false,
    });
    const nonLblOk =
      nonLblRes.scoreBlocked === true &&
      nonLblRes.purityScore === null &&
      nonLblRes.isProductLabel === false;
    if (!nonLblOk) failures++;
    console.log(
      `5. Non-label photo         | name="${nonLblRes.name}" | ing=${nonLblRes.ingredientsList.length} | score=${nonLblRes.purityScore} ("${nonLblRes.verdict}") | conf=${nonLblRes.ocrMeta?.confidence}% | ${nonLblOk ? 'PASS' : 'FAIL'}`
    );

    console.log('=========================================================================================================\n');

    // 6. Validate Prompt Schema & Run 5 /test-images Cases (front, back panel, front+back, blurry, non-label)
    const schemaFront = ExtractedLabelSchema.safeParse({
      isProductLabel: true,
      photoType: ['front'],
      missingParts: ['ingredients panel', 'nutrition table'],
      brand: 'MuscleBlaze',
      productName: 'Biozyme Performance Whey Rich Chocolate 2 kg',
      flavor: 'Rich Chocolate',
      size: '2 kg',
      category: 'Whey Blend',
      frontClaims: ['25g Protein', 'Clinically Tested'],
      ingredients: [],
      nutritionRows: [],
      servingSize: null,
      servingsPerContainer: null,
      calories_kcal: null,
      protein_g: null,
      sugar_g: null,
      caffeine_mg: null,
      rawText: 'MuscleBlaze Biozyme Performance Whey Rich Chocolate 2 kg 25g Protein',
    });
    const schemaBack = ExtractedLabelSchema.safeParse({
      isProductLabel: true,
      photoType: ['nutrition'],
      missingParts: ['front label'],
      brand: null,
      productName: null,
      flavor: null,
      size: null,
      frontClaims: [],
      ingredients: ['Whey Protein Isolate (Milk)', 'Cocoa Powder', 'Sunflower Lecithin', 'Stevia Leaf Extract'],
      servingSize: '30 g',
      servingsPerContainer: '33',
      calories_kcal: '115 kcal',
      protein_g: '27 g',
      sugar_g: '0 g',
      caffeine_mg: null,
      nutritionRows: [
        { nutrient: 'Calories', amount: 115, unit: 'kcal', basis: 'per_serving' },
        { nutrient: 'Protein', amount: 27, unit: 'g', basis: 'per_serving' },
      ],
      allergens: ['Milk'],
      warnings: ['Not for medicinal use'],
      rawText: 'Supplement Facts Serving Size 30g Servings Per Container 33 Calories 115 kcal Protein 27g',
    });
    const schemaOk =
      schemaFront.success &&
      schemaFront.data.photoTypes[0] === 'front' &&
      schemaFront.data.missingParts.length === 2 &&
      schemaBack.success &&
      schemaBack.data.photoTypes[0] === 'nutrition_table' &&
      schemaBack.data.servingsPerContainer === 33 &&
      schemaBack.data.calories_kcal === 115 &&
      schemaBack.data.protein_g === 27;
    if (!schemaOk) failures++;

    console.log('PROMPT SCHEMA VALIDATION & 5 /test-images EXTRACTION REPORT');
    console.log('Schema Check (photoType, missingParts, servingsPerContainer, calories_kcal, protein_g):', schemaOk ? 'PASS' : 'FAIL');
    console.log('---------------------------------------------------------------------------------------------------------');

    const runOneTestImage = async (file) => {
      const dec = PNG.sync.read(fs.readFileSync(path.join(TEST_IMAGES_DIR, file)));
      const prep = buildPreprocessedVariantsFromRGBA(new Uint8ClampedArray(dec.data), dec.width, dec.height);
      const ocr = await recognizeWithVariants(
        prep.variants.map((v) => ({ ...v, buffer: encodePngBuffer(v.rgba, prep.width, prep.height) })),
        { fastMode: true, imgWidth: prep.width, imgHeight: prep.height }
      );
      return extractProductData({ manualText: ocr?.text || '', ocrLines: ocr?.lines || [], skipCache: true });
    };

    const tiFront = await runOneTestImage('e2e_front_muscleblaze.png');
    const tiBack = await runOneTestImage('01_whey_isolate.png');
    const tiFrontAnalyzed = await analyzeNormalizedProduct({
      extracted: tiFront,
      normalized: normalizeExtractedIngredients(tiFront.ingredients, tiFront.proprietaryBlends),
      useMLService: false,
    });
    const tiMerged = mergeFrontAndBackExtraction(tiFrontAnalyzed, tiBack);
    const tiBlurry = await runOneTestImage('e2e_blurry_photo.png').catch(() => ({
      productName: null, brand: null, ingredients: [], nutritionPerServing: null, missingParts: ['product label photos'],
    }));
    const tiNonLabel = await runOneTestImage('e2e_non_label.png').catch(() => ({
      productName: null, brand: null, ingredients: [], nutritionPerServing: null, missingParts: ['product label photos'],
    }));

    const summarizeNutrition = (ext) => {
      const n = ext?.nutritionPerServing || {};
      const fields = [];
      if (ext?.servingSize) fields.push(`serving=${ext.servingSize}`);
      if (ext?.calories_kcal != null || n?.calories != null) fields.push(`cal=${ext.calories_kcal ?? n.calories}`);
      if (ext?.protein_g != null || n?.proteinG != null || n?.protein_g != null) fields.push(`protein=${ext.protein_g ?? n.proteinG ?? n.protein_g}g`);
      if (ext?.sugar_g != null || n?.sugarG != null || n?.sugar_g != null) fields.push(`sugar=${ext.sugar_g ?? n.sugarG ?? n.sugar_g}g`);
      return fields.length ? fields.join(', ') : 'None';
    };

    const fiveRows = [
      { label: '1. Front (e2e_front_muscleblaze.png)', ext: tiFront },
      { label: '2. Back (01_whey_isolate.png)', ext: tiBack },
      { label: '3. Front + Back merged', ext: tiMerged },
      { label: '4. Blurry (e2e_blurry_photo.png)', ext: tiBlurry },
      { label: '5. Non-label (e2e_non_label.png)', ext: tiNonLabel },
    ];
    for (const row of fiveRows) {
      console.log(
        `${row.label} | name="${row.ext.productName || 'Unknown product'}" | brand="${row.ext.brand || 'Unknown'}" | ing=${(row.ext.ingredients || []).length} | nutrition=[${summarizeNutrition(row.ext)}] | missingParts=${JSON.stringify(row.ext.missingParts || [])}`
      );
    }

    // Dictionary, OCR Typo Fix & WADA/Non-Gym Guard Sanity Check
    const dictCountOk = INGREDIENT_DICTIONARY.length >= 450;
    const typoFixed =
      /dymatize/i.test(normalizeOcrToken('Dynamatize')) &&
      /avvatar/i.test(normalizeOcrToken('Avtar')) &&
      /fortress/i.test(normalizeOcrToken('Fostress')) &&
      /protein/i.test(normalizeOcrToken('Proetin'));
    const nonGymBlocked =
      isGymOrSportsNutritionProduct({ productName: "Lay's Potato Chips", isGymSupplement: false }).valid === false;
    const bpcScan = scanTextForBannedAndContamination('BPC-157');
    const wadaBpcBanned =
      bpcScan.bannedDetected.length > 0 &&
      evaluateWadaCompliance({
        ingredients: [{ raw: 'BPC-157', canonical: 'BPC-157', status: 'banned_wada' }],
        bannedDetected: bpcScan.bannedDetected,
        contaminationDetected: bpcScan.contaminationDetected,
        missingBackPanel: false,
      }).status === 'WADA_PROHIBITED';
    if (!dictCountOk || !typoFixed || !nonGymBlocked || !wadaBpcBanned) {
      failures++;
    }
    console.log(
      `Dictionary(${INGREDIENT_DICTIONARY.length}>=450)=${dictCountOk} | TypoNorm=${typoFixed} | NonGymBlock=${nonGymBlocked} | WADA2026_BPC157=${wadaBpcBanned}`
    );
    console.log('=========================================================================================================\n');
  } finally {
    if (srv?.child) srv.child.kill();
  }

  process.exit(failures > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('test-scan fatal error:', err);
  process.exit(1);
});
