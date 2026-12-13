import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  generateScanReportPdfBytes,
  buildPdfFilename,
  buildShareableReportUrl,
} from '../src/utils/pdfReport.js';

const OUT_DIR = path.resolve('tests/output');

function buildSamples() {
  const longIngredients = Array.from({ length: 58 }, (_, i) => ({
    name: `Supplement Compound ${i + 1} (${i % 5 === 0 ? 'Artificial Sweetener E955' : 'Amino Complex'})`,
    raw: `Compound ${i + 1}`,
    category: i % 5 === 0 ? 'Sweetener' : 'Protein / Amino',
    badge: i % 11 === 0 ? 'AVOID' : i % 5 === 0 ? 'CAUTION' : 'SAFE',
    reason:
      'Long description testing multi-page jsPDF AutoTable row wrapping so zero ingredient explanations clip across page breaks.',
  }));

  return [
    {
      file: '01_clean_product.pdf',
      label: 'Clean Whey Isolate',
      scan: {
        id: 'scan-clean-01',
        name: 'Gold Standard 100% Whey Isolate — Vanilla ₹2,499 → café blend',
        nameSource: 'Read from label',
        brand: 'Optimum Nutrition',
        category: 'Whey Isolate',
        purityScore: 90,
        scoreBlocked: false,
        verdict: 'Verified Clean Formula',
        servingSize: '31g',
        calories: '115 kcal',
        claimedProtein: '25g',
        actualProtein: '25g verified',
        carbs: '2g',
        sugar: '1g',
        fat: '0.5g',
        caffeine: 'Unknown',
        ocrEngineUsed: 'gemini:gemini-2.5-flash',
        mlPowered: true,
        ocrMeta: { confidence: 94 },
        ingredientsList: [
          { name: 'Whey Protein Isolate', category: 'Protein', badge: 'SAFE', reason: 'Rapid-absorbing intact whey protein fraction.' },
          { name: 'Sunflower Lecithin', category: 'Emulsifier', badge: 'SAFE', reason: 'Clean soy-free emulsifying lecithin.' },
          { name: 'Natural Vanilla Bean Extract', category: 'Flavor', badge: 'SAFE', reason: 'Natural flavoring.' },
        ],
        whyThisScore: [{ label: 'Clean transparent formula baseline', impact: 0, detail: 'No spiking or banned compounds detected.' }],
        flags: { aminoSpiking: false, bannedSubstances: false, trueProteinRatio: '88-95%' },
        scannedAt: '2026-12-13T10:15:00.000Z',
      },
    },
    {
      file: '02_banned_product.pdf',
      label: 'Banned Stim Pre-Workout',
      scan: {
        id: 'scan-banned-02',
        name: 'Extreme Igniter Pre-Workout',
        nameSource: 'Typed',
        brand: 'Underground Labs',
        category: 'Pre-Workout',
        purityScore: 12,
        scoreBlocked: false,
        verdict: 'BANNED / UNSAFE — Do not consume',
        servingSize: '12g',
        calories: '5 kcal',
        claimedProtein: '0g',
        actualProtein: '0g verified',
        carbs: '1g',
        sugar: '0g',
        fat: '0g',
        caffeine: '380mg',
        ocrEngineUsed: 'tesseract.js',
        mlPowered: true,
        ocrMeta: { confidence: 91 },
        bannedSubstancesDetected: [
          {
            name: 'DMAA (1,3-Dimethylamylamine)',
            category: 'WADA S6 Stimulant',
            whyProblem: 'Prohibited sympathomimetic stimulant linked to cardiovascular strain and athlete doping bans.',
          },
          {
            name: 'Ostarine (MK-2866)',
            category: 'WADA S1.2 SARM',
            whyProblem: 'Unapproved selective androgen receptor modulator prohibited in sport.',
          },
        ],
        combinationAlerts: [
          { title: 'High Stimulant Stacking Risk', severity: 'AVOID', detail: '380mg caffeine stacked with DMAA raises heart-rate risk.' },
        ],
        personalizationAlerts: [
          { title: 'WADA / Tested-Athlete Alert', severity: 'BANNED', detail: 'Unsafe for tested athletes.' },
        ],
        ingredientsList: [
          { name: 'L-Citrulline', category: 'Pump', badge: 'SAFE', reason: 'Nitric oxide precursor.' },
          { name: 'Caffeine Anhydrous', category: 'Stimulant', badge: 'CAUTION', reason: 'High dose stimulant (380mg).' },
          { name: 'DMAA', category: 'Prohibited', badge: 'BANNED', reason: 'WADA prohibited stimulant.' },
        ],
        whyThisScore: [
          { label: 'WADA / Banned substance detected (2)', impact: -75 },
          { label: 'High Stimulant Stacking Risk', impact: -14 },
        ],
        smartSwaps: {
          triggered: true,
          items: [
            { brand: 'Transparent Labs', name: 'Stim-Free Pre-Workout', purityScore: 91, whyCleaner: 'Zero banned stimulants or proprietary blends.' },
          ],
        },
        flags: { aminoSpiking: false, bannedSubstances: true, trueProteinRatio: 'Unknown' },
        scannedAt: '2026-12-13T10:20:00.000Z',
      },
    },
    {
      file: '03_unknown_name.pdf',
      label: 'Unknown Product Name',
      scan: {
        id: 'scan-unknown-03',
        name: 'Unknown product',
        nameSource: 'Unknown',
        brand: null,
        category: null,
        purityScore: 68,
        scoreBlocked: false,
        verdict: 'Moderate Purity — Review Flagged Additives',
        servingSize: null,
        ocrEngineUsed: 'tesseract.js',
        ocrMeta: { confidence: 79 },
        ingredientsList: [
          { name: 'Whey Protein Concentrate', category: 'Protein', badge: 'SAFE', reason: 'Standard dairy protein.' },
          { name: 'Sucralose', category: 'Sweetener', badge: 'CAUTION', reason: 'Artificial sweetener.' },
        ],
        whyThisScore: [{ label: 'Artificial sweetener present', impact: -4 }],
        flags: { aminoSpiking: false, bannedSubstances: false },
        scannedAt: '2026-12-13T10:25:00.000Z',
      },
    },
    {
      file: '04_long_ingredients.pdf',
      label: 'Very Long Ingredient List (58 items)',
      scan: {
        id: 'scan-long-04',
        name: 'Mega Multi-Matrix All-In-One Mass Gainer',
        nameSource: 'Read from label',
        brand: 'GymScan Stress Test',
        category: 'Mass Gainer',
        purityScore: 44,
        scoreBlocked: false,
        verdict: 'Low Purity Score — Safer Alternative Recommended',
        servingSize: '100g',
        calories: '390 kcal',
        claimedProtein: '28g',
        sugar: '14g',
        ocrEngineUsed: 'gemini:gemini-2.5-flash',
        ocrMeta: { confidence: 88 },
        ingredientsList: longIngredients,
        claimChecks: [
          { claim: 'Sugar Free / Zero Sugar', verdict: 'MISLEADING', explanation: 'Contains 14g sugar per serving.' },
        ],
        whyThisScore: [
          { label: 'Added/High sugar (14g/serving)', impact: -14 },
          { label: 'Avoid-tier additives', impact: -21 },
        ],
        flags: { aminoSpiking: false, bannedSubstances: false, trueProteinRatio: '35-55%' },
        scannedAt: '2026-12-13T10:30:00.000Z',
      },
    },
    {
      file: '05_missing_nutrition.pdf',
      label: 'Missing Nutrition Data (Unknowns)',
      scan: {
        id: 'scan-missing-nut-05',
        name: null,
        nameSource: 'Unknown',
        brand: undefined,
        category: undefined,
        purityScore: null,
        scoreBlocked: true,
        verdict: 'Not enough readable data - retake photo',
        servingSize: undefined,
        calories: undefined,
        claimedProtein: undefined,
        sugar: undefined,
        carbs: undefined,
        fat: undefined,
        caffeine: undefined,
        ocrEngineUsed: 'tesseract.js',
        ocrMeta: { confidence: 33 },
        ingredientsList: [
          { name: 'unreadable token', unrecognized: true, reason: 'Below fuzzy match threshold.' },
        ],
        whyThisScore: [{ label: 'Confidence 33% below safe threshold', impact: 0 }],
        flags: { aminoSpiking: false, bannedSubstances: false },
        scannedAt: '2026-12-13T10:35:00.000Z',
      },
    },
  ];
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const samples = buildSamples();

  console.log('\n=========================================================================================');
  console.log('GYMSCAN JSPDF REPORT GENERATION TEST SUITE (5 CASES)');
  console.log('=========================================================================================');

  for (const s of samples) {
    const bytes = await generateScanReportPdfBytes(s.scan);
    assert.ok(bytes instanceof Uint8Array && bytes.length > 4000, `PDF too small for ${s.file}`);
    const header = new TextDecoder().decode(bytes.slice(0, 8));
    assert.ok(header.startsWith('%PDF-'), `Invalid PDF header for ${s.file}: ${header}`);

    const rawPdfText = new TextDecoder('latin1').decode(bytes);
    assert.equal(rawPdfText.includes('undefined'), false, `PDF ${s.file} leaked literal 'undefined'`);

    const fname = buildPdfFilename(s.scan);
    assert.match(fname, /^GymScan-Report-[A-Za-z0-9-]+-\d{4}-\d{2}-\d{2}\.pdf$/);

    const url = buildShareableReportUrl(s.scan);
    assert.ok(url.includes('?report='), 'Shareable URL missing ?report= payload');

    const outPath = path.join(OUT_DIR, s.file);
    fs.writeFileSync(outPath, bytes);
    const pages = (rawPdfText.match(/\/Type\s*\/Page\b/g) || []).length;
    console.log(
      `  PASS  ${s.file.padEnd(28)} | Size: ${String(bytes.length).padStart(6)} bytes | Pages: ${pages} | Filename: ${fname}`
    );
  }

  console.log('=========================================================================================');
  console.log(`Saved ${samples.length} verified PDF reports to ${OUT_DIR}\n`);
}

main().catch((err) => {
  console.error('test-pdf failed:', err);
  process.exit(1);
});
