export const loadScannerPage = () => import('../pages/ScannerPage');
export const loadDemoLibraryPage = () => import('../pages/DemoLibraryPage');
export const loadResultPage = () => import('../pages/ResultPage');
export const loadComparePage = () => import('../pages/ComparePage');
export const loadSavedPage = () => import('../pages/SavedPage');
export const loadHistoryPage = () => import('../pages/HistoryPage');
export const loadPricingPage = () => import('../pages/PricingPage');
export const loadUpiCheckoutPage = () => import('../pages/UpiCheckoutPage');
export const loadAuthPage = () => import('../pages/AuthPage');
export const loadVerifyEmailPage = () => import('../pages/VerifyEmailPage');
export const loadGymGuardPage = () => import('../pages/GymGuardPage');
export const loadAboutShowcasePage = () => import('../pages/AboutShowcasePage');

const ROUTE_PRELOAD_MAP = {
  '/scan': loadScannerPage,
  '/demo': loadDemoLibraryPage,
  '/compare': loadComparePage,
  '/saved': loadSavedPage,
  '/history': loadHistoryPage,
  '/pricing': loadPricingPage,
  '/guardian': loadGymGuardPage,
  '/about': loadAboutShowcasePage,
  '/auth': loadAuthPage,
};

const prefetched = new Set();

export function prefetchRoute(path) {
  const loader = ROUTE_PRELOAD_MAP[path];
  if (!loader || prefetched.has(path)) return;
  prefetched.add(path);
  loader().catch(() => {
    prefetched.delete(path);
  });
}
