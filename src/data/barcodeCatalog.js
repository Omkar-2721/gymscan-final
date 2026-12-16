import { RAW_CATALOG_ITEMS } from './supplementCatalog.js';

/**
 * Curated EAN-13 / UPC-A supplement barcode mappings (Indian & Global brands)
 * used when Open Food Facts lacks ingredients_text or is unreachable.
 * Returns normalized catalog product specs without hardcoding safety scores.
 */
const BARCODE_TO_CATALOG_ID = {
  // Optimum Nutrition Gold Standard 100% Whey (UPC-A 748927056587 / EAN-13 0748927056587)
  '748927056587': 'cat-on-gold-standard',
  '0748927056587': 'cat-on-gold-standard',
  '748927028638': 'cat-on-gold-standard',
  '0748927028638': 'cat-on-gold-standard',
  // Optimum Nutrition Micronized Creatine
  '748927065572': 'cat-on-creatine',
  '0748927065572': 'cat-on-creatine',
  // Optimum Nutrition Serious Mass
  '748927023992': 'cat-on-serious-mass',
  '0748927023992': 'cat-on-serious-mass',
  // MuscleBlaze Biozyme Performance Whey / Raw Whey
  '8906116950016': 'cat-mb-biozyme-performance',
  '8906067022106': 'cat-mb-raw-whey',
  '8906067025206': 'cat-mb-biozyme-isozero',
  // Dymatize ISO100 & Elite Whey
  '705016354128': 'cat-dymatize-iso100',
  '0705016354128': 'cat-dymatize-iso100',
  '705016351035': 'cat-dymatize-elite-whey',
  '0705016351035': 'cat-dymatize-elite-whey',
  // Body Fortress Super Advanced Whey (Amino-Spiked verification sample)
  '074312061226': 'cat-body-fortress-whey',
  '74312061226': 'cat-body-fortress-whey',
  '0074312061226': 'cat-body-fortress-whey',
  // Cellucor C4 Original
  '810390020119': 'cat-cellucor-c4',
  '0810390020119': 'cat-cellucor-c4',
  // BSN Syntha-6
  '834266007094': 'cat-bsn-syntha6',
  '0834266007094': 'cat-bsn-syntha6',
  // MuscleTech Nitro-Tech
  '631656706710': 'cat-muscletech-nitrotech',
  '0631656706710': 'cat-muscletech-nitrotech',
  // MyProtein Impact Whey
  '5055534300124': 'cat-myprotein-impact-whey',
  // Isopure Zero Carb
  '089094021242': 'cat-isopure-zero-carb',
  '0089094021242': 'cat-isopure-zero-carb',
  // Amul High Protein Shake
  '8901262150118': 'cat-amul-protein-shake',
  // Fast&Up Reload Electrolytes
  '8906094711028': 'cat-fastup-reload-electrolyte',
  // Red Bull & Gatorade
  '9002490100070': 'cat-redbull-classic',
  '052000338751': 'cat-gatorade-zero-electrolyte',
  '0052000338751': 'cat-gatorade-zero-electrolyte',
  // Oats (Quaker, Pintola, MuscleBlaze, True Elements, Saffola)
  '8901491101837': 'cat-quaker-rolled-oats',
  '8906098410125': 'cat-pintola-high-protein-oats',
  '8906116951204': 'cat-mb-protein-oats',
  '8906112660412': 'cat-true-elements-steel-cut',
  '8901088136211': 'cat-saffola-masala-oats',
  // Liquid Drinks (L-Carnitine Liquid, Core Power RTD)
  '8906116953017': 'cat-mb-lcarnitine-liquid',
  '0811620021456': 'cat-core-power-rtd',
  '811620021456': 'cat-core-power-rtd',
  // Fish Oil Softgels, Multivitamin & Shilajit Tablets/Capsules, BCAA
  '8906116954106': 'cat-mb-omega3-fish-oil',
  '748927021752': 'cat-on-fish-oil',
  '0748927021752': 'cat-on-fish-oil',
  '8906067028115': 'cat-hk-vitals-fish-oil',
  '8906067028207': 'cat-hk-vitals-multivitamin',
  '8906101500325': 'cat-kapiva-shilajit-caps',
  '733739022042': 'cat-now-zma-caps',
  '0733739022042': 'cat-now-zma-caps',
  '8906116955028': 'cat-mb-bcaa-pro',
};

export const SAMPLE_BARCODES = [
  {
    code: '748927056587',
    label: 'ON Gold Standard Whey',
    hint: 'Popular whey blend',
  },
  {
    code: '074312061226',
    label: 'Body Fortress Whey (Spiked)',
    hint: 'Amino-spiked test',
  },
  {
    code: '8906116950016',
    label: 'MuscleBlaze Biozyme Whey',
    hint: 'Indian catalog whey',
  },
  {
    code: '810390020119',
    label: 'Cellucor C4 Pre-Workout',
    hint: 'Caffeine & beta-alanine',
  },
  {
    code: '8901491101837',
    label: 'Quaker Rolled Oats',
    hint: 'Wholegrain complex carbs',
  },
  {
    code: '8906116954106',
    label: 'MB Omega-3 Fish Oil Softgels',
    hint: 'EPA/DHA 1000mg capsules',
  },
  {
    code: '8906067028207',
    label: 'HK Vitals Multivitamin Tablets',
    hint: 'Daily vitamins & zinc',
  },
  {
    code: '8906116953017',
    label: 'MB L-Carnitine Liquid Drink',
    hint: '1500mg stimulant-free liquid',
  },
];

export function normalizeBarcodeVariants(rawCode) {
  const clean = String(rawCode || '').replace(/[^0-9]/g, '').trim();
  if (!clean) return [];
  const out = [clean];
  if (clean.length === 12) out.push(`0${clean}`);
  if (clean.length === 13 && clean.startsWith('0')) out.push(clean.slice(1));
  return [...new Set(out)];
}

export function lookupLocalBarcodeCatalog(rawCode) {
  const variants = normalizeBarcodeVariants(rawCode);
  for (const code of variants) {
    const catId = BARCODE_TO_CATALOG_ID[code];
    if (!catId) continue;
    const item = RAW_CATALOG_ITEMS.find((p) => p.id === catId);
    if (!item) continue;
    return {
      found: true,
      source: 'barcode_catalog',
      barcode: code,
      name: `${item.brand} ${item.name}`.trim(),
      brand: item.brand,
      category: item.category,
      ingredientsText: item.ingredientsText,
      macros: {
        proteinG: item.proteinG ?? null,
        sugarG: item.sugarG ?? null,
        carbsG: item.carbsG ?? null,
        fatG: item.fatG ?? null,
        calories: item.calories ?? null,
        caffeineMg: item.caffeineMg ?? null,
        servingSizeG: item.servingSizeG ?? null,
      },
    };
  }
  return null;
}
