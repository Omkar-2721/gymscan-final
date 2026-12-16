import React, { useState, useRef, useEffect, Suspense, lazy } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Barcode,
  Sparkles,
  Crown,
  AlertTriangle,
  X,
  ArrowRight,
  Loader2,
  Upload,
  Camera,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { useToast } from '../context/ToastContext';
import { DAILY_FREE_SCAN_LIMIT } from '../data/plans';
import { SAMPLE_PRODUCTS } from '../data/sampleProducts';
import { SAMPLE_BARCODES } from '../data/barcodeCatalog';
import {
  PIPELINE_STAGES,
  extractAndMatchPipeline,
  scoreReviewedExtraction,
} from '../scan/pipeline';
import {
  buildPreprocessedVariantsFromRGBA,
  computeBlurAndBrightness,
} from '../utils/imagePreprocess';
import {
  recognizeWithVariants,
  parseLabelAndMatch,
  matchIngredientToDictionary,
  getTesseractWorker,
} from '../utils/ocrEngine';
import {
  matchFrontLabelCatalog,
  resolveFrontProductFormulation,
  isGymOrSportsNutritionProduct,
  NON_GYM_PRODUCT_MESSAGE,
} from '../scan/extractor';
import { normalizeNutritionSnapshot } from '../scan/resultSchema';
import { detectBarcodeFromCanvasOrImage } from '../utils/barcodeScanner';
import {
  Button,
  GlassCard,
  SectionHeader,
  StatusPill,
} from '../components/ui/Primitives';
import ProgressStepper from './scanner/ProgressStepper';
import CaptureTabs from './scanner/CaptureTabs';
import PhotoSlots, { PHOTO_SLOT_DEFS } from './scanner/PhotoSlots';
import CameraView from './scanner/CameraView';
import ScanProgressOverlay from './scanner/ScanProgressOverlay';
import { useImageDropzone, extractDroppedImageFiles } from '../utils/dragDrop';

const ImageCropper = lazy(() => import('../components/ImageCropper'));
const DemoProductLibrary = lazy(() => import('../components/DemoProductLibrary'));

const FRIENDLY_UNREADABLE_MSG =
  "We couldn't read this label clearly. Try better light and get closer to the ingredients.";

function friendlyStageMessage(stage) {
  switch (stage) {
    case 'Capturing':
    case 'Uploading':
      return 'Uploading label image(s)...';
    case 'Reading':
      return 'Reading printed ingredients & nutrition panel...';
    case 'Matching':
      return 'Matching ingredients against supplement dictionary...';
    case 'Analyzing':
      return 'Checking banned substances, combinations & claims...';
    case 'Scoring':
      return 'Calculating deterministic purity score...';
    default:
      return 'Reading your label...';
  }
}

async function createCompactThumbnail(dataUrl, maxDim = 200) {
  if (!dataUrl || typeof document === 'undefined') return null;
  try {
    const img = await Promise.race([
      new Promise((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = reject;
        i.src = dataUrl;
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('thumb timeout')), 1500)),
    ]);
    const w = img.naturalWidth || img.width || maxDim;
    const h = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const tw = Math.max(1, Math.round(w * scale));
    const th = Math.max(1, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    canvas.getContext('2d').drawImage(img, 0, 0, tw, th);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return null;
  }
}

export default function ScannerPage() {
  const {
    user,
    currentPlan,
    hasUnlimitedScans,
    dailyScansRemaining,
    consumeScan,
  } = useAuth();
  const { saveScanToHistory } = useStore();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('upload');
  const [pipelineStage, setPipelineStage] = useState('Capturing');
  const [scanStageText, setScanStageText] = useState('Ready to extract label');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState('');

  // 4 labelled photo slots: [Front, Ingredients, Nutrition, Warnings]
  const [photoSlots, setPhotoSlots] = useState([null, null, null, null]);
  const [cropTarget, setCropTarget] = useState(null); // { slotIdx, dataUrl }
  const [unreadableAlert, setUnreadableAlert] = useState(null); // { extracted, reason }
  const scanRunIdRef = useRef(0);
  const lastScanParamsRef = useRef(null);

  // Inputs
  const [barcodeInput, setBarcodeInput] = useState('');
  const [manualText, setManualText] = useState('');
  const [manualName, setManualName] = useState('');

  // Personalization Health Profile
  const [healthProfile, setHealthProfile] = useState(() => {
    try {
      const saved = localStorage.getItem('gymscan_health_profile_v1');
      return saved
        ? JSON.parse(saved)
        : {
            drug_tested_athlete: false,
            vegan: false,
            under_18: false,
            kidney_conscious: false,
            diabetic: false,
            allergies: [],
          };
    } catch {
      return {
        drug_tested_athlete: false,
        vegan: false,
        under_18: false,
        kidney_conscious: false,
        diabetic: false,
        allergies: [],
      };
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('gymscan_health_profile_v1', JSON.stringify(healthProfile));
    } catch {}
  }, [healthProfile]);

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [facingMode, setFacingMode] = useState('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [focusModeHint, setFocusModeHint] = useState('Continuous autofocus active — hold steady');
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);
  const [sharpStreak, setSharpStreak] = useState(0);
  const [twoStepMode, setTwoStepMode] = useState(false);
  const [captureStep, setCaptureStep] = useState('front'); // 'front' | 'back'
  const [capturedFrontUrl, setCapturedFrontUrl] = useState(null);
  const [liveHint, setLiveHint] = useState('Align Ingredients box inside frame');
  const [liveStabilized, setLiveStabilized] = useState([]);
  const [liveRawText, setLiveRawText] = useState('');
  const [liveConfidence, setLiveConfidence] = useState(0);
  const [liveFrameCount, setLiveFrameCount] = useState(0);

  const appendFileRef = useRef(null);
  const videoRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const liveFramesRef = useRef([]);
  const liveOcrBusyRef = useRef(false);
  const liveLoopTimerRef = useRef(null);
  const sharpStreakRef = useRef(0);
  const autoCaptureRef = useRef(true);
  const captureSnapshotRef = useRef(null);

  useEffect(() => {
    autoCaptureRef.current = autoCaptureEnabled;
    if (!autoCaptureEnabled) {
      sharpStreakRef.current = 0;
      setSharpStreak(0);
    }
  }, [autoCaptureEnabled]);

  const stopCamera = () => {
    if (liveLoopTimerRef.current) {
      clearInterval(liveLoopTimerRef.current);
      liveLoopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
    sharpStreakRef.current = 0;
    setSharpStreak(0);
    setCaptureStep('front');
    setCapturedFrontUrl(null);
    liveFramesRef.current = [];
    liveOcrBusyRef.current = false;
  };

  useEffect(() => () => stopCamera(), []);

  // Live Camera Loop
  useEffect(() => {
    if (!cameraActive) return;

    const runFrame = async () => {
      if (liveOcrBusyRef.current || !videoRef.current) return;
      const video = videoRef.current;
      if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

      liveOcrBusyRef.current = true;
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const gx = Math.round(vw * 0.08);
        const gy = Math.round(vh * 0.16);
        const gw = Math.max(120, Math.round(vw * 0.84));
        const gh = Math.max(120, Math.round(vh * 0.56));

        const canvas = document.createElement('canvas');
        canvas.width = gw;
        canvas.height = gh;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, gx, gy, gw, gh, 0, 0, gw, gh);

        const imgData = ctx.getImageData(0, 0, gw, gh);
        const q = computeBlurAndBrightness(imgData.data, gw, gh);
        setLiveHint(q.hint);
        if (q.isTooDark || q.isBlurry) {
          sharpStreakRef.current = 0;
          setSharpStreak(0);
          return;
        }

        const nextStreak = sharpStreakRef.current + 1;
        sharpStreakRef.current = nextStreak;
        setSharpStreak(nextStreak);

        const detectedBarcode = await detectBarcodeFromCanvasOrImage(video || canvas);
        if (detectedBarcode) {
          setLiveHint(`Barcode #${detectedBarcode} found — loading label...`);
          stopCamera();
          await launchExtraction({ barcode: detectedBarcode });
          return;
        }

        if (autoCaptureRef.current) {
          if (nextStreak >= 2) {
            sharpStreakRef.current = 0;
            setSharpStreak(0);
            if (typeof captureSnapshotRef.current === 'function') {
              await captureSnapshotRef.current();
            }
          }
          return;
        }

        const processed = buildPreprocessedVariantsFromRGBA(imgData.data, gw, gh, { fastPreview: true });
        const target = processed.variants[0];
        const vc = document.createElement('canvas');
        vc.width = processed.width;
        vc.height = processed.height;
        vc.getContext('2d').putImageData(new ImageData(target.rgba, processed.width, processed.height), 0, 0);
        const tRes = await recognizeWithVariants([{ ...target, dataUrl: vc.toDataURL('image/jpeg', 0.85) }], {
          fastMode: true,
        });
        if (!tRes.text || tRes.text.trim().length < 6) return;

        let parsed = parseLabelAndMatch(tRes.text);
        let liveItems = parsed.ingredients;
        if (!liveItems.length) {
          // Camera guide crop often omits the "Ingredients:" header or splits lines without commas:
          // try strict dictionary match per line (ignoring un-matched front slogans)
          const lineMatched = tRes.text
            .split(/[\r\n,;]+/)
            .map((tok) => tok.trim())
            .filter((tok) => tok.length >= 4)
            .map((tok) => matchIngredientToDictionary(tok))
            .filter((m) => m && !m.unrecognized);
          if (lineMatched.length > 0) {
            liveItems = lineMatched;
          }
        }
        const catalogHit = !liveItems.length ? matchFrontLabelCatalog(tRes.text) : null;
        if (!liveItems.length && !catalogHit) return;
        if (!liveItems.length && catalogHit) {
          liveItems = [
            {
              matchedName: `${catalogHit.brand} ${catalogHit.name}`,
              displayName: `${catalogHit.brand} ${catalogHit.name}`,
            },
          ];
        }

        const nextWindow = [
          ...liveFramesRef.current,
          { text: tRes.text, confidence: tRes.confidence, items: liveItems },
        ].slice(-5);
        liveFramesRef.current = nextWindow;
        setLiveFrameCount(nextWindow.length);
        setLiveConfidence(tRes.confidence);
        setLiveRawText(tRes.text);

        const voteMap = new Map();
        for (const frame of nextWindow) {
          const seen = new Set();
          for (const ing of frame.items) {
            const key = (ing.matchedName || ing.displayName).toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            const cur = voteMap.get(key) || { count: 0, item: ing };
            cur.count += 1;
            voteMap.set(key, cur);
          }
        }
        const minVotes = nextWindow.length >= 3 ? 3 : 2;
        const stabilized = Array.from(voteMap.values())
          .filter((v) => v.count >= minVotes)
          .map((v) => v.item);
        setLiveStabilized(stabilized);
      } catch (_) {
      } finally {
        liveOcrBusyRef.current = false;
      }
    };

    liveLoopTimerRef.current = setInterval(runFrame, 900);
    return () => clearInterval(liveLoopTimerRef.current);
  }, [cameraActive]);

  const canStartScan = () => {
    if (!user) {
      addToast('Please sign in first to scan supplement labels.', 'info');
      navigate('/auth?redirect=/scan');
      return false;
    }
    if (!hasUnlimitedScans && dailyScansRemaining <= 0) {
      addToast(`Daily free limit (${DAILY_FREE_SCAN_LIMIT}) reached. Upgrade to scan unlimited.`, 'error');
      navigate('/pricing');
      return false;
    }
    return true;
  };

  const readFileAsDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = (ev) => resolve(ev.target.result);
      r.onerror = () => reject(new Error(`Could not read ${file.name}`));
      r.readAsDataURL(file);
    });

  const cancelActiveScan = () => {
    scanRunIdRef.current += 1;
    setIsScanning(false);
    setPipelineStage('Capturing');
    setScanStageText('Scan cancelled');
    addToast('Scan cancelled.', 'info');
  };

  const launchExtraction = async ({
    files = [],
    cropRect = null,
    barcode = null,
    manual = '',
    userTypedName = null,
  }) => {
    if (!canStartScan()) return;
    lastScanParamsRef.current = { files, cropRect, barcode, manual, userTypedName };
    const runId = ++scanRunIdRef.current;
    setIsScanning(true);
    setScanError('');
    setUnreadableAlert(null);
    setPipelineStage('Reading');
    setScanStageText('Reading your label...');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    try {
      const { extracted, normalized } = await extractAndMatchPipeline({
        files,
        cropRect,
        barcode,
        manualText: manual,
        userTypedProductName: userTypedName,
        onStageChange: (stage, msg) => {
          if (scanRunIdRef.current !== runId) return;
          setPipelineStage(stage);
          setScanStageText(msg || friendlyStageMessage(stage));
        },
      });
      if (scanRunIdRef.current !== runId) return;

      // Safety net: block genuinely unreadable / non-label images on /scan.
      const hasIngredients = (extracted?.ingredients || []).some((s) => String(s || '').trim());
      const recognizedCount = Number(normalized?.recognizedCount || 0);
      const hasBannedToken = (normalized?.items || []).some((i) => i.baseStatus === 'banned_wada');
      const hasCatalogMatch = Boolean(
        extracted?.catalogMatchUsed && extracted?.catalogReference?.ingredientsText
      );
      const hasFrontIdentity = Boolean(
        extracted?.missingBackPanel ||
          extracted?.productName ||
          extracted?.brand ||
          (extracted?.category && extracted.category !== 'Unknown') ||
          hasCatalogMatch
      );
      const isNonLabel = extracted?.isProductLabel === false && !hasCatalogMatch && recognizedCount === 0;
      const isClearlyUnusable =
        isNonLabel ||
        (!hasBannedToken && !hasIngredients && !hasFrontIdentity);

      const gymCheck = isGymOrSportsNutritionProduct(extracted);
      if (!gymCheck.valid) {
        setIsScanning(false);
        setUnreadableAlert({
          extracted,
          isNonGym: true,
          reason: NON_GYM_PRODUCT_MESSAGE,
        });
        return;
      }

      if (isClearlyUnusable) {
        setIsScanning(false);
        setUnreadableAlert({
          extracted,
          reason: FRIENDLY_UNREADABLE_MSG,
        });
        return;
      }

      // For single front-only or incomplete product photos (like tub shots or single-ingredient supplements),
      // resolve verified catalog / manufacturer formulation so recognized commercial supplements render full analysis.
      const nutCheck = normalizeNutritionSnapshot(extracted || {});
      const hasFrontOrBrandIdentity = Boolean(
        extracted?.productName || extracted?.brand || hasCatalogMatch
      );
      const needsFormulationLookup =
        extracted?.isProductLabel !== false &&
        hasFrontOrBrandIdentity &&
        (extracted?.missingBackPanel ||
          recognizedCount === 0 ||
          (recognizedCount < 3 && !nutCheck.hasAnyNutrition));

      let scoringExtraction = extracted;
      if (needsFormulationLookup) {
        setPipelineStage('Matching');
        setScanStageText(`Looking up formulation for ${extracted.productName || extracted.brand}...`);
        scoringExtraction = await resolveFrontProductFormulation(extracted);
        if (scanRunIdRef.current !== runId) return;
      }

      // Direct full pipeline: normalize + score + save + navigate straight to /result/:id
      const result = await scoreReviewedExtraction({
        extracted: scoringExtraction,
        healthProfile,
        useMLService: true,
        onStageChange: (stage, msg) => {
          if (scanRunIdRef.current !== runId) return;
          setPipelineStage(stage);
          setScanStageText(msg || friendlyStageMessage(stage));
        },
      });
      if (scanRunIdRef.current !== runId) return;

      const rawPrimary = files[0] || photoSlots.find(Boolean)?.dataUrl || null;
      const compactThumb = await createCompactThumbnail(rawPrimary);
      if (scanRunIdRef.current !== runId) return;

      if (!result.scoreBlocked) {
        consumeScan();
      }
      const stamped = saveScanToHistory({
        ...result,
        thumbnailUrl: compactThumb,
      });
      setIsScanning(false);
      setPhotoSlots([null, null, null, null]);
      navigate(`/result/${encodeURIComponent(stamped.id)}`, {
        state: { scanResult: stamped },
      });
    } catch (err) {
      if (scanRunIdRef.current !== runId) return;
      console.error('[GymScan] Scan pipeline error:', err);
      setIsScanning(false);
      if (err?.code === 'BARCODE_NOT_FOUND') {
        setScanError('Product not in database, scanning label instead.');
        setActiveTab('upload');
      } else if (err?.code === 'PAYLOAD_TOO_LARGE') {
        setScanError(err.message || 'Photos are too large, please retake or upload smaller photos');
      } else {
        setScanError(FRIENDLY_UNREADABLE_MSG);
      }
    }
  };

  const handleBulkFilesDropped = async (fileList, appendFromReview = false) => {
    const picked = Array.from(fileList || [])
      .filter(
        (f) =>
          f.type?.startsWith('image/') ||
          /\.(jpe?g|png|webp|gif|bmp|heic|avif)$/i.test(f.name || '')
      )
      .slice(0, 4);
    if (!picked.length) return;
    try {
      const dataUrls = await Promise.all(picked.map((f) => readFileAsDataUrl(f)));
      if (appendFromReview) {
        const next = [...photoSlots];
        dataUrls.forEach((dataUrl) => {
          const emptyIdx = next.findIndex((s) => s === null);
          if (emptyIdx !== -1) {
            next[emptyIdx] = { dataUrl, slot: PHOTO_SLOT_DEFS[emptyIdx].label };
          }
        });
        setPhotoSlots(next);
      } else {
        const next = [null, null, null, null];
        dataUrls.forEach((dataUrl, i) => {
          if (i < 4) next[i] = { dataUrl, slot: PHOTO_SLOT_DEFS[i].label };
        });
        setPhotoSlots(next);
      }
      setScanError('');
      setUnreadableAlert(null);
    } catch (err) {
      setScanError(err?.message || 'Failed to read uploaded image.');
    }
  };

  const handleSlotFilePicked = async (slotIdx, file) => {
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPhotoSlots((prev) => {
        const next = [...prev];
        next[slotIdx] = { dataUrl, slot: PHOTO_SLOT_DEFS[slotIdx].label };
        return next;
      });
    } catch (err) {
      setScanError(err?.message || 'Failed to read uploaded photo.');
    }
  };

  const handleRemoveSlot = (slotIdx) => {
    setPhotoSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = null;
      return next;
    });
  };

  const handleBarcodeImageFile = async (file) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const decoded = await detectBarcodeFromCanvasOrImage(dataUrl);
      if (decoded) {
        setBarcodeInput(decoded);
        addToast(`Barcode #${decoded} decoded cleanly.`, 'success');
        launchExtraction({ barcode: decoded });
      } else {
        addToast('No crisp barcode found — scanning visible label instead.', 'info');
        launchExtraction({ files: [dataUrl] });
      }
    } catch {
      setScanError('Could not read dropped barcode image.');
    }
  };

  const barcodeDropzone = useImageDropzone({
    disabled: isScanning,
    onFiles: (files) => handleBarcodeImageFile(files[0]),
  });

  const workspaceDropzone = useImageDropzone({
    disabled: isScanning || activeTab !== 'upload',
    onFiles: (files) => handleBulkFilesDropped(files, false),
  });

  useEffect(() => {
    const onPaste = (e) => {
      if (activeTab !== 'upload' || isScanning) return;
      const tag = document.activeElement?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      const files = extractDroppedImageFiles(e.clipboardData);
      if (files.length > 0) {
        e.preventDefault();
        handleBulkFilesDropped(files, false);
        addToast('Pasted image from clipboard — scanning...', 'info');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const startCamera = async (requestedFacing = facingMode) => {
    stopCamera();
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera API unavailable in this browser. Use Upload Photos instead.');
      return;
    }
    try {
      // Pre-warm OCR worker in background while user points camera so snap runs without WASM startup delay
      getTesseractWorker().catch(() => {});
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: requestedFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      mediaStreamRef.current = stream;
      setFacingMode(requestedFacing);
      setCameraActive(true);
      const track = stream.getVideoTracks()[0];
      if (track) {
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        setTorchSupported(Boolean(caps.torch));
        if (caps.focusMode?.includes('continuous')) {
          setFocusModeHint('Continuous autofocus ON');
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        } else {
          setFocusModeHint('Fixed focus — hold 15-20 cm steady');
        }
      }
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch {
      setCameraError('Camera access denied or unavailable. Switch to Upload Photos tab.');
    }
  };

  const captureCameraSnapshot = async () => {
    if (!videoRef.current || !videoRef.current.videoWidth) {
      setCameraError('Camera preview not ready yet. Wait a second and try again.');
      return;
    }
    const c = document.createElement('canvas');
    c.width = videoRef.current.videoWidth;
    c.height = videoRef.current.videoHeight;
    c.getContext('2d').drawImage(videoRef.current, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.88);

    if (twoStepMode && captureStep === 'front') {
      setCapturedFrontUrl(dataUrl);
      setCaptureStep('back');
      sharpStreakRef.current = 0;
      setSharpStreak(0);
      setPhotoSlots([{ dataUrl, slot: 'Front' }, null, null, null]);
      addToast('Front photo captured! Now point at Ingredients & Nutrition panel.', 'success');
      return;
    }

    const photosToAnalyze =
      twoStepMode && captureStep === 'back' && capturedFrontUrl
        ? [capturedFrontUrl, dataUrl]
        : [dataUrl];

    const frontSlot = photosToAnalyze[0] ? { dataUrl: photosToAnalyze[0], slot: 'Front' } : null;
    const backSlot = photosToAnalyze[1] ? { dataUrl: photosToAnalyze[1], slot: 'Ingredients' } : null;
    stopCamera();
    setPhotoSlots([frontSlot, backSlot, null, null]);
    await launchExtraction({ files: photosToAnalyze });
  };

  captureSnapshotRef.current = captureCameraSnapshot;

  const handleLockLiveResult = async () => {
    const names = liveStabilized.map((i) => i.displayName || i.matchedName);
    const raw = liveRawText || `Ingredients: ${names.join(', ')}`;
    let liveSnapUrl = null;
    if (videoRef.current?.videoWidth > 0 && videoRef.current?.videoHeight > 0) {
      const c = document.createElement('canvas');
      c.width = videoRef.current.videoWidth;
      c.height = videoRef.current.videoHeight;
      c.getContext('2d').drawImage(videoRef.current, 0, 0, c.width, c.height);
      liveSnapUrl = c.toDataURL('image/jpeg', 0.85);
    }
    stopCamera();
    if (liveSnapUrl) {
      setPhotoSlots([{ dataUrl: liveSnapUrl, slot: 'Front' }, null, null, null]);
      await launchExtraction({ files: [liveSnapUrl], manual: raw });
    } else {
      await launchExtraction({ manual: raw });
    }
  };

  const handleRunSample = async (sample) => {
    if (!canStartScan()) return;
    const runId = ++scanRunIdRef.current;
    setIsScanning(true);
    setScanError('');
    setUnreadableAlert(null);
    setPipelineStage('Analyzing');
    setScanStageText(`Running safety & purity checks on ${sample.name}...`);
    const txt = (sample.ingredientsList || []).map((i) => i.name).join(', ');
    try {
      const result = await scoreReviewedExtraction({
        extracted: {
          isProductLabel: true,
          productName: sample.name,
          nameSource: 'Read from label',
          brand: sample.brand,
          category: sample.category,
          frontClaims: [],
          ingredients: (sample.ingredientsList || []).map((i) => i.name),
          proprietaryBlends: [],
          servingSize: sample.servingSize || '32g',
          protein_g: parseFloat(sample.claimedProtein) || 24,
          sugar_g: parseFloat(sample.sugar) || 1,
          caffeine_mg: null,
          rawText: txt,
          fieldConfidence: { overall: 96, ingredients: 96, nutrition: 92 },
          engineUsed: 'verified-sample',
        },
        healthProfile,
        useMLService: true,
        onStageChange: (stage, msg) => {
          if (scanRunIdRef.current !== runId) return;
          setPipelineStage(stage);
          if (msg) setScanStageText(msg);
        },
      });
      if (scanRunIdRef.current !== runId) return;
      consumeScan();
      const stamped = saveScanToHistory(result);
      setIsScanning(false);
      setPhotoSlots([null, null, null, null]);
      navigate(`/result/${encodeURIComponent(stamped.id)}`, { state: { scanResult: stamped } });
    } catch {
      if (scanRunIdRef.current !== runId) return;
      setIsScanning(false);
      setScanError('Sample scan failed unexpectedly.');
    }
  };

  const handleRetakeReset = () => {
    setUnreadableAlert(null);
    setCropTarget(null);
    setScanError('');
    setPhotoSlots([null, null, null, null]);
    setPipelineStage('Capturing');
  };

  const loadedPhotosList = photoSlots.filter(Boolean);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <input
        ref={appendFileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          handleBulkFilesDropped(e.target.files, true);
          e.target.value = '';
        }}
      />

      {/* Top Header + Status & Free-Scan Counter Chips */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <SectionHeader
          eyebrow="LABEL SCANNER WORKSPACE"
          title="Scan any gym supplement"
          subtitle="Upload 1 clear photo or use Live Camera across all 12 gym categories — instant WADA 2026 anti-doping screen, purity score, and nutrition."
        />

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <StatusPill status={hasUnlimitedScans ? 'SAFE' : 'ACCENT'}>
            {hasUnlimitedScans
              ? `${currentPlan.name} • Unlimited`
              : `${dailyScansRemaining}/${DAILY_FREE_SCAN_LIMIT} Free Scans`}
          </StatusPill>

          {!hasUnlimitedScans && (
            <Button size="sm" variant="secondary" onClick={() => navigate('/pricing')}>
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              <span>Upgrade</span>
            </Button>
          )}
        </div>
      </div>

      {/* 5-Stage Progress Bar */}
      <ProgressStepper
        stages={PIPELINE_STAGES}
        activeStage={pipelineStage}
        isScanning={isScanning}
        scanStageText={scanStageText}
        hasExtraction={false}
      />

      {/* Error State */}
      {scanError && (
        <GlassCard
          role="alert"
          className="p-5 border border-red-500/40 bg-red-500/10 flex flex-wrap items-center justify-between gap-3 text-sm text-red-700 dark:text-red-200"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-500 shrink-0" />
            <span>{scanError}</span>
          </div>
          <div className="flex items-center gap-2">
            {lastScanParamsRef.current && (
              <Button
                size="sm"
                onClick={() => launchExtraction(lastScanParamsRef.current)}
              >
                <span>Retry</span>
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={handleRetakeReset}>
              <span>Retake photo</span>
            </Button>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => setScanError('')}
              className="cursor-pointer p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </GlassCard>
      )}

      {/* Crop Modal View */}
      {cropTarget && (
        <Suspense fallback={null}>
          <ImageCropper
            imageSrc={cropTarget.dataUrl}
            onConfirmCrop={async (rect) => {
              const target = cropTarget;
              setCropTarget(null);
              await launchExtraction({
                files: [target.dataUrl],
                cropRect: rect,
              });
            }}
            onScanFull={async () => {
              const target = cropTarget;
              setCropTarget(null);
              await launchExtraction({
                files: [target.dataUrl],
              });
            }}
            onCancel={() => setCropTarget(null)}
          />
        </Suspense>
      )}

      {/* Full-Screen Animated Scan Progress Overlay */}
      <ScanProgressOverlay
        open={isScanning}
        pipelineStage={pipelineStage}
        statusMessage={scanStageText}
        onCancel={cancelActiveScan}
      />

      {/* Safety Net: Friendly Unreadable Label Card (never shows fake score or technical telemetry) */}
      {unreadableAlert && !isScanning && !cropTarget && (
        <GlassCard
          role="alert"
          className="p-6 border border-amber-500/45 bg-amber-500/10 space-y-5"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-1.5">
              <h2 className="text-xl font-display font-bold text-zinc-950 dark:text-white">
                {unreadableAlert.reason || FRIENDLY_UNREADABLE_MSG}
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300">
                {unreadableAlert.isNonGym
                  ? 'GymScan validates protein powders, all types of oats (rolled, steel-cut, instant, high-protein), liquid shakes & fitness drinks, tablets/capsules/softgels (fish oil, multivitamins, ZMA, shilajit), BCAAs, creatine, pre-workouts, and electrolytes.'
                  : 'Hold the label flat in even room lighting and make sure the product title or ingredients box fills the frame.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {lastScanParamsRef.current && (
              <Button
                type="button"
                onClick={() => launchExtraction(lastScanParamsRef.current)}
              >
                <span>Retry</span>
              </Button>
            )}
            {loadedPhotosList.length > 0 && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const first = loadedPhotosList[0];
                  setUnreadableAlert(null);
                  setCropTarget({ slotIdx: 0, dataUrl: first.dataUrl });
                }}
              >
                <span>Crop ingredients</span>
              </Button>
            )}
            <Button type="button" variant="secondary" onClick={handleRetakeReset}>
              <span>Retake photo</span>
            </Button>
          </div>
        </GlassCard>
      )}

      {/* Input Tabs Card */}
      {!cropTarget && !isScanning && !unreadableAlert && (
        <GlassCard
          {...(activeTab === 'upload' ? workspaceDropzone.dropProps : {})}
          className={`p-5 sm:p-6 space-y-6 transition ${
            activeTab === 'upload' && workspaceDropzone.isDragOver
              ? 'ring-2 ring-limebolt-400 border-limebolt-400'
              : ''
          }`}
        >
          <CaptureTabs
            activeTab={activeTab}
            onSelectTab={(tab) => {
              setActiveTab(tab);
              if (tab === 'camera') startCamera();
              else stopCamera();
            }}
          />

          {activeTab === 'upload' && (
            <PhotoSlots
              slots={photoSlots}
              isScanning={isScanning}
              onDropMultiple={(files) => handleBulkFilesDropped(files, false)}
              onSlotFilePicked={handleSlotFilePicked}
              onRemoveSlot={handleRemoveSlot}
              onCropSlot={(slotIdx, item) => setCropTarget({ slotIdx, dataUrl: item.dataUrl })}
              onExtractSlots={() =>
                launchExtraction({ files: photoSlots.filter(Boolean).map((s) => s.dataUrl) })
              }
            />
          )}

          {activeTab === 'camera' && (
            <CameraView
              videoRef={videoRef}
              cameraError={cameraError}
              torchSupported={torchSupported}
              facingMode={facingMode}
              focusModeHint={focusModeHint}
              autoCaptureEnabled={autoCaptureEnabled}
              sharpStreak={sharpStreak}
              twoStepMode={twoStepMode}
              captureStep={captureStep}
              capturedFrontUrl={capturedFrontUrl}
              liveFrameCount={liveFrameCount}
              liveConfidence={liveConfidence}
              liveHint={liveHint}
              liveStabilized={liveStabilized}
              onToggleTorch={async () => {
                const t = mediaStreamRef.current?.getVideoTracks?.()[0];
                if (!t) return;
                await t.applyConstraints({ advanced: [{ torch: !torchOn }] }).catch(() => {});
                setTorchOn((v) => !v);
              }}
              onSwitchCamera={(nextFacing) => startCamera(nextFacing)}
              onToggleAutoCapture={() => setAutoCaptureEnabled((v) => !v)}
              onToggleTwoStepMode={() => {
                setTwoStepMode((v) => !v);
                setCaptureStep('front');
                setCapturedFrontUrl(null);
              }}
              onAnalyzeFrontOnly={async () => {
                if (!capturedFrontUrl) return;
                const url = capturedFrontUrl;
                stopCamera();
                await launchExtraction({ files: [url] });
              }}
              onResetCaptureStep={() => {
                setCaptureStep('front');
                setCapturedFrontUrl(null);
                sharpStreakRef.current = 0;
                setSharpStreak(0);
              }}
              onLockLiveResult={handleLockLiveResult}
              onSnapPhoto={captureCameraSnapshot}
              onRetryCamera={() => startCamera(facingMode)}
            />
          )}

          {activeTab === 'barcode' && (
            <div className="space-y-5 max-w-2xl">
              <div
                {...barcodeDropzone.dropProps}
                className={`border-2 border-dashed rounded-2xl p-6 text-center space-y-3 transition ${
                  barcodeDropzone.isDragOver
                    ? 'border-limebolt-400 bg-limebolt-400/15'
                    : 'border-zinc-300 dark:border-white/15 bg-black/[0.02] dark:bg-white/[0.02]'
                }`}
              >
                <p className="text-sm font-display font-semibold text-zinc-900 dark:text-white">
                  {barcodeDropzone.isDragOver
                    ? 'Drop barcode image here to decode'
                    : 'Drag & drop a barcode photo here, or use the buttons below'}
                </p>
                <div className="flex flex-wrap justify-center gap-2.5">
                  <Button
                    type="button"
                    onClick={() => handleTabSwitch('camera')}
                    disabled={isScanning}
                  >
                    <Camera className="w-4 h-4" />
                    <span>Scan Barcode with Camera</span>
                  </Button>

                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-xl gs-glass border border-zinc-300 dark:border-white/15 hover:border-limebolt-400/50 text-xs sm:text-sm font-semibold text-zinc-900 dark:text-white cursor-pointer transition">
                    <Upload className="w-4 h-4 text-limebolt-500" />
                    <span>Upload Barcode Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        await handleBarcodeImageFile(file);
                      }}
                    />
                  </label>
                </div>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!barcodeInput.trim()) return;
                  launchExtraction({ barcode: barcodeInput.trim() });
                }}
                className="space-y-3"
              >
                <div className="space-y-1.5">
                  <label htmlFor="barcode-input" className="text-xs font-mono uppercase text-zinc-500">
                    Or Enter EAN / UPC Barcode Number
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="barcode-input"
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="e.g. 748927056587 or 8906116950016"
                      className="flex-1 px-4 py-3 rounded-xl gs-glass font-mono text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                    />
                    <Button type="submit" disabled={!barcodeInput.trim() || isScanning}>
                      <Barcode className="w-4 h-4" />
                      <span>Lookup Barcode</span>
                    </Button>
                  </div>
                </div>
              </form>

              <div className="space-y-2 pt-2 border-t border-zinc-900/10 dark:border-white/10">
                <p className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                  Quick Sample Supplement Barcodes (1-Click Test)
                </p>
                <div className="flex flex-wrap gap-2">
                  {SAMPLE_BARCODES.map((b) => (
                    <button
                      key={b.code}
                      type="button"
                      disabled={isScanning}
                      onClick={() => {
                        setBarcodeInput(b.code);
                        launchExtraction({ barcode: b.code });
                      }}
                      className="px-3 py-1.5 rounded-xl gs-glass border border-zinc-900/10 dark:border-white/10 hover:border-limebolt-400/50 text-left cursor-pointer transition"
                    >
                      <span className="block text-xs font-semibold text-zinc-900 dark:text-white">{b.label}</span>
                      <span className="block text-[10px] font-mono text-zinc-500">#{b.code} • {b.hint}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'manual' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualText.trim()) return;
                launchExtraction({
                  manual: manualText.trim(),
                  userTypedName: manualName.trim() || null,
                });
              }}
              className="space-y-4"
            >
              <div>
                <label htmlFor="manual-product-name" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
                  Product Name (optional)
                </label>
                <input
                  id="manual-product-name"
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="e.g. Optimum Nutrition Gold Standard Whey"
                  className="w-full px-4 py-2.5 rounded-xl gs-glass text-sm text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                />
              </div>
              <div>
                <label htmlFor="manual-ingredients-text" className="block font-mono text-[10px] uppercase text-zinc-500 mb-1">
                  Supplement Facts &amp; Ingredients *
                </label>
                <textarea
                  id="manual-ingredients-text"
                  rows={4}
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  placeholder="Paste Supplement Facts & Ingredients verbatim (e.g. Whey Protein Isolate, Soy Lecithin, Sucralose...)"
                  className="w-full p-4 rounded-xl gs-glass font-mono text-xs text-zinc-950 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-limebolt-400"
                />
              </div>
              <Button type="submit" disabled={!manualText.trim() || isScanning}>
                <span>Analyze Label</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>
          )}

          {activeTab === 'demo' && (
            <Suspense
              fallback={
                <div className="py-10 text-center text-xs font-mono text-zinc-500">
                  Loading Demo Product Library...
                </div>
              }
            >
              <DemoProductLibrary healthProfile={healthProfile} />
            </Suspense>
          )}
        </GlassCard>
      )}

      {/* Personal Safety & Health Profile (Optional) */}
      {!cropTarget && !isScanning && !unreadableAlert && (
        <GlassCard className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Dietary &amp; Health Profile (Optional)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: 'drug_tested_athlete', label: 'Tested Athlete (WADA)' },
                { key: 'vegan', label: 'Vegan' },
                { key: 'under_18', label: 'Under 18' },
                { key: 'kidney_conscious', label: 'Kidney-Conscious' },
                { key: 'diabetic', label: 'Diabetic' },
              ].map((item) => (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={Boolean(healthProfile[item.key])}
                  onClick={() => setHealthProfile((p) => ({ ...p, [item.key]: !p[item.key] }))}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                    healthProfile[item.key]
                      ? 'bg-limebolt-400 text-zinc-950 border-limebolt-400 font-semibold'
                      : 'gs-glass text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {healthProfile[item.key] ? '✓ ' : ''}
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono text-zinc-500 mr-1">Allergies:</span>
            {['Milk', 'Soy', 'Gluten', 'Nuts', 'Eggs'].map((al) => {
              const active = (healthProfile.allergies || []).includes(al);
              return (
                <button
                  key={al}
                  type="button"
                  aria-pressed={active}
                  onClick={() =>
                    setHealthProfile((p) => {
                      const list = Array.isArray(p.allergies) ? p.allergies : [];
                      return {
                        ...p,
                        allergies: list.includes(al) ? list.filter((x) => x !== al) : [...list, al],
                      };
                    })
                  }
                  className={`px-2.5 py-0.5 rounded-full border transition cursor-pointer ${
                    active
                      ? 'bg-amber-500 text-zinc-950 border-amber-400 font-semibold'
                      : 'gs-glass text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {active ? `Avoid ${al}` : al}
                </button>
              );
            })}
          </div>
        </GlassCard>
      )}

      {/* Primary Analyze Ingredients Action Bar (Upload -> Profile -> Analyze) */}
      {!cropTarget && !isScanning && !unreadableAlert && activeTab === 'upload' && (
        <Button
          type="button"
          size="lg"
          disabled={loadedPhotosList.length === 0 || isScanning}
          onClick={() => launchExtraction({ files: loadedPhotosList.map((s) => s.dataUrl) })}
          className="w-full py-4 text-sm font-display font-bold tracking-wider uppercase"
        >
          <Sparkles className="w-4 h-4" />
          <span>
            {loadedPhotosList.length > 0
              ? 'Analyze Ingredients'
              : 'Upload a Photo Above to Analyze'}
          </span>
          <ArrowRight className="w-4 h-4" />
        </Button>
      )}

      {/* Quick Preset Samples */}
      {!cropTarget && !isScanning && !unreadableAlert && activeTab !== 'demo' && (
        <div className="space-y-3">
          <h3 className="text-xs font-mono uppercase tracking-wider text-zinc-500 dark:text-zinc-400 flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-limebolt-400" />
            <span>Or test with verified sample formulas</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {SAMPLE_PRODUCTS.map((sample) => (
              <GlassCard
                key={sample.id}
                hover
                onClick={() => handleRunSample(sample)}
                className="p-4 cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-display font-bold text-zinc-950 dark:text-white truncate">
                    {sample.name}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {sample.brand} • {sample.category}
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-zinc-400 shrink-0" />
              </GlassCard>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
