/**
 * Barcode Detection (Native BarcodeDetector + multi-pass rotated/cropped @zxing/browser fallback)
 * and Open Food Facts v2 API + Curated Supplement Barcode Registry Lookup.
 */
import {
  lookupLocalBarcodeCatalog,
  normalizeBarcodeVariants,
} from '../data/barcodeCatalog.js';

let nativeDetectorPromise = null;
let zxingReaderPromise = null;

const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

async function getNativeBarcodeDetector() {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) {
    return null;
  }
  if (!nativeDetectorPromise) {
    nativeDetectorPromise = (async () => {
      try {
        const supported = await window.BarcodeDetector.getSupportedFormats();
        const formats = SUPPORTED_FORMATS.filter((f) => supported.includes(f));
        return new window.BarcodeDetector({
          formats: formats.length > 0 ? formats : undefined,
        });
      } catch (e) {
        return new window.BarcodeDetector();
      }
    })();
  }
  return nativeDetectorPromise;
}

async function getZxingReader() {
  if (!zxingReaderPromise) {
    zxingReaderPromise = import('@zxing/browser').then(
      ({ BrowserMultiFormatReader }) => new BrowserMultiFormatReader()
    );
  }
  return zxingReaderPromise;
}

function buildBarcodeProbeCanvases(sourceEl) {
  if (typeof document === 'undefined') return [];
  const w = sourceEl instanceof HTMLCanvasElement ? sourceEl.width : sourceEl.naturalWidth || sourceEl.width;
  const h = sourceEl instanceof HTMLCanvasElement ? sourceEl.height : sourceEl.naturalHeight || sourceEl.height;
  if (!w || !h) return [];

  const canvases = [];

  // Pass A: High-contrast grayscale canvas (helps metallic/curved supplement tubs)
  const hc = document.createElement('canvas');
  hc.width = w;
  hc.height = h;
  const hctx = hc.getContext('2d');
  hctx.filter = 'grayscale(100%) contrast(165%) brightness(106%)';
  hctx.drawImage(sourceEl, 0, 0, w, h);
  canvases.push(hc);

  // Pass B: 90-degree clockwise rotation (vertical tub barcodes)
  const rot = document.createElement('canvas');
  rot.width = h;
  rot.height = w;
  const rctx = rot.getContext('2d');
  rctx.translate(h / 2, w / 2);
  rctx.rotate(Math.PI / 2);
  rctx.filter = 'grayscale(100%) contrast(155%)';
  rctx.drawImage(sourceEl, -w / 2, -h / 2, w, h);
  canvases.push(rot);

  // Pass C: Center zoom strip (helps small barcodes captured from normal reading distance)
  if (w >= 320 && h >= 240) {
    const cropW = Math.round(w * 0.72);
    const cropH = Math.round(h * 0.55);
    const zoom = document.createElement('canvas');
    zoom.width = Math.min(1400, cropW * 2);
    zoom.height = Math.min(1000, cropH * 2);
    const zctx = zoom.getContext('2d');
    zctx.imageSmoothingEnabled = false;
    zctx.filter = 'grayscale(100%) contrast(160%)';
    zctx.drawImage(
      sourceEl,
      Math.round((w - cropW) / 2),
      Math.round((h - cropH) / 2),
      cropW,
      cropH,
      0,
      0,
      zoom.width,
      zoom.height
    );
    canvases.push(zoom);
  }

  return canvases;
}

async function decodeZxingFromElement(reader, el) {
  let imgEl = el;
  if (el instanceof HTMLCanvasElement) {
    const dataUrl = el.toDataURL('image/png');
    imgEl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = dataUrl;
    });
  }
  const result = await reader.decodeFromImageElement(imgEl);
  return result?.getText ? String(result.getText()).trim() : null;
}

/**
 * Attempts to detect a product barcode from a Canvas, Image element, or Data URL.
 * Runs native BarcodeDetector + multi-pass rotated/zoomed @zxing/browser fallback.
 * @returns {Promise<string|null>}
 */
export async function detectBarcodeFromCanvasOrImage(elementOrDataUrl) {
  let targetEl = elementOrDataUrl;

  if (typeof elementOrDataUrl === 'string') {
    targetEl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode image for barcode check'));
      img.src = elementOrDataUrl;
    });
  }

  // 1. Native BarcodeDetector API (fast hardware-backed path on Chrome/Android/Edge)
  try {
    const detector = await getNativeBarcodeDetector();
    if (detector) {
      const codes = await detector.detect(targetEl);
      if (codes && codes.length > 0 && codes[0].rawValue) {
        return String(codes[0].rawValue).trim();
      }
    }
  } catch (_) {
    // Fall through to @zxing/browser
  }

  // 2. Multi-pass @zxing/browser fallback (full frame -> contrast -> 90deg -> zoomed center)
  try {
    const reader = await getZxingReader();
    try {
      const directHit = await decodeZxingFromElement(reader, targetEl);
      if (directHit) return directHit;
    } catch (_) {}

    const probeCanvases = buildBarcodeProbeCanvases(targetEl);
    for (const c of probeCanvases) {
      try {
        const hit = await decodeZxingFromElement(reader, c);
        if (hit) return hit;
      } catch (_) {}
    }
  } catch (_) {
    // No barcode detected
  }

  return null;
}

async function queryOpenFoodFactsCode(code) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const product = data?.product;
    if (data?.status !== 1 || !product) return null;
    const ingredientsText = product?.ingredients_text_en || product?.ingredients_text || '';
    const nutriments = product.nutriments || {};
    return {
      code,
      name: product.product_name || product.generic_name || null,
      brand: product.brands || null,
      ingredientsText: ingredientsText.trim(),
      macros: {
        proteinG: nutriments.proteins_serving ?? nutriments.proteins_100g ?? null,
        sugarG: nutriments.sugars_serving ?? nutriments.sugars_100g ?? null,
        carbsG: nutriments.carbohydrates_serving ?? nutriments.carbohydrates_100g ?? null,
        fatG: nutriments.fat_serving ?? nutriments.fat_100g ?? null,
        calories: nutriments['energy-kcal_serving'] ?? nutriments['energy-kcal_100g'] ?? null,
        servingSizeG: parseFloat(product.serving_quantity) || null,
      },
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Queries Open Food Facts API v2 across EAN-13 / UPC-A variants, then falls back
 * cleanly to the curated supplement barcode registry when OFF lacks data or is offline.
 */
export async function lookupBarcodeOpenFoodFacts(barcode) {
  const variants = normalizeBarcodeVariants(barcode);
  const cleanCode = variants[0] || '';
  if (!cleanCode || cleanCode.length < 6) {
    return {
      found: false,
      barcode: cleanCode,
      message: 'Product not in database, scanning label instead',
    };
  }

  for (const variant of variants) {
    const offHit = await queryOpenFoodFactsCode(variant);
    if (offHit && offHit.ingredientsText) {
      return {
        found: true,
        source: 'openfoodfacts',
        barcode: variant,
        name: offHit.name || `Scanned Product (${variant})`,
        brand: offHit.brand || 'Open Food Facts Verified',
        ingredientsText: offHit.ingredientsText,
        macros: offHit.macros,
      };
    }
  }

  const localHit = lookupLocalBarcodeCatalog(cleanCode);
  if (localHit) {
    return localHit;
  }

  return {
    found: false,
    barcode: cleanCode,
    message: 'Product not in database, scanning label instead',
  };
}
