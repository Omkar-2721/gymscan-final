import fs from 'node:fs';
import path from 'node:path';
import { scanTextForBannedAndContamination, evaluateWadaCompliance } from '../src/data/bannedSubstances.js';

const WADA_LABELED_SET = [
  // Prohibited / contamination substances (expected_prohibited = 1)
  { token: 'DMAA (1,3-Dimethylamylamine)', expected_flag: 1, group: 'WADA S6 Stimulant' },
  { token: '0starine', expected_flag: 1, group: 'WADA S1 SARM (OCR typo)' },
  { token: 'MK-2866', expected_flag: 1, group: 'WADA S1 SARM alias' },
  { token: 'Ligandrol (LGD-4033)', expected_flag: 1, group: 'WADA S1 SARM' },
  { token: 'GW-501516 (Cardarine)', expected_flag: 1, group: 'WADA S4 Metabolic Modulator' },
  { token: 'BPC-157', expected_flag: 1, group: 'WADA S0 Peptide' },
  { token: 'Meldonium', expected_flag: 1, group: 'WADA S4 Metabolic Modulator' },
  { token: 'Ephedrine', expected_flag: 1, group: 'WADA S6 Stimulant' },
  { token: 'Octodrine (DMHA)', expected_flag: 1, group: 'WADA S6 Stimulant' },
  { token: 'Higenamine', expected_flag: 1, group: 'WADA S3 Beta-2 Agonist' },
  { token: 'Citrus Aurantium (Synephrine)', expected_flag: 1, group: 'WADA Monitoring / Risk' },
  { token: 'Yohimbine Bark Extract', expected_flag: 1, group: 'Grey-market Contamination Risk' },
  // Permitted sports nutrition ingredients (expected_flag = 0)
  { token: 'Whey Protein Isolate', expected_flag: 0, group: 'Permitted Protein' },
  { token: 'Creatine Monohydrate', expected_flag: 0, group: 'Permitted Ergogenic' },
  { token: 'Beta-Alanine', expected_flag: 0, group: 'Permitted Ergogenic' },
  { token: 'L-Citrulline Malate', expected_flag: 0, group: 'Permitted Ergogenic' },
  { token: '100% Wholegrain Rolled Oats', expected_flag: 0, group: 'Permitted Grain' },
  { token: 'Omega-3 Fish Oil (EPA/DHA)', expected_flag: 0, group: 'Permitted Lipid' },
  { token: 'Vitamin D3 (Cholecalciferol)', expected_flag: 0, group: 'Permitted Vitamin' },
  { token: 'Caffeine Anhydrous', expected_flag: 0, group: 'WADA Permitted Monitoring' },
  { token: 'L-Theanine', expected_flag: 0, group: 'Permitted Amino' },
  { token: 'Cannabidiol (CBD Isolate)', expected_flag: 0, group: 'WADA 2026 S8 CBD Exception' },
  { token: 'Magnesium Bisglycinate', expected_flag: 0, group: 'Permitted Mineral' },
  { token: 'Stevia Leaf Extract', expected_flag: 0, group: 'Permitted Sweetener' },
];

const rows = ['token,group,expected_flag,detected_flag,wada_status,correct'];
let tp = 0, fp = 0, tn = 0, fn = 0;

for (const item of WADA_LABELED_SET) {
  const scan = scanTextForBannedAndContamination(item.token, [item.token]);
  const wada = evaluateWadaCompliance({
    ingredients: [{ raw: item.token, name: item.token, badge: scan.bannedDetected.length ? 'BANNED' : 'SAFE' }],
    bannedDetected: scan.bannedDetected,
    contaminationDetected: scan.contaminationDetected,
    rawText: item.token,
  });
  const detected =
    scan.bannedDetected.length > 0 ||
    scan.contaminationDetected.length > 0 ||
    wada.status === 'WADA_PROHIBITED' ||
    wada.status === 'POTENTIALLY_PROHIBITED_RISK'
      ? 1
      : 0;

  if (item.expected_flag === 1 && detected === 1) tp++;
  else if (item.expected_flag === 0 && detected === 1) fp++;
  else if (item.expected_flag === 0 && detected === 0) tn++;
  else fn++;

  rows.push(
    `"${item.token.replace(/"/g, '""')}","${item.group}",${item.expected_flag},${detected},"${wada.status}",${item.expected_flag === detected}`
  );
}

const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
const accuracy = (tp + tn) / WADA_LABELED_SET.length;

const outPath = path.resolve('ml-service/artifacts/wada_eval.csv');
fs.writeFileSync(outPath, rows.join('\n') + '\n', 'utf-8');

console.log('\n=== WADA 2026 INGREDIENT MATCHING EVALUATION (n=' + WADA_LABELED_SET.length + ') ===');
console.log(`TP=${tp}, FP=${fp}, TN=${tn}, FN=${fn}`);
console.log(`Accuracy=${accuracy.toFixed(4)} | Precision=${precision.toFixed(4)} | Recall=${recall.toFixed(4)} | F1=${f1.toFixed(4)}`);
console.log(`Saved -> ${outPath}`);
