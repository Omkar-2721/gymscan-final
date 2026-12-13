/**
 * Verification for 3 x ~8 MB phone photo compression, 30mb limit / friendly 413 error,
 * and GEMINI_MODEL -> gemini-3.8-flash -> gemini-3.5-flash-lite fallback order.
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createApp } from '../../server/index.js';
import { buildGeminiModelOrder } from '../../server/routes/scan.js';
import {
  prepareImagesForExtractRequest,
  compressImageForExtract,
  estimateDataUrlBytes,
  MAX_EXTRACT_PHOTO_BYTES,
  MAX_EXTRACT_REQUEST_BYTES,
  PAYLOAD_TOO_LARGE_MSG,
} from '../../src/scan/extractor.js';
import { analyzeNormalizedProduct } from '../../src/scan/analyzer.js';
import { normalizeExtractedIngredients } from '../../src/scan/normalizer.js';

const ML_PYTHON = fs.existsSync(path.resolve('ml-service/.venv/Scripts/python.exe'))
  ? path.resolve('ml-service/.venv/Scripts/python.exe')
  : 'python';

function generateThree8MbPhotosAndCompress(tmpDir) {
  const pyScript = `
import io, os, json, random
from PIL import Image, ImageDraw, ImageFont

os.makedirs(r'${tmpDir.replace(/\\/g, '\\\\')}', exist_ok=True)
rng = random.Random(42)

# Build 3 genuinely ~8 MB 12MP phone photos (4032x3024) with fine sensor-grain background + sharp label box
meta = []
for idx in range(3):
    w, h = 4032, 3024
    # Full sensor-grain textured frame (~8.0-8.5 MB per photo) + EXIF orientation on photo 2
    tile = bytes(rng.randint(145, 255) for _ in range(1024 * 1024 * 3))
    timg = Image.frombytes('RGB', (1024, 1024), tile)
    img = Image.new('RGB', (w, h), (240, 240, 240))
    for yy in range(0, h, 1024):
        for xx in range(0, w, 1024):
            img.paste(timg, (xx, yy))
    d = ImageDraw.Draw(img)
    d.rectangle([500, 350, 3532, 2674], fill=(255, 255, 255), outline=(20, 20, 20), width=12)
    text_lines = [
        'OPTIMUM NUTRITION GOLD STANDARD WHEY',
        'Supplement Facts - Serving Size: 31g',
        'Calories: 120 kcal | Protein: 24g | Carbs: 3g | Sugar: 1g | Fat: 1.5g',
        'Ingredients: Whey Protein Isolate, Whey Protein Concentrate, Cocoa Powder, Sunflower Lecithin, Sucralose.',
    ] if idx != 0 else [
        'OPTIMUM NUTRITION',
        'GOLD STANDARD 100% WHEY',
        'DOUBLE RICH CHOCOLATE 2 LB',
        '24G PROTEIN | 5.5G BCAAS',
    ]
    y = 650
    for ln in text_lines:
        d.text((620, y), ln, fill=(10, 10, 10))
        y += 240

    raw_path = os.path.join(r'${tmpDir.replace(/\\/g, '\\\\')}', f'phone_photo_{idx+1}.jpg')
    img.save(raw_path, format='JPEG', quality=100, subsampling=0)
    # If high-res JPEG compresses tightly below 7.5MB due to white box, save high-res TIFF/PNG (~8MB) as raw phone export
    if os.path.getsize(raw_path) < 7 * 1024 * 1024:
        raw_path = os.path.join(r'${tmpDir.replace(/\\/g, '\\\\')}', f'phone_photo_{idx+1}.png')
        img.resize((4032, 3024)).save(raw_path, compress_level=1)
    raw_sz = os.path.getsize(raw_path)

    if idx == 0:
        img.resize((640, 480)).save(os.path.join(r'${tmpDir.replace(/\\/g, '\\\\')}', 'small_label.png'))

    meta.append({'idx': idx+1, 'raw_path': raw_path, 'raw_bytes': raw_sz, 'orig_w': w, 'orig_h': h})

print(json.dumps({'photos': meta, 'small_path': os.path.join(r'${tmpDir.replace(/\\/g, '\\\\')}', 'small_label.png')}))
`;
  const rawOut = execFileSync(ML_PYTHON, ['-c', pyScript], { encoding: 'utf-8' });
  return JSON.parse(rawOut.trim());
}

function encodeImageWithPillow({ srcPath, maxSide, quality }) {
  const pyCode = `
import base64, io, json
from PIL import Image, ImageOps
img = Image.open(r'${srcPath.replace(/\\/g, '\\\\')}')
img = ImageOps.exif_transpose(img).convert('RGB')
w, h = img.size
scale = min(1.0, ${maxSide} / max(w, h))
nw, nh = max(1, round(w * scale)), max(1, round(h * scale))
if scale < 1.0:
    img = img.resize((nw, nh), Image.Resampling.LANCZOS)
buf = io.BytesIO()
img.save(buf, format='JPEG', quality=int(round(${quality} * 100)))
b64 = base64.b64encode(buf.getvalue()).decode('ascii')
print(json.dumps({'dataUrl': 'data:image/jpeg;base64,' + b64, 'w': nw, 'h': nh}))
`;
  return JSON.parse(execFileSync(ML_PYTHON, ['-c', pyCode], { encoding: 'utf-8', maxBuffer: 25 * 1024 * 1024 }).trim());
}

async function main() {
  const tmpDir = path.resolve('tests/scan-e2e/.tmp-large');
  try {
    console.log('\n========================================================================================================');
    console.log('GYMSCAN LARGE PHOTO COMPRESSION (3 x ~8 MB), 413 LIMIT & GEMINI MODEL FALLBACK VERIFICATION');
    console.log('========================================================================================================');

    // 1. Generate 3 ~8MB raw high-res PNG photos & 1 small 640x480 photo
    const gen = generateThree8MbPhotosAndCompress(tmpDir);
    const totalRawBytes = gen.photos.reduce((a, p) => a + p.raw_bytes, 0);
    console.log('Generated 3 phone photos:');
    for (const p of gen.photos) {
      console.log(`  Photo ${p.idx}: ${p.orig_w}x${p.orig_h}, raw size = ${(p.raw_bytes / (1024 * 1024)).toFixed(2)} MB`);
      assert.ok(p.raw_bytes >= 5 * 1024 * 1024, `Expected large ~8MB test photo, got ${p.raw_bytes}`);
    }
    console.log(`  Combined raw 3-photo total = ${(totalRawBytes / (1024 * 1024)).toFixed(2)} MB`);

    // 2. Compress using exact client algorithm (maxSide=1800, quality 0.82 -> 0.75 -> 0.68 -> 0.6, <700KB/photo, <6MB req)
    const dimMap = new Map();
    const prepared = await prepareImagesForExtractRequest(
      gen.photos.map((p) => p.raw_path),
      {
        customEncodeFn: async (srcPath, { maxSide, quality }) => {
          const out = encodeImageWithPillow({ srcPath, maxSide, quality });
          dimMap.set(srcPath, `${out.w}x${out.h}`);
          return out.dataUrl;
        },
      }
    );

    console.log('\nClient Canvas Compression Output (BEFORE sending to /api/scan/extract):');
    prepared.stats.perPhotoBytes.forEach((b, i) => {
      const dims = dimMap.get(gen.photos[i].raw_path);
      const kb = (b / 1024).toFixed(1);
      console.log(`  Compressed Photo ${i + 1}: ${dims}, size = ${kb} KB, quality = ${prepared.stats.qualitiesUsed[i]}`);
      assert.ok(b <= MAX_EXTRACT_PHOTO_BYTES, `Photo ${i + 1} (${b} B) exceeded 700 KB limit!`);
    });
    const reqMb = (prepared.stats.totalRequestBytes / (1024 * 1024)).toFixed(2);
    console.log(`  Total JSON request payload size: ${prepared.stats.totalRequestBytes} bytes (${reqMb} MB) [Limit: 6.00 MB]`);
    assert.ok(prepared.stats.totalRequestBytes < MAX_EXTRACT_REQUEST_BYTES, 'Total request exceeded 6 MB!');

    // Verify small 640x480 image is NOT upscaled
    let smallDims = null;
    await compressImageForExtract(gen.small_path, {
      customEncodeFn: async (srcPath, { maxSide, quality }) => {
        const out = encodeImageWithPillow({ srcPath, maxSide, quality });
        smallDims = `${out.w}x${out.h}`;
        return out.dataUrl;
      },
    });
    assert.equal(smallDims, '640x480', 'Small photo must NOT be upscaled!');
    console.log(`  Small photo no-upscale check (640x480): ${smallDims} -> PASS`);

    // 3. Test Express server with 30mb limit + friendly 413 + GEMINI_MODEL fallback order
    process.env.DEV_SKIP_AUTH = 'true';
    process.env.GEMINI_MODEL = 'gemini-custom-test-404';
    const expectedOrder = buildGeminiModelOrder(process.env.GEMINI_MODEL);
    assert.deepEqual(expectedOrder, ['gemini-custom-test-404', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']);
    console.log(`\nModel fallback order check: ${expectedOrder.join(' -> ')} -> PASS`);

    const app = createApp();
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(5019, '127.0.0.1', r));

    try {
      // 3a. Verify compressed 3-photo (~24MB raw -> <2MB compressed) request is accepted inside 30mb limit cleanly
      const bodyPayload = JSON.stringify({ images: prepared.images });
      const resSmall = await fetch('http://127.0.0.1:5019/api/scan/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: bodyPayload,
      });
      // In offline sandbox without real Gemini API key, returns 503 no_key (NOT 413 entity too large!)
      assert.notEqual(resSmall.status, 413, 'Compressed 3-photo upload must NOT trigger 413!');
      console.log(`  POST /api/scan/extract with compressed 3-photo request (${reqMb} MB): HTTP ${resSmall.status} (NOT 413) -> PASS`);

      // 3b. Verify an oversized >30MB request returns friendly 413 JSON message
      const hugeChunk = 'A'.repeat(31 * 1024 * 1024);
      const resHuge = await fetch('http://127.0.0.1:5019/api/scan/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: `{"images":["data:image/jpeg;base64,${hugeChunk}"]}`,
      });
      const hugeJson = await resHuge.json();
      assert.equal(resHuge.status, 413, `Expected 413, got ${resHuge.status}`);
      assert.equal(hugeJson.errorCode, 'payload_too_large');
      assert.equal(hugeJson.reason, PAYLOAD_TOO_LARGE_MSG);
      console.log(`  Oversized >30 MB request check: HTTP ${resHuge.status} -> "${hugeJson.reason}" -> PASS`);

      // 3c. Simulate Gemini extraction success returning modelUsed + confirm analyzer preserves modelUsed in Scan details
      const simulatedGeminiExtract = {
        isProductLabel: true,
        photoTypes: ['front', 'ingredients_panel', 'nutrition_table'],
        productName: 'Optimum Nutrition Gold Standard 100% Whey',
        nameSource: 'Read from label',
        brand: 'Optimum Nutrition',
        category: 'Whey Blend',
        frontClaims: ['24g Protein'],
        ingredients: [
          'Whey Protein Isolate',
          'Whey Protein Concentrate',
          'Cocoa Powder',
          'Sunflower Lecithin',
          'Sucralose',
        ],
        servingSize: '31g',
        protein_g: 24,
        sugar_g: 1,
        nutritionPerServing: { calories: 120, protein_g: 24, carbs_g: 3, sugar_g: 1, fat_g: 1.5 },
        engineUsed: 'gemini:gemini-3.8-flash',
        modelUsed: 'gemini-3.8-flash',
        requestStats: prepared.stats,
      };
      const analyzed = await analyzeNormalizedProduct({
        extracted: simulatedGeminiExtract,
        normalized: normalizeExtractedIngredients(simulatedGeminiExtract.ingredients),
        useMLService: false,
      });
      assert.equal(analyzed.scoreBlocked, false);
      assert.equal(analyzed.debugInfo.modelUsed, 'gemini-3.8-flash');
      console.log(
        `  End-to-end 3-photo Scan Result: name="${analyzed.name}", score=${analyzed.purityScore}/100, model="${analyzed.debugInfo.modelUsed}", requestSize=${reqMb} MB -> PASS`
      );
    } finally {
      await new Promise((r) => srv.close(r));
      delete process.env.GEMINI_MODEL;
    }

    console.log('========================================================================================================\n');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
