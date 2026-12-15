/**
 * Prohibited (WADA-category) & Athletic Contamination-Risk Substances Database.
 *
 * DISCLAIMER: This list is INFORMATIONAL ONLY and is modeled on public WADA
 * Prohibited List categories (S1 Anabolic Agents, S2 Peptide Hormones, S3 Beta-2 Agonists,
 * S4 Hormone & Metabolic Modulators, S5 Diuretics, S6 Stimulants) plus known dietary
 * supplement adulterants & contamination warnings. Always verify ingredients against
 * the official current WADA Prohibited List and your sport's anti-doping body.
 */

export const BANNED_LIST_DISCLAIMER =
  "Informational only, not medical or legal advice. Check the official 2026 WADA Prohibited List (effective 1 Jan 2026) and your sport's anti-doping body.";

export const WADA_2026_METADATA = {
  version: 'WADA 2026 Prohibited List',
  effectiveDate: '1 January 2026',
  source: 'World Anti-Doping Code International Standard — The 2026 Prohibited List',
};

// Substances in the 2026 WADA Monitoring Program or explicit exceptions (NOT prohibited in 2026)
export const WADA_2026_MONITORING_SUBSTANCES = [
  {
    name: 'Caffeine',
    synonyms: ['caffeine', 'caffeine anhydrous', 'natural caffeine', 'dicaffeine malate', 'guarana', 'green coffee extract'],
    wadaStatus: '2026 Monitoring Program (Not Prohibited)',
    note: 'Included in the WADA 2026 Monitoring Program to track patterns of use; NOT a Prohibited Substance.',
  },
  {
    name: 'Synephrine',
    synonyms: ['synephrine', 'p-synephrine', 'bitter orange extract', 'citrus aurantium'],
    wadaStatus: '2026 Monitoring Program (Not Prohibited — Cross-Contamination Caution)',
    note: 'Included in the WADA 2026 Monitoring Program (not prohibited in 2026), though botanical citrus aurantium extracts can carry cross-contamination risk with prohibited octopamine or oxilofrine.',
  },
  {
    name: 'Cannabidiol (CBD)',
    synonyms: ['cannabidiol', 'cbd', 'cbd isolate'],
    wadaStatus: 'S8 Exception (Not Prohibited — Contamination Risk)',
    note: 'Pure cannabidiol (CBD) is explicitly excluded from WADA S8 Cannabinoids, but non-certified CBD extracts may contain prohibited trace THC.',
  },
];

export const BANNED_SUBSTANCES = [
  // --- S0 NON-APPROVED SUBSTANCES (Prohibited At All Times) ---
  {
    name: 'BPC-157',
    synonyms: ['bpc-157', 'bpc 157', 'bpc157', 'body protection compound 157', 'bepecin'],
    wadaCode: 'S0',
    prohibitedScope: 'At All Times (In- & Out-of-Competition)',
    specifiedStatus: 'Specified Substance',
    category: 'WADA S0 Non-Approved Substance',
    severity: 'banned',
    whyProblem:
      'Unapproved experimental peptide expressly named in WADA 2026 Section S0; prohibited at all times with no human regulatory approval.',
  },
  {
    name: '2,4-Dinitrophenol (DNP)',
    synonyms: ['dnp', '2,4-dinitrophenol', '2 4 dinitrophenol', 'dinitrophenol'],
    wadaCode: 'S0',
    prohibitedScope: 'At All Times (In- & Out-of-Competition)',
    specifiedStatus: 'Specified Substance',
    category: 'WADA S0 Non-Approved Substance',
    severity: 'banned',
    whyProblem:
      'Expressly listed in WADA 2026 S0; lethal metabolic uncoupler causing fatal hyperthermia and organ failure.',
  },
  {
    name: 'S0 Non-Approved Experimental Compounds (S-107 / ARM210 / Troponin Activators)',
    synonyms: ['s-107', 's48168', 'arm210', 'reldesemtiv', 'tirasemtiv', 'picamilon', 'phenibut', 'tianeptine'],
    wadaCode: 'S0',
    prohibitedScope: 'At All Times (In- & Out-of-Competition)',
    specifiedStatus: 'Specified Substance',
    category: 'WADA S0 Non-Approved Substance',
    severity: 'banned',
    whyProblem:
      'Unapproved pharmacological agents under S0 without current human health-authority therapeutic approval.',
  },
  // --- S6 PROHIBITED STIMULANTS ---
  {
    name: 'DMAA (1,3-Dimethylamylamine)',
    synonyms: [
      'dmaa',
      '1,3-dimethylamylamine',
      '1 3 dimethylamylamine',
      'methylhexanamine',
      'methylhexaneamine',
      'geranamine',
      'geranium extract',
      'geranium stem extract',
      'geranium oil',
      'pelargonium graveolens',
      'forthan',
      'floradrene',
    ],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Unsafe synthetic sympathomimetic amphetamine-like stimulant banned in tested sports and linked to severe hypertension, stroke, and cardiac events.',
  },
  {
    name: 'DMBA (AMP Citrate)',
    synonyms: [
      'dmba',
      '1,3-dimethylbutylamine',
      '1 3 dimethylbutylamine',
      'amp citrate',
      '4-amino-2-methylpentane citrate',
      'pouchong tea extract',
    ],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Unapproved DMAA analogue prohibited in competitive sport due to cardiovascular toxicity and absence of human safety data.',
  },
  {
    name: 'DMHA (Octodrine)',
    synonyms: [
      'dmha',
      'octodrine',
      '2-amino-6-methylheptane',
      '2-aminoisoheptane',
      '2 aminoisoheptane',
      'kigelia africana extract',
      'kigelia africana',
      'juglans regia extract',
      'english walnut extract',
      'aconite',
    ],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Prohibited synthetic aliphatic amine stimulant often disguised behind plant bark/fruit names; causes dangerous blood pressure spikes.',
  },
  {
    name: 'Higenamine',
    synonyms: ['higenamine', 'norcoclaurine', 'nandina domestica', 'nelumbo nucifera', 'lotus plumule'],
    category: 'WADA S3 Beta-2 Agonist',
    severity: 'banned',
    whyProblem:
      'Prohibited by WADA in and out of competition as a beta-2 agonist; causes tachycardia and arrhythmias.',
  },
  {
    name: 'Ephedrine / Ephedra (Ma Huang)',
    synonyms: [
      'ephedrine',
      'ephedra',
      'ephedra sinica',
      'ma huang',
      'ma huang extract',
      'methylephedrine',
      'pseudoephedrine',
      'norephedrine',
    ],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Potent sympathetic nervous system alkaloid prohibited above urinary WADA thresholds; linked to myocardial infarction and seizures.',
  },
  {
    name: 'Sibutramine',
    synonyms: ['sibutramine', 'meridia', 'reductil', 'desmethylsibutramine'],
    category: 'WADA S6 Stimulant / Withdrawn Drug Adulterant',
    severity: 'banned',
    whyProblem:
      'Prescription weight-loss drug withdrawn worldwide for heart attack and stroke risk; commonly spikes illicit fat burners.',
  },
  {
    name: 'Oxilofrine (Methylsynephrine)',
    synonyms: ['oxilofrine', 'methylsynephrine', 'p-hydroxyephedrine'],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Banned athletic stimulant with strong vasopressor effects that stresses heart rhythm under exertion.',
  },
  {
    name: 'BMPEA',
    synonyms: ['bmpea', 'beta-methylphenethylamine', 'acacia rigidula extract'],
    category: 'WADA S6 Prohibited Stimulant',
    severity: 'banned',
    whyProblem:
      'Unstudied amphetamine isomer banned by WADA and frequently disguised as Acacia rigidula extract.',
  },
  {
    name: 'Modafinil / Adrafinil',
    synonyms: ['modafinil', 'adrafinil', 'provigil', 'phenylpiracetam'],
    category: 'WADA S6 Prohibited Wakefulness Stimulant',
    severity: 'banned',
    whyProblem:
      'Prescription eugeroic / CNS stimulant prohibited by WADA.',
  },

  // --- S1 / S2 / S4 SARMS, BETA-2 AGONISTS & METABOLIC MODULATORS ---
  {
    name: 'Clenbuterol',
    synonyms: ['clenbuterol', 'clenbuterol hcl', 'spiropent'],
    category: 'WADA S1.2 Anabolic Agent / Beta-2 Agonist',
    severity: 'banned',
    whyProblem:
      'Powerful veterinary/bronchodilator drug banned year-round by WADA; causes tremor, hypokalemia, and cardiac hypertrophy.',
  },
  {
    name: 'Ostarine (MK-2866)',
    synonyms: ['ostarine', 'mk-2866', 'mk 2866', 'mk2866', 'enobosarm', 'gtx-024'],
    category: 'WADA S1.2 Prohibited SARM',
    severity: 'banned',
    whyProblem:
      'Unapproved Selective Androgen Receptor Modulator banned year-round by WADA; suppresses endogenous testosterone and stresses the liver.',
  },
  {
    name: 'Ligandrol (LGD-4033)',
    synonyms: ['ligandrol', 'lgd-4033', 'lgd 4033', 'lgd4033', 'vk5211'],
    category: 'WADA S1.2 Prohibited SARM',
    severity: 'banned',
    whyProblem:
      'Unapproved SARM prohibited by WADA; associated with acute liver toxicity, HDL suppression, and HPTA shutdown.',
  },
  {
    name: 'RAD-140 (Testolone)',
    synonyms: ['rad-140', 'rad 140', 'rad140', 'testolone'],
    category: 'WADA S1.2 Prohibited SARM',
    severity: 'banned',
    whyProblem:
      'Investigational anabolic SARM prohibited in sport; hepatotoxic and endocrine-disrupting.',
  },
  {
    name: 'Andarine (S-4)',
    synonyms: ['andarine', 's-4', 's4 sarm', 'gtx-007'],
    category: 'WADA S1.2 Prohibited SARM',
    severity: 'banned',
    whyProblem:
      'Prohibited SARM known for ocular vision tinting/night-blindness side effects and hormone suppression.',
  },
  {
    name: 'Cardarine (GW501516)',
    synonyms: ['cardarine', 'gw501516', 'gw-501516', 'gw 501516', 'endurobol'],
    category: 'WADA S4.4 Prohibited Metabolic Modulator',
    severity: 'banned',
    whyProblem:
      'PPAR-delta agonist abandoned in clinical trials due to rapid multi-organ carcinogenicity in animal studies.',
  },
  {
    name: 'YK-11',
    synonyms: ['yk-11', 'yk 11', 'yk11'],
    category: 'WADA S1.2 Prohibited Steroidal SARM',
    severity: 'banned',
    whyProblem:
      'Methylated steroidal SARM / myostatin inhibitor with zero human safety approval and high hepatotoxicity.',
  },
  {
    name: 'Ibutamoren (MK-677)',
    synonyms: ['ibutamoren', 'mk-677', 'mk 677', 'mk677', 'nutrobal'],
    category: 'WADA S2 Prohibited GH Secretagogue',
    severity: 'banned',
    whyProblem:
      'Ghrelin mimetic increasing GH/IGF-1; prohibited year-round in tested athletics and worsens insulin resistance.',
  },
  {
    name: 'Stenabolic (SR9009)',
    synonyms: ['stenabolic', 'sr9009', 'sr-9009'],
    category: 'WADA S4 Prohibited Metabolic Modulator',
    severity: 'banned',
    whyProblem:
      'Research-only Rev-ErbA agonist prohibited in competition.',
  },
  {
    name: 'S-23 / ACP-105',
    synonyms: ['s-23', 's23 sarm', 'acp-105', 'acp105'],
    category: 'WADA S1.2 Prohibited SARM',
    severity: 'banned',
    whyProblem:
      'Potent suppressive experimental SARMs prohibited by WADA.',
  },

  // --- S1 ANABOLIC STEROIDS & PROHORMONES ---
  {
    name: 'Androstenedione',
    synonyms: ['androstenedione', '4-androstenedione', '4-ad', 'andro', 'androstene'],
    category: 'WADA S1.1 Prohibited Anabolic Prohormone',
    severity: 'banned',
    whyProblem:
      'Direct steroid hormone precursor to testosterone/estrone; banned by WADA and causes adverse doping findings and endocrine toxicity.',
  },
  {
    name: '1-Androstenediol / 1-Androsterone',
    synonyms: ['1-androstenediol', '1 androstenediol', '1-ad', '1-androsterone', '1-andro'],
    category: 'WADA S1.1 Prohibited Anabolic Prohormone',
    severity: 'banned',
    whyProblem:
      'Designer prohormone converted to 1-testosterone; prohibited anabolic agent carrying serious liver/lipid toxicity.',
  },
  {
    name: 'DHEA (Dehydroepiandrosterone)',
    synonyms: ['dhea', 'dehydroepiandrosterone', '7-keto dhea', 'prasterone'],
    category: 'WADA S1.1 Prohibited Endogenous Anabolic Agent',
    severity: 'banned',
    whyProblem:
      'Although sold OTC in some jurisdictions, DHEA is strictly prohibited year-round under WADA S1 (triggers positive IRMS doping tests).',
  },
  {
    name: 'Methasterone (Superdrol)',
    synonyms: ['methasterone', 'superdrol', 'methyldrostanolone'],
    category: 'WADA S1.1 Prohibited Designer Anabolic Steroid',
    severity: 'banned',
    whyProblem:
      'Orally active 17-alpha-alkylated designer steroid frequently linked to severe cholestatic liver injury.',
  },
  {
    name: 'Trenbolone',
    synonyms: ['trenbolone', 'trenbolone acetate', 'trenavar', 'estratriene'],
    category: 'WADA S1.1 Prohibited Anabolic Steroid',
    severity: 'banned',
    whyProblem:
      'Potent veterinary/synthetic anabolic-androgenic steroid banned globally in sport.',
  },
  {
    name: 'Methyltestosterone / Anabolic Steroids',
    synonyms: [
      'methyltestosterone',
      'oxandrolone',
      'stanozolol',
      'boldenone',
      'nandrolone',
      'turinabol',
      'halodrol',
      'epistane',
    ],
    category: 'WADA S1.1 Prohibited Anabolic Steroid',
    severity: 'banned',
    whyProblem:
      'Controlled anabolic-androgenic steroids prohibited year-round with severe hepatic and cardiovascular toxicity.',
  },
  {
    name: 'Arimistane / SERMs / Aromatase Inhibitors',
    synonyms: [
      'arimistane',
      'androst-3,5-diene-7,17-dione',
      'clomiphene',
      'tamoxifen',
      'letrozole',
      'anastrozole',
      'exemestane',
    ],
    category: 'WADA S4 Prohibited Hormone & Anti-Estrogenic Modulator',
    severity: 'banned',
    whyProblem:
      'Anti-estrogenic agents and aromatase inhibitors banned year-round by WADA.',
  },

  // --- S5 PROHIBITED DIURETICS & MASKING AGENTS ---
  {
    name: 'Furosemide',
    synonyms: ['furosemide', 'lasix'],
    category: 'WADA S5 Prohibited Loop Diuretic / Masking Agent',
    severity: 'banned',
    whyProblem:
      'Potent loop diuretic prohibited by WADA because it masks banned substances and causes severe dehydration/electrolyte imbalance.',
  },
  {
    name: 'Hydrochlorothiazide (HCTZ)',
    synonyms: ['hydrochlorothiazide', 'hctz', 'chlorothiazide'],
    category: 'WADA S5 Prohibited Thiazide Diuretic',
    severity: 'banned',
    whyProblem:
      'Prescription thiazide diuretic found as a hidden weight-cut adulterant; banned as a masking agent.',
  },
  {
    name: 'Other WADA S5 Diuretics',
    synonyms: ['spironolactone', 'triamterene', 'amiloride', 'bumetanide', 'acetazolamide'],
    category: 'WADA S5 Prohibited Diuretic',
    severity: 'banned',
    whyProblem:
      'Prohibited diuretic class monitored across all competitive drug-tested federations.',
  },

  // --- UNDECLARED PHARMACEUTICAL ADULTERANTS (PDE5 INHIBITORS) ---
  {
    name: 'Tadalafil',
    synonyms: ['tadalafil', 'cialis', 'nortadalafil'],
    category: 'Undeclared Pharmaceutical Adulterant (PDE5 Inhibitor)',
    severity: 'banned',
    whyProblem:
      'Prescription erectile-dysfunction drug illegally spiked into "testosterone boosters" and pump blends; dangerous hypotension with nitrates.',
  },
  {
    name: 'Sildenafil / Vardenafil',
    synonyms: ['sildenafil', 'viagra', 'vardenafil', 'acetildenafil'],
    category: 'Undeclared Pharmaceutical Adulterant (PDE5 Inhibitor)',
    severity: 'banned',
    whyProblem:
      'Undeclared prescription PDE5 inhibitor adulterant causing severe blood-pressure drops and cardiac risk.',
  },

  // --- CONTAMINATION RISK / REGULATORY WARNING FLAGS (YELLOW) ---
  {
    name: 'Tribulus Terrestris',
    synonyms: ['tribulus', 'tribulus terrestris', 'puncture vine'],
    category: 'Athlete Contamination Risk',
    severity: 'contamination_risk',
    whyProblem:
      'Commonly flagged by anti-doping agencies (USADA/UKAD) for high cross-contamination risk with undeclared prohormones or norandrosterone.',
  },
  {
    name: 'Bitter Orange / Synephrine',
    synonyms: ['synephrine', 'p-synephrine', 'bitter orange', 'bitter orange extract', 'citrus aurantium'],
    category: 'WADA Monitoring / Contamination Risk',
    severity: 'contamination_risk',
    whyProblem:
      'Monitored stimulant often co-contaminated with WADA-prohibited octopamine or oxilofrine.',
  },
  {
    name: 'Yohimbine / Rauwolscine',
    synonyms: ['yohimbine', 'yohimbe', 'yohimbe bark extract', 'alpha yohimbine', 'rauwolscine'],
    category: 'High-Risk Sympathomimetic / Regulatory Warning',
    severity: 'contamination_risk',
    whyProblem:
      'Restricted in several countries (AU/EU/CA); highly variable alkaloid dosing causes anxiety, tachycardia, and label-compliance failures.',
  },
  {
    name: 'Hordenine / Phenylethylamine',
    synonyms: ['hordenine', 'phenylethylamine', 'beta-phenylethylamine', 'pea stimulant'],
    category: 'Sympathomimetic / Cross-Contamination Risk',
    severity: 'contamination_risk',
    whyProblem:
      'Appears on multiple sport-federation watchlists (NCAA/DoD) and may cross-react or carry prohibited amine impurities.',
  },
  {
    name: 'Mucuna Pruriens / L-Dopa',
    synonyms: ['mucuna pruriens', 'l-dopa', 'velvet bean extract'],
    category: 'Contamination / Endocrine Caution',
    severity: 'contamination_risk',
    whyProblem:
      'Dopamine-precursor herb often blended into proprietary "HGH/test" formulas with high adulteration risk.',
  },
  {
    name: 'Deer Antler Velvet (IGF-1 claims)',
    synonyms: ['deer antler velvet', 'velvet antler extract'],
    category: 'Contamination / WADA S2 IGF-1 Risk',
    severity: 'contamination_risk',
    whyProblem:
      'Marketed as an IGF-1 source; WADA warns athletes that contaminated deer antler batches can trigger S2 doping violations.',
  },
  {
    name: 'Ecdysterone / Turkesterone (Unverified Botanical Anabolics)',
    synonyms: ['ecdysterone', '20-hydroxyecdysone', 'turkesterone', 'ajuga turkestanica'],
    category: 'Contamination / Athletic Watchlist Caution',
    severity: 'contamination_risk',
    whyProblem:
      'Potentially adulterated or inaccurately labeled plant ecdysteroids under ongoing sports-nutrition scrutiny; not prohibited individually unless spiked.',
  },

  // --- ADDITIONAL WADA 2026 S2 / S4 / S7 / S8 / S9 / P1 CLASSES ---
  {
    name: 'AOD-9604 / CJC-1295 / TB-500 / Growth Hormone Peptides',
    synonyms: [
      'aod-9604',
      'aod9604',
      'hgh 176-191',
      'cjc-1295',
      'cjc-1293',
      'sermorelin',
      'tesamorelin',
      'ipamorelin',
      'hexarelin',
      'ghrp-2',
      'ghrp-6',
      'pralmorelin',
      'tb-500',
      'thymosin beta-4',
      'igf-1',
      'mecasermin',
    ],
    wadaCode: 'S2',
    prohibitedScope: 'At All Times (In- & Out-of-Competition)',
    specifiedStatus: 'Non-Specified Substance',
    category: 'WADA S2 Peptide Hormones, Growth Factors & Mimetics',
    severity: 'banned',
    whyProblem:
      'Prohibited at all times under WADA 2026 Section S2 (Peptide Hormones, Growth Factors, Related Substances, and Mimetics).',
  },
  {
    name: 'Meldonium / AICAR / BAM15 / MOTS-c / Trimetazidine',
    synonyms: ['meldonium', 'mildronate', 'aicar', 'bam15', 'mots-c', 'trimetazidine', 'follistatin', 'ace-031', '6-oxo'],
    wadaCode: 'S4.4',
    prohibitedScope: 'At All Times (In- & Out-of-Competition)',
    specifiedStatus: 'Non-Specified Substance',
    category: 'WADA S4 Metabolic & Hormone Modulator',
    severity: 'banned',
    whyProblem:
      'Explicitly prohibited metabolic modulator under WADA 2026 Section S4.',
  },
  {
    name: 'THC / Cannabis Extracts',
    synonyms: ['thc', 'tetrahydrocannabinol', 'delta-9-thc', 'delta-8-thc', 'cannabis extract', 'marijuana', 'hashish'],
    wadaCode: 'S8',
    prohibitedScope: 'In-Competition Only',
    specifiedStatus: 'Specified Substance (Substance of Abuse)',
    category: 'WADA S8 Cannabinoids',
    severity: 'banned',
    whyProblem:
      'Prohibited In-Competition under WADA 2026 Section S8 (pure Cannabidiol/CBD is excepted, but cannabis/THC extracts trigger doping violations).',
  },
  {
    name: 'Tramadol / Prohibited Narcotics',
    synonyms: ['tramadol', 'morphine', 'oxycodone', 'hydrocodone', 'fentanyl', 'buprenorphine', 'methadone', 'diamorphine'],
    wadaCode: 'S7',
    prohibitedScope: 'In-Competition Only',
    specifiedStatus: 'Specified Substance',
    category: 'WADA S7 Prohibited Narcotic',
    severity: 'banned',
    whyProblem:
      'Tramadol and listed opioids are prohibited In-Competition under WADA 2026 Section S7.',
  },
  {
    name: 'Oral / Injectable Glucocorticoids',
    synonyms: ['prednisone', 'prednisolone', 'dexamethasone', 'methylprednisolone', 'betamethasone', 'hydrocortisone', 'cortisone'],
    wadaCode: 'S9',
    prohibitedScope: 'In-Competition Only (Oral/Injectable/Rectal)',
    specifiedStatus: 'Specified Substance',
    category: 'WADA S9 Glucocorticoids',
    severity: 'banned',
    whyProblem:
      'Prohibited In-Competition when administered orally, by injection, or rectally under WADA 2026 Section S9.',
  },
  {
    name: 'Beta-Blockers (Sport-Specific Prohibition)',
    synonyms: ['propranolol', 'atenolol', 'metoprolol', 'bisoprolol', 'carvedilol', 'nadolol', 'nebivolol', 'sotalol'],
    wadaCode: 'P1',
    prohibitedScope: 'Particular Sports (Archery, Shooting, Golf, Motorsport, etc.)',
    specifiedStatus: 'Specified Substance',
    category: 'WADA P1 Beta-Blockers',
    severity: 'banned',
    whyProblem:
      'Prohibited in particular precision and motorsport disciplines under WADA 2026 Section P1.',
  },
];

// Label-level regulatory / adulteration warning phrases (caught via substring / fuzzy scan on full OCR text)
export const CONTAMINATION_LABEL_WARNINGS = [
  {
    pattern: /not\s+for\s+sale\s+in\s+(?:some|certain|all|the\s+(?:uk|eu|us|australia|canada))\s*countries/i,
    label: 'Regulatory Restriction Warning ("Not for sale in some countries")',
    whyProblem: 'Indicates ingredients restricted or banned under regional food/supplement safety laws.',
  },
  {
    pattern: /for\s+research\s+(?:purposes|use)\s+only/i,
    label: 'Grey-Market Notice ("For research purposes only")',
    whyProblem: 'Often used to disguise unapproved SARMs, peptides, or designer stimulants outside food/GMP oversight.',
  },
  {
    pattern: /not\s+for\s+human\s+consumption/i,
    label: 'Illicit Disclaimer ("Not for human consumption")',
    whyProblem: 'Indicates an unregulated research chemical compound unsafe for ingestion.',
  },
  {
    pattern: /banned\s+substance\s+warning|may\s+cause\s+(?:a\s+)?positive\s+(?:drug|doping)\s+test/i,
    label: 'Positive Drug-Test Label Warning',
    whyProblem: 'Manufacturer explicitly warns the formula may fail competitive anti-doping screening.',
  },
  {
    pattern: /prohibited\s+in\s+(?:competitive|tested)\s+sport/i,
    label: 'Competition Prohibition Notice',
    whyProblem: 'Product discloses presence of sport-prohibited compounds.',
  },
];

// Build searchable flat entries
const FLAT_TARGETS = BANNED_SUBSTANCES.flatMap((entry) => [
  { term: entry.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(), entry },
  ...entry.synonyms.map((syn) => ({
    term: syn.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(),
    entry,
  })),
]).filter((x) => x.term.length >= 3);

function fixOcrTyposForMatch(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/\|/g, 'l')
    .replace(/\b0(?=[a-z]{2,})/g, 'o')
    .replace(/(?<=[a-z])0(?=[a-z])/g, 'o')
    .replace(/(?<=[0-9])o(?=[0-9])/g, '0')
    .replace(/(?<=[a-z])1(?=[a-z])/g, 'l')
    .replace(/(?<=[a-z])5(?=[a-z])/g, 's')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levSim(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return 1 - dp[m][n] / Math.max(m, n);
}

/**
 * Matches an ingredient token against banned & contamination-risk database using:
 *   1. Exact / normalized alias lookup (fixes 0/O, 1/l, 5/S like "0starine" or "LGD 4O33")
 *   2. Substring word-boundary match for longer compounds
 *   3. Fuzzy Levenshtein similarity >= threshold (default 0.85)
 */
export function matchBannedOrContamination(rawToken, threshold = 0.85) {
  const clean = fixOcrTyposForMatch(rawToken);
  if (!clean || clean.length < 3) return null;

  // Strip trailing dosage metrics e.g. "ostarine 20mg" -> "ostarine"
  const cleanNoDose = clean
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ug|g|ml|iu|%)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const candidates = cleanNoDose && cleanNoDose !== clean ? [cleanNoDose, clean] : [clean];

  let best = null;
  let bestScore = 0;

  for (const probe of candidates) {
    for (const target of FLAT_TARGETS) {
      if (probe === target.term) {
        return {
          ...target.entry,
          matchedTerm: target.term,
          similarity: 1.0,
        };
      }
      if (target.term.length >= 4) {
        const regex = new RegExp(`\\b${target.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
        if (regex.test(probe)) {
          return {
            ...target.entry,
            matchedTerm: target.term,
            similarity: 0.96,
          };
        }
      }
      if (Math.abs(probe.length - target.term.length) <= 3) {
        const sim = levSim(probe, target.term);
        if (sim >= threshold && sim > bestScore) {
          bestScore = sim;
          best = {
            ...target.entry,
            matchedTerm: target.term,
            similarity: Math.round(sim * 100) / 100,
          };
        }
      }
    }
  }

  return best;
}

/**
 * Scans full OCR text for both banned/contamination ingredients and label warnings
 * such as "not for sale in some countries".
 */
export function scanTextForBannedAndContamination(rawText, tokens = []) {
  const bannedDetected = [];
  const contaminationDetected = [];
  const seenNames = new Set();

  const candidateTokens =
    Array.isArray(tokens) && tokens.length > 0
      ? tokens
      : String(rawText || '')
          .split(/[,;\n()[\]|•]+/)
          .map((s) => s.trim())
          .filter(Boolean);

  for (const tok of candidateTokens) {
    const hit = matchBannedOrContamination(tok, 0.85);
    if (!hit || seenNames.has(hit.name)) continue;
    seenNames.add(hit.name);
    const record = {
      name: hit.name,
      matchedToken: tok,
      category: hit.category,
      wadaCode: hit.wadaCode || (hit.category?.match(/\b(S\d(?:\.\d)?|P1)\b/)?.[1] || null),
      prohibitedScope:
        hit.prohibitedScope ||
        (/\bS[6789]\b/.test(hit.category || '')
          ? 'In-Competition Only'
          : /\bP1\b/.test(hit.category || '')
          ? 'Particular Sports'
          : 'At All Times (In- & Out-of-Competition)'),
      specifiedStatus:
        hit.specifiedStatus ||
        (/\b(S1|S2|S4\.3|S4\.4|S6\.A)\b/.test(hit.category || '')
          ? 'Non-Specified Substance'
          : 'Specified Substance'),
      severity: hit.severity,
      whyProblem: hit.whyProblem,
      similarity: hit.similarity,
    };
    if (hit.severity === 'banned') {
      bannedDetected.push(record);
    } else {
      contaminationDetected.push(record);
    }
  }

  // Also scan rawText directly for multi-word label warnings ("not for sale in some countries", etc.)
  const text = String(rawText || '');
  for (const warn of CONTAMINATION_LABEL_WARNINGS) {
    if (warn.pattern.test(text) && !seenNames.has(warn.label)) {
      seenNames.add(warn.label);
      contaminationDetected.push({
        name: warn.label,
        matchedToken: warn.label,
        category: 'Label Regulatory Warning',
        wadaCode: null,
        prohibitedScope: 'Cross-Contamination Risk',
        specifiedStatus: null,
        severity: 'contamination_risk',
        whyProblem: warn.whyProblem,
        similarity: 1.0,
      });
    }
  }

  return {
    bannedDetected,
    contaminationDetected,
    disclaimer: BANNED_LIST_DISCLAIMER,
  };
}

/**
 * Computes the structured 4-state WADA 2026 Compliance Assessment (Main GymScan USP):
 *  - WADA_PROHIBITED: Explicit WADA S0-S9 / P1 substance detected
 *  - POTENTIALLY_PROHIBITED_RISK: Contamination risk, hidden proprietary blend, or 2026 Monitoring Program stimulant
 *  - INGREDIENTS_UNAVAILABLE: No verified ingredient list available — NEVER assumes WADA clean
 *  - NO_WADA_PROHIBITED_DETECTED: Disclosed ingredients screened clean against WADA 2026 reference list
 */
export function evaluateWadaCompliance({
  ingredients = [],
  proprietaryBlends = [],
  bannedDetected = [],
  contaminationDetected = [],
  missingBackPanel = false,
  catalogMatchUsed = false,
  rawText = '',
} = {}) {
  const ingCount = Array.isArray(ingredients) ? ingredients.filter((i) => String(i || '').trim()).length : 0;
  const hasProhibited = Array.isArray(bannedDetected) && bannedDetected.length > 0;
  const monitoringNotices = [];

  const textPool = [
    rawText,
    ...(Array.isArray(ingredients) ? ingredients.map((i) => (typeof i === 'string' ? i : i?.raw || i?.name || '')) : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  for (const mon of WADA_2026_MONITORING_SUBSTANCES) {
    const matched = mon.synonyms.some((syn) => new RegExp(`\\b${syn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(textPool));
    if (matched) {
      monitoringNotices.push({
        name: mon.name,
        wadaStatus: mon.wadaStatus,
        note: mon.note,
      });
    }
  }

  const hasHiddenBlends = Array.isArray(proprietaryBlends) && proprietaryBlends.some((b) => !b?.totalAmount);
  const hasContam = Array.isArray(contaminationDetected) && contaminationDetected.length > 0;

  if (hasProhibited) {
    return {
      status: 'WADA_PROHIBITED',
      badgeLabel: 'WADA PROHIBITED DETECTED',
      headline: `${bannedDetected.length} WADA 2026 prohibited substance(s) found on label`,
      subtext:
        'Do not consume if subject to anti-doping testing. Listed compounds violate the 2026 WADA Prohibited List.',
      prohibitedMatches: bannedDetected,
      riskMatches: contaminationDetected,
      monitoringNotices,
      ingredientsUnavailable: false,
      listVersion: `${WADA_2026_METADATA.version} (${WADA_2026_METADATA.effectiveDate})`,
      disclaimer: BANNED_LIST_DISCLAIMER,
    };
  }

  if (ingCount === 0 || (missingBackPanel && ingCount === 0)) {
    return {
      status: 'INGREDIENTS_UNAVAILABLE',
      badgeLabel: 'WADA UNVERIFIED — NO INGREDIENTS READ',
      headline: 'WADA status cannot be verified without an ingredient list',
      subtext:
        'No ingredients were extracted from this photo. GymScan never assumes a product is WADA clean when ingredients are unavailable.',
      prohibitedMatches: [],
      riskMatches: [],
      monitoringNotices,
      ingredientsUnavailable: true,
      listVersion: `${WADA_2026_METADATA.version} (${WADA_2026_METADATA.effectiveDate})`,
      disclaimer: BANNED_LIST_DISCLAIMER,
    };
  }

  if (hasContam || hasHiddenBlends) {
    const riskReasons = [
      ...contaminationDetected,
      ...(hasHiddenBlends
        ? [
            {
              name: 'Undisclosed Proprietary Blend Doses',
              category: 'Potentially Prohibited / Hidden-Dose Risk',
              prohibitedScope: 'Requires Batch Verification',
              whyProblem:
                'Proprietary blends hide exact ingredient milligram amounts and can mask stimulant or herbal adulteration risks.',
            },
          ]
        : []),
    ];
    return {
      status: 'POTENTIALLY_PROHIBITED_RISK',
      badgeLabel: 'POTENTIAL RISK / CAUTION FOR TESTED ATHLETES',
      headline: 'Contains watchlist, cross-contamination, or hidden-blend risks',
      subtext:
        'No explicit WADA S0–S9 ban matched directly, but botanical adulteration risk, regulatory warnings, or undisclosed blend amounts require batch-level verification (Informed-Sport / NSF).',
      prohibitedMatches: [],
      riskMatches: riskReasons,
      monitoringNotices,
      ingredientsUnavailable: false,
      listVersion: `${WADA_2026_METADATA.version} (${WADA_2026_METADATA.effectiveDate})`,
      disclaimer: BANNED_LIST_DISCLAIMER,
    };
  }

  return {
    status: 'NO_WADA_PROHIBITED_DETECTED',
    badgeLabel: catalogMatchUsed
      ? 'NO WADA BANS ON REFERENCE LABEL (VERIFY BATCH)'
      : 'NO WADA 2026 PROHIBITED SUBSTANCES FOUND',
    headline: catalogMatchUsed
      ? 'Reference formulation contains no WADA 2026 prohibited ingredients'
      : 'No WADA 2026 prohibited substances detected in disclosed ingredients',
    subtext: catalogMatchUsed
      ? 'Screened against the matched product formulation. Tested athletes should still upload the physical tub back panel or verify Informed-Sport/NSF certification.'
      : 'All disclosed ingredients screened negative against WADA 2026 S0–S9 & P1 lists. Always confirm batch-specific anti-doping certification.',
    prohibitedMatches: [],
    riskMatches: [],
    monitoringNotices,
    ingredientsUnavailable: false,
    listVersion: `${WADA_2026_METADATA.version} (${WADA_2026_METADATA.effectiveDate})`,
    disclaimer: BANNED_LIST_DISCLAIMER,
  };
}
