import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PORT = 8039;
process.env.GYMSCAN_ML_URL = `http://127.0.0.1:${PORT}`;

const { extractMetadataFromText, isGymOrSportsNutritionProduct } = await import('../src/scan/extractor.js');
const { scoreReviewedExtraction } = await import('../src/scan/pipeline.js');
const { extractMacrosFromOCR, parseLabelAndMatch } = await import('../src/utils/ocrEngine.js');
const { lookupLocalBarcodeCatalog } = await import('../src/data/barcodeCatalog.js');

function startMlServer() {
  const py = fs.existsSync(path.join(ROOT, 'ml-service/.venv/Scripts/python.exe'))
    ? path.join(ROOT, 'ml-service/.venv/Scripts/python.exe')
    : 'python';
  const proc = spawn(py, ['-m', 'uvicorn', 'main:app', '--app-dir', 'ml-service', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: ROOT,
    stdio: 'ignore',
  });
  return proc;
}

async function waitForHealth(timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (r.ok) {
        const d = await r.json();
        if (d.models_loaded) return true;
      }
    } catch {
      // retry
    }
    await new Promise((res) => setTimeout(res, 400));
  }
  return false;
}

const CASES = [
  {
    label: '1. Single-Ingredient Rolled Oats (Quaker)',
    rawText:
      'QUAKER 100% WHOLEGRAIN ROLLED OATS\nNutrition Facts\nServing Size: 40g\nCalories: 156 kcal\nProtein: 5.5g\nTotal Carbohydrates: 27g\nSugars: 0.4g\nTotal Fat: 3g\nIngredients: 100% Wholegrain Rolled Oats.',
    expectedMinScore: 75,
    expectedCategory: 'Oats & Fitness Grains',
  },
  {
    label: '2. High-Protein Oats (Pintola)',
    rawText:
      'PINTOLA HIGH PROTEIN OATS\nNutrition Facts\nServing Size: 62g\nCalories: 245 kcal\nProtein: 15g\nTotal Carbohydrates: 34g\nSugars: 3g\nTotal Fat: 5g\nIngredients: Rolled Oats, Whey Protein Concentrate, Soy Protein Isolate, Pumpkin Seeds, Chia Seeds, Cocoa Powder, Freeze Dried Berries, Dates Paste.',
    expectedMinScore: 75,
    expectedCategory: 'Oats & Fitness Grains',
  },
  {
    label: '3. Steel Cut Oats (True Elements)',
    rawText:
      'TRUE ELEMENTS STEEL CUT OATS\nNutrition Facts\nServing Size: 45g\nCalories: 171 kcal\nProtein: 6g\nTotal Carbohydrates: 30g\nSugars: 0g\nTotal Fat: 3g\nIngredients: 100% Wholegrain Steel Cut Oats, Oat Bran.',
    expectedMinScore: 80,
    expectedCategory: 'Oats & Fitness Grains',
  },
  {
    label: '4. Classic Masala Instant Oats (Saffola)',
    rawText:
      'SAFFOLA CLASSIC MASALA OATS\nNutrition Facts\nServing Size: 38g\nCalories: 145 kcal\nProtein: 4.2g\nTotal Carbohydrates: 26g\nSugars: 1.5g\nTotal Fat: 2.5g\nIngredients: Instant Oats, Dehydrated Vegetables, Masala Oats Seasoning, Edible Common Salt, Maltodextrin, Xanthan Gum.',
    expectedMinScore: 55,
    expectedCategory: 'Oats & Fitness Grains',
  },
  {
    label: '5. Liquid Drink (MB L-Carnitine 1500mg Liquid)',
    rawText:
      'MUSCLEBLAZE L-CARNITINE LIQUID 1500MG\nSupplement Facts\nServing Size: 15ml\nCalories: 2 kcal\nTotal Sugars: 0g\nIngredients: Purified Water, L-Carnitine Liquid Base, Calcium Pantothenate, Citric Acid, Potassium Sorbate, Sucralose, Natural Flavors.',
    expectedMinScore: 60,
    expectedCategory: 'Liquid / RTD Drinks',
  },
  {
    label: '6. Liquid RTD Protein Shake (Core Power 42g)',
    rawText:
      'FAIRLIFE CORE POWER ELITE HIGH PROTEIN SHAKE\nNutrition Facts\nServing Size: 414ml\nCalories: 230 kcal\nProtein: 42g\nTotal Carbohydrates: 8g\nSugars: 7g\nTotal Fat: 3.5g\nIngredients: Ultra Filtered Skim Milk, Cocoa Powder, Natural Flavors, Gellan Gum, Lactase Enzyme, Acesulfame Potassium, Sucralose, Monk Fruit Extract.',
    expectedMinScore: 55,
    expectedCategory: 'Protein Shake / RTD',
  },
  {
    label: '7. Fish Oil Softgels (MB Omega-3 1000mg)',
    rawText:
      'MUSCLEBLAZE OMEGA 3 FISH OIL 1000MG SOFTGELS\nSupplement Facts\nServing Size: 1 Softgel (1.4g)\nCalories: 10 kcal\nTotal Fat: 1g\nTotal Sugars: 0g\nIngredients: Molecularly Distilled Fish Oil (EPA 180mg, DHA 120mg), Gelatin Capsule Shell, Vegetable Glycerin, Enteric Coating, Purified Water, Mixed Tocopherols.',
    expectedMinScore: 72,
    expectedCategory: 'Fish Oil / Omega-3',
  },
  {
    label: '8. Multivitamin Tablets (HK Vitals)',
    rawText:
      'HK VITALS DAILY MULTIVITAMIN TABLETS\nSupplement Facts\nServing Size: 1 Tablet (1.2g)\nCalories: 2 kcal\nTotal Sugars: 0g\nIngredients: Microcrystalline Cellulose, Vitamin C, Magnesium Oxide, Panax Ginseng, Zinc Sulfate, Croscarmellose Sodium, Magnesium Stearate, Vitamin D3, Vitamin B12.',
    expectedMinScore: 72,
    expectedCategory: 'Vitamins, Tablets & Softgels',
  },
  {
    label: '9. Shilajit Capsules (Kapiva)',
    rawText:
      'KAPIVA HIMALAYAN SHILAJIT ASHWAGANDHA CAPSULES\nSupplement Facts\nServing Size: 2 Capsules (1g)\nCalories: 2 kcal\nTotal Sugars: 0g\nIngredients: Shilajit Extract (Fulvic Acid), Ashwagandha Root Extract (KSM-66), Safed Musli Extract, Hypromellose, Silicon Dioxide.',
    expectedMinScore: 75,
    expectedCategory: 'Vitamins, Tablets & Softgels',
  },
  {
    label: '10. BCAA Powder (MuscleBlaze BCAA Pro 2:1:1)',
    rawText:
      'MUSCLEBLAZE BCAA PRO 7G\nSupplement Facts\nServing Size: 10.5g\nCalories: 5 kcal\nTotal Sugars: 0g\nIngredients: L-Leucine, L-Isoleucine, L-Valine, L-Glutamine, Sodium Chloride, Potassium Chloride, Citric Acid, Sucralose.',
    expectedMinScore: 60,
    expectedCategory: 'BCAA / Intra-Workout',
  },
];

const mlProc = startMlServer();
try {
  const ready = await waitForHealth();
  assert.equal(ready, true, 'ML service must start cleanly with newly trained models');

  console.log('\n=========================================================================================================');
  console.log('GYMSCAN NEW TRAINING CATEGORIES VERIFICATION (OATS, LIQUID DRINKS, TABLETS, FISH OIL, BCAA)');
  console.log('=========================================================================================================');

  for (const tc of CASES) {
    const meta = extractMetadataFromText(tc.rawText);
    const macros = extractMacrosFromOCR(tc.rawText);
    const parsed = parseLabelAndMatch(tc.rawText);

    const extracted = {
      ...meta,
      ...macros,
      rawText: tc.rawText,
      ingredients: parsed.ingredients.map((i) => i.raw),
      nutritionPerServing: {
        servingSizeG: macros.servingSizeG,
        calories: macros.calories,
        protein_g: macros.proteinG,
        carbs_g: macros.carbsG,
        sugar_g: macros.sugarG,
        fat_g: macros.fatG,
        caffeine_mg: macros.caffeineMg,
      },
      servingSize: macros.servingSizeG ? `${macros.servingSizeG}g` : null,
      isProductLabel: true,
      isGymSupplement: true,
    };

    const scopeCheck = isGymOrSportsNutritionProduct(extracted);
    assert.equal(scopeCheck.valid, true, `${tc.label}: must pass gym scope guard`);

    const scored = await scoreReviewedExtraction({ extracted, healthProfile: {} });
    assert.equal(scored.scoreBlocked, false, `${tc.label}: score must NOT be blocked (${scored.verdict})`);
    assert.equal(typeof scored.purityScore, 'number', `${tc.label}: numeric purityScore required`);
    assert.ok(
      scored.purityScore >= tc.expectedMinScore,
      `${tc.label}: expected score >= ${tc.expectedMinScore}, got ${scored.purityScore}`
    );
    assert.equal(scored.mlPowered, true, `${tc.label}: must run live ML scoring`);
    assert.equal(scored.flags?.aminoSpiking, false, `${tc.label}: clean product must NOT trigger amino spiking`);

    console.log(
      `PASS | ${tc.label.padEnd(46)} | Cat: ${(meta.category || 'N/A').padEnd(28)} | Score: ${String(scored.purityScore).padStart(2)}/100 | ML: ${scored.mlPowered}`
    );
  }

  // Verify barcodes for new categories
  const newBarcodes = [
    ['8901491101837', 'Quaker'],
    ['8906116954106', 'MuscleBlaze'],
    ['8906067028207', 'HK Vitals'],
    ['8906116953017', 'MuscleBlaze'],
  ];
  for (const [code, expectedBrand] of newBarcodes) {
    const hit = lookupLocalBarcodeCatalog(code);
    assert.ok(hit && hit.found, `Barcode ${code} must resolve`);
    assert.equal(hit.brand, expectedBrand, `Barcode ${code} brand mismatch`);
  }
  console.log('PASS | All 4 new category barcode lookups (Quaker Oats, Fish Oil, Multivitamin, L-Carnitine Liquid)');

  // Verify non-gym junk still gets rejected
  for (const junk of ["Lay's Potato Chips Classic Salted", "Blender's Pride Rare Premium Whisky", 'Coca-Cola Original Soft Drink']) {
    const chk = isGymOrSportsNutritionProduct({ productName: junk, rawText: `Ingredients: ${junk}`, isGymSupplement: true });
    assert.equal(chk.valid, false, `Non-gym product "${junk}" must stay rejected`);
  }
  console.log('PASS | Non-gym items (chips, whisky, cola) remain strictly rejected');
  console.log('=========================================================================================================\n');
} finally {
  mlProc.kill();
}
