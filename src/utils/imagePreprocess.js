/**
 * Image Preprocessing & Frame Quality Pipeline for Supplement Label OCR.
 * Works identically on raw RGBA pixel buffers in both Browser Canvas and Node.js.
 *
 * Pipeline stages:
 *   1. Scale normalization: downscale > 2000px, upscale small text crops toward ~300 DPI equiv
 *   2. Grayscale luminance conversion
 *   3. Auto-deskew via horizontal text-line projection variance (-6 deg to +6 deg)
 *   4. 3x3 median denoising
 *   5. High-contrast stretch + unsharp sharpening
 *   6. Adaptive thresholding (Sauvola local integral-image + Otsu global fallback)
 */

export const MAX_IMAGE_SIDE = 1450;
export const TARGET_MIN_WIDTH = 1100;

/**
 * Resize raw RGBA buffer using bilinear interpolation.
 */
export function resizeRGBA(srcData, srcW, srcH, dstW, dstH) {
  if (srcW === dstW && srcH === dstH) {
    return new Uint8ClampedArray(srcData);
  }
  const dst = new Uint8ClampedArray(dstW * dstH * 4);
  const xRatio = srcW / dstW;
  const yRatio = srcH / dstH;

  for (let y = 0; y < dstH; y++) {
    const sy = y * yRatio;
    const y0 = Math.min(srcH - 1, Math.floor(sy));
    const y1 = Math.min(srcH - 1, y0 + 1);
    const wy = sy - y0;

    for (let x = 0; x < dstW; x++) {
      const sx = x * xRatio;
      const x0 = Math.min(srcW - 1, Math.floor(sx));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const wx = sx - x0;

      const idx00 = (y0 * srcW + x0) * 4;
      const idx10 = (y0 * srcW + x1) * 4;
      const idx01 = (y1 * srcW + x0) * 4;
      const idx11 = (y1 * srcW + x1) * 4;
      const outIdx = (y * dstW + x) * 4;

      for (let c = 0; c < 3; c++) {
        const top = srcData[idx00 + c] * (1 - wx) + srcData[idx10 + c] * wx;
        const bot = srcData[idx01 + c] * (1 - wx) + srcData[idx11 + c] * wx;
        dst[outIdx + c] = Math.round(top * (1 - wy) + bot * wy);
      }
      dst[outIdx + 3] = 255;
    }
  }
  return dst;
}

/**
 * Computes target dimensions:
 * - Downscale if max(width, height) > 2000
 * - Upscale small labels toward ~300 DPI equivalent (min 1100px wide, capped at 2000px)
 */
export function computeTargetDimensions(width, height, { maxSide = MAX_IMAGE_SIDE, minWidth = TARGET_MIN_WIDTH } = {}) {
  let w = width;
  let h = height;
  const currentMaxSide = Math.max(w, h);

  if (currentMaxSide > maxSide) {
    const scale = maxSide / currentMaxSide;
    w = Math.round(w * scale);
    h = Math.round(h * scale);
  } else if (w < minWidth) {
    const maxScale = w < 420 ? 5.0 : w < 700 ? 3.5 : 2.2;
    const scale = Math.min(maxScale, minWidth / Math.max(1, w), maxSide / Math.max(1, currentMaxSide));
    if (scale > 1.05) {
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
  }

  return { width: Math.max(1, w), height: Math.max(1, h) };
}

/**
 * Convert RGBA buffer to single-channel Uint8Array grayscale.
 */
export function rgbaToGrayscale(rgba, width, height) {
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    gray[i] = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
  }
  return gray;
}

/**
 * Convert grayscale channel back to RGBA Uint8ClampedArray.
 */
export function grayscaleToRGBA(gray, width, height) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
    const v = gray[i];
    rgba[p] = v;
    rgba[p + 1] = v;
    rgba[p + 2] = v;
    rgba[p + 3] = 255;
  }
  return rgba;
}

/**
 * Rotate a grayscale buffer around its center by `angleDeg` degrees (white background fill).
 */
export function rotateGrayscale(gray, width, height, angleDeg) {
  if (Math.abs(angleDeg) < 0.25) return new Uint8Array(gray);
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.cos(rad);
  const sinA = Math.sin(rad);
  const cx = width / 2;
  const cy = height / 2;
  const out = new Uint8Array(width * height);
  out.fill(255);

  for (let y = 0; y < height; y++) {
    const dy = y - cy;
    for (let x = 0; x < width; x++) {
      const dx = x - cx;
      const sx = dx * cosA + dy * sinA + cx;
      const sy = -dx * sinA + dy * cosA + cy;
      const ix = Math.round(sx);
      const iy = Math.round(sy);
      if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
        out[y * width + x] = gray[iy * width + ix];
      }
    }
  }
  return out;
}

/**
 * Estimate skew angle (-6 to +6 deg) using horizontal projection profile variance.
 * Crisp horizontal text lines maximize variance between dark text rows and bright gaps.
 */
export function estimateSkewAngle(gray, width, height) {
  // Sample onto a small grid (~320px wide) for sub-5ms angle search
  const targetW = Math.min(320, width);
  const scale = targetW / width;
  const targetH = Math.max(20, Math.round(height * scale));
  const thumb = new Uint8Array(targetW * targetH);

  for (let y = 0; y < targetH; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < targetW; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      thumb[y * targetW + x] = gray[sy * width + sx];
    }
  }

  let bestAngle = 0;
  let bestScore = -1;
  let zeroScore = 0;

  for (let angle = -6; angle <= 6; angle += 1) {
    const rotated = angle === 0 ? thumb : rotateGrayscale(thumb, targetW, targetH, angle);
    const rowSums = new Float64Array(targetH);
    for (let y = 0; y < targetH; y++) {
      let s = 0;
      const offset = y * targetW;
      for (let x = 0; x < targetW; x++) {
        s += 255 - rotated[offset + x];
      }
      rowSums[y] = s;
    }

    let mean = 0;
    for (let y = 0; y < targetH; y++) mean += rowSums[y];
    mean /= targetH;

    let variance = 0;
    for (let y = 0; y < targetH; y++) {
      const d = rowSums[y] - mean;
      variance += d * d;
    }
    variance /= targetH;

    if (angle === 0) zeroScore = variance;
    if (variance > bestScore) {
      bestScore = variance;
      bestAngle = angle;
    }
  }

  // Only deskew if the rotated projection variance meaningfully beats 0 deg
  if (bestAngle !== 0 && bestScore > zeroScore * 1.04) {
    return bestAngle;
  }
  return 0;
}

/**
 * 3x3 median filter for salt-and-pepper / sensor noise removal while keeping text edges sharp.
 */
export function medianDenoise3x3(gray, width, height) {
  const out = new Uint8Array(gray);
  const win = new Uint8Array(9);

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      let k = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * width;
        for (let dx = -1; dx <= 1; dx++) {
          win[k++] = gray[row + x + dx];
        }
      }
      // Partial insertion sort to find median at index 4
      for (let i = 1; i < 9; i++) {
        const v = win[i];
        let j = i - 1;
        while (j >= 0 && win[j] > v) {
          win[j + 1] = win[j];
          j--;
        }
        win[j + 1] = v;
      }
      out[y * width + x] = win[4];
    }
  }
  return out;
}

/**
 * CLAHE (Contrast Limited Adaptive Histogram Equalization, 8x8 grid with bilinear interpolation)
 * + subtle unsharp sharpening. Eliminates uneven shadow/glare on curved supplement tubs.
 */
export function applyCLAHE(gray, width, height, gridSize = 8, clipLimit = 2.8) {
  const gx = Math.min(gridSize, Math.max(2, Math.floor(width / 32)));
  const gy = Math.min(gridSize, Math.max(2, Math.floor(height / 32)));
  const tileW = width / gx;
  const tileH = height / gy;

  // Build clipped & equalized LUT per tile
  const luts = Array.from({ length: gy }, () => Array(gx));
  for (let ty = 0; ty < gy; ty++) {
    const y0 = Math.floor(ty * tileH);
    const y1 = ty === gy - 1 ? height : Math.floor((ty + 1) * tileH);
    for (let tx = 0; tx < gx; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = tx === gx - 1 ? width : Math.floor((tx + 1) * tileW);
      const area = Math.max(1, (x1 - x0) * (y1 - y0));

      const hist = new Int32Array(256);
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) hist[gray[row + x]]++;
      }

      // Clip histogram and redistribute excess uniformly
      const maxBin = Math.max(1, Math.floor((clipLimit * area) / 256));
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i] > maxBin) {
          excess += hist[i] - maxBin;
          hist[i] = maxBin;
        }
      }
      const addEach = Math.floor(excess / 256);
      const rem = excess % 256;
      for (let i = 0; i < 256; i++) {
        hist[i] += addEach + (i < rem ? 1 : 0);
      }

      // CDF -> [0..255] LUT
      const lut = new Uint8Array(256);
      let cdf = 0;
      for (let i = 0; i < 256; i++) {
        cdf += hist[i];
        lut[i] = Math.min(255, Math.max(0, Math.round((cdf * 255) / area)));
      }
      luts[ty][tx] = lut;
    }
  }

  // Bilinearly interpolate pixel values between surrounding 4 tile centers
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tileH - 0.5;
    const ty0 = Math.max(0, Math.min(gy - 1, Math.floor(fy)));
    const ty1 = Math.max(0, Math.min(gy - 1, ty0 + 1));
    const wy = ty0 === ty1 ? 0 : Math.max(0, Math.min(1, fy - ty0));
    const row = y * width;

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / tileW - 0.5;
      const tx0 = Math.max(0, Math.min(gx - 1, Math.floor(fx)));
      const tx1 = Math.max(0, Math.min(gx - 1, tx0 + 1));
      const wx = tx0 === tx1 ? 0 : Math.max(0, Math.min(1, fx - tx0));

      const v = gray[row + x];
      const top = luts[ty0][tx0][v] * (1 - wx) + luts[ty0][tx1][v] * wx;
      const bot = luts[ty1][tx0][v] * (1 - wx) + luts[ty1][tx1][v] * wx;
      out[row + x] = Math.round(top * (1 - wy) + bot * wy);
    }
  }
  return out;
}

/**
 * CLAHE contrast enhancement + subtle unsharp sharpening.
 */
export function boostContrastAndSharpen(gray, width, height) {
  const clahe = applyCLAHE(gray, width, height, 8, 2.8);

  // Light 3x3 unsharp mask to crisp up small 6pt ingredient fonts
  const sharpened = new Uint8Array(clahe);
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const center = clahe[idx];
      const neighbors =
        clahe[idx - 1] +
        clahe[idx + 1] +
        clahe[idx - width] +
        clahe[idx + width];
      const blur = (center * 4 + neighbors) / 8;
      const val = center + 0.65 * (center - blur);
      sharpened[idx] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
    }
  }

  return sharpened;
}

/**
 * Compute global Otsu threshold.
 */
export function computeOtsuThreshold(gray) {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }

  return threshold;
}

/**
 * Sauvola local adaptive thresholding in O(W*H) using integral images.
 * Handles shadows, curved protein tubs, and shiny foil glare cleanly.
 * Automatically normalizes dark-on-light polarity (black text on white background).
 */
export function applySauvolaThreshold(gray, width, height, radius = 14, k = 0.2) {
  const stride = width + 1;
  const integral = new Float64Array(stride * (height + 1));
  const integralSq = new Float64Array(stride * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    let rowSumSq = 0;
    const gRow = y * width;
    const iRow = (y + 1) * stride;
    const prevRow = y * stride;

    for (let x = 0; x < width; x++) {
      const val = gray[gRow + x];
      rowSum += val;
      rowSumSq += val * val;
      integral[iRow + x + 1] = integral[prevRow + x + 1] + rowSum;
      integralSq[iRow + x + 1] = integralSq[prevRow + x + 1] + rowSumSq;
    }
  }

  const out = new Uint8Array(width * height);
  const otsuT = computeOtsuThreshold(gray);
  let darkCount = 0;

  for (let y = 0; y < height; y++) {
    const y1 = Math.max(0, y - radius);
    const y2 = Math.min(height - 1, y + radius);
    const r1 = y1 * stride;
    const r2 = (y2 + 1) * stride;

    for (let x = 0; x < width; x++) {
      const x1 = Math.max(0, x - radius);
      const x2 = Math.min(width - 1, x + radius);
      const area = (x2 - x1 + 1) * (y2 - y1 + 1);

      const sum =
        integral[r2 + x2 + 1] -
        integral[r1 + x2 + 1] -
        integral[r2 + x1] +
        integral[r1 + x1];
      const sumSq =
        integralSq[r2 + x2 + 1] -
        integralSq[r1 + x2 + 1] -
        integralSq[r2 + x1] +
        integralSq[r1 + x1];

      const mean = sum / area;
      const variance = Math.max(0, sumSq / area - mean * mean);
      const stdDev = Math.sqrt(variance);

      // Blend Sauvola local threshold with Otsu guard to avoid noise speckles in blank regions
      const sauvolaT = mean * (1 + k * (stdDev / 128 - 1));
      const blendedT = stdDev < 10 ? otsuT : sauvolaT;
      const val = gray[y * width + x] > blendedT ? 255 : 0;
      out[y * width + x] = val;
      if (val === 0) darkCount++;
    }
  }

  // Ensure light background + dark text (if > 65% of pixels are black, invert white-on-black labels)
  if (darkCount > out.length * 0.65) {
    for (let i = 0; i < out.length; i++) {
      out[i] = 255 - out[i];
    }
  }

  return out;
}

/**
 * Generates 3 OCR-ready RGBA variants from a raw RGBA pixel buffer:
 *   1. grayscale
 *   2. high_contrast
 *   3. thresholded (Sauvola + Otsu)
 */
export function buildPreprocessedVariantsFromRGBA(rawRGBA, srcWidth, srcHeight, { fastPreview = false } = {}) {
  const { width, height } = computeTargetDimensions(srcWidth, srcHeight, {
    maxSide: fastPreview ? 960 : MAX_IMAGE_SIDE,
    minWidth: fastPreview ? 720 : TARGET_MIN_WIDTH,
  });
  const resizedRGBA = resizeRGBA(rawRGBA, srcWidth, srcHeight, width, height);

  let gray = rgbaToGrayscale(resizedRGBA, width, height);
  if (fastPreview) {
    const fastContrast = applyCLAHE(gray, width, height, 6, 2.6);
    return {
      width,
      height,
      skewAngle: 0,
      variants: [
        {
          id: 'high_contrast',
          label: 'Fast Live Contrast',
          psm: '6',
          rgba: grayscaleToRGBA(fastContrast, width, height),
        },
      ],
    };
  }

  const skewAngle = estimateSkewAngle(gray, width, height);
  if (skewAngle !== 0) {
    gray = rotateGrayscale(gray, width, height, skewAngle);
  }

  // Avoid 3x3 median blur on small source images (< 700px) so thin label fonts stay crisp
  const isSmallSource = srcWidth < 700 || srcHeight < 700;
  const denoised = isSmallSource ? gray : medianDenoise3x3(gray, width, height);
  const highContrast = boostContrastAndSharpen(denoised, width, height);
  const thresholded = applySauvolaThreshold(highContrast, width, height);

  // Check overall AND center-crop luminance so dark jars on white backgrounds still trigger inverted contrast
  let sumLum = 0;
  let centerSum = 0;
  let centerCount = 0;
  const cx0 = Math.floor(width * 0.2);
  const cx1 = Math.floor(width * 0.8);
  const cy0 = Math.floor(height * 0.15);
  const cy1 = Math.floor(height * 0.85);

  for (let y = 0; y < height; y += 2) {
    const row = y * width;
    const inCy = y >= cy0 && y <= cy1;
    for (let x = 0; x < width; x += 2) {
      const v = denoised[row + x];
      sumLum += v;
      if (inCy && x >= cx0 && x <= cx1) {
        centerSum += v;
        centerCount++;
      }
    }
  }
  const totalSampled = Math.max(1, Math.ceil(height / 2) * Math.ceil(width / 2));
  const meanLum = sumLum / totalSampled;
  const centerMeanLum = centerSum / Math.max(1, centerCount);

  const variants = [
    {
      id: 'grayscale',
      label: 'Deskewed Grayscale',
      psm: '6',
      rgba: grayscaleToRGBA(denoised, width, height),
    },
    {
      id: 'high_contrast',
      label: 'CLAHE Contrast + Sharpened',
      psm: '6',
      rgba: grayscaleToRGBA(highContrast, width, height),
    },
    {
      id: 'thresholded',
      label: 'Sauvola Adaptive Threshold',
      psm: '4',
      rgba: grayscaleToRGBA(thresholded, width, height),
    },
  ];

  if (meanLum < 155 || centerMeanLum < 142) {
    const inverted = new Uint8Array(highContrast.length);
    for (let i = 0; i < highContrast.length; i++) {
      inverted[i] = 255 - highContrast[i];
    }
    variants.push({
      id: 'inverted_contrast',
      label: 'Dark-Label Inverted Contrast',
      psm: '6',
      rgba: grayscaleToRGBA(inverted, width, height),
    });
  }

  return {
    width,
    height,
    skewAngle,
    variants,
  };
}

/**
 * Compute Laplacian variance (sharpness) and average luminance (brightness)
 * on an ImageData / RGBA buffer for Live Camera frame quality gating.
 */
export function computeBlurAndBrightness(rgba, width, height) {
  // Sample stride of 2 for < 3ms live frame evaluation
  const step = width > 400 ? 2 : 1;
  const sw = Math.floor(width / step);
  const sh = Math.floor(height / step);
  const gray = new Uint8Array(sw * sh);

  let brightSum = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const p = (y * step * width + x * step) * 4;
      const luma = Math.round(0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]);
      gray[y * sw + x] = luma;
      brightSum += luma;
    }
  }
  const brightness = brightSum / Math.max(1, gray.length);

  // Discrete 3x3 Laplacian [0,1,0; 1,-4,1; 0,1,0]
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < sh - 1; y++) {
    const row = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      const idx = row + x;
      const lap =
        gray[idx - 1] +
        gray[idx + 1] +
        gray[idx - sw] +
        gray[idx + sw] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }

  const meanLap = lapSum / Math.max(1, count);
  const sharpness = Math.max(0, lapSqSum / Math.max(1, count) - meanLap * meanLap);

  const isTooDark = brightness < 52;
  const isBlurry = sharpness < 55;

  let hint = 'Label in focus — reading...';
  if (isTooDark) {
    hint = 'More light needed (turn on flash)';
  } else if (isBlurry) {
    hint = 'Hold steady / Move closer to label';
  }

  return {
    sharpness: Math.round(sharpness),
    brightness: Math.round(brightness),
    isTooDark,
    isBlurry,
    hint,
  };
}

/**
 * Loads an image source (Blob, File, Canvas, DataURL, or URL) with automatic EXIF orientation
 * correction using createImageBitmap({ imageOrientation: 'from-image' }) when supported.
 */
export async function loadOrientedDrawable(imageSource) {
  if (typeof HTMLCanvasElement !== 'undefined' && imageSource instanceof HTMLCanvasElement) {
    return { drawable: imageSource, width: imageSource.width, height: imageSource.height, cleanup: () => {} };
  }
  if (typeof createImageBitmap === 'function') {
    try {
      let blob = null;
      if (typeof Blob !== 'undefined' && imageSource instanceof Blob) {
        blob = imageSource;
      } else if (typeof fetch === 'function' && typeof imageSource === 'string') {
        const resp = await fetch(imageSource);
        blob = await resp.blob();
      }
      if (blob) {
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        return { drawable: bitmap, width: bitmap.width, height: bitmap.height, cleanup: () => bitmap.close?.() };
      }
    } catch (_) {
      // Fallback to HTMLImageElement below
    }
  }
  let objUrl = null;
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image for preprocessing'));
      if (typeof Blob !== 'undefined' && imageSource instanceof Blob) {
        objUrl = URL.createObjectURL(imageSource);
        el.src = objUrl;
      } else {
        el.src = imageSource;
      }
    });
    return {
      drawable: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => {
        if (objUrl) URL.revokeObjectURL(objUrl);
      },
    };
  } catch (err) {
    if (objUrl) URL.revokeObjectURL(objUrl);
    throw err;
  }
}

/**
 * Browser helper: decodes EXIF orientation, crops if requested, scales to ~2000px,
 * and encodes 3 canvas PNG dataURLs (grayscale, CLAHE contrast, Sauvola binarized).
 */
export async function preprocessImageInBrowser(imageSource, cropRect = null) {
  const loaded = await loadOrientedDrawable(imageSource);
  try {
    const rawRect =
      cropRect && typeof cropRect === 'object' && 'cropRect' in cropRect
        ? cropRect.cropRect
        : cropRect;
    const validCrop =
      rawRect &&
      Number.isFinite(rawRect.x) &&
      Number.isFinite(rawRect.y) &&
      Number.isFinite(rawRect.width) &&
      Number.isFinite(rawRect.height) &&
      rawRect.width > 0 &&
      rawRect.height > 0
        ? rawRect
        : null;

    const sx = validCrop ? Math.round(validCrop.x * loaded.width) : 0;
    const sy = validCrop ? Math.round(validCrop.y * loaded.height) : 0;
    const sw = validCrop ? Math.max(20, Math.round(validCrop.width * loaded.width)) : loaded.width;
    const sh = validCrop ? Math.max(20, Math.round(validCrop.height * loaded.height)) : loaded.height;

    const { width, height } = computeTargetDimensions(sw, sh);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(loaded.drawable, sx, sy, sw, sh, 0, 0, width, height);

    const imageData = ctx.getImageData(0, 0, width, height);
    const processed = buildPreprocessedVariantsFromRGBA(imageData.data, width, height);

    const encodedVariants = processed.variants.map((v) => {
      const vCanvas = document.createElement('canvas');
      vCanvas.width = processed.width;
      vCanvas.height = processed.height;
      const vCtx = vCanvas.getContext('2d');
      const outImgData = new ImageData(v.rgba, processed.width, processed.height);
      vCtx.putImageData(outImgData, 0, 0);
      return {
        id: v.id,
        label: v.label,
        psm: v.psm,
        dataUrl:
          v.id === 'thresholded'
            ? vCanvas.toDataURL('image/png')
            : vCanvas.toDataURL('image/jpeg', 0.9),
      };
    });

    return {
      width: processed.width,
      height: processed.height,
      skewAngle: processed.skewAngle,
      variants: encodedVariants,
    };
  } finally {
    loaded.cleanup();
  }
}
