import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useNavigate, useLocation } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { AuthProvider } from './context/AuthContext';
import { I18nProvider } from './context/I18nContext';
import { ToastProvider } from './context/ToastContext';
import { StoreProvider } from './context/StoreContext';
import { readSharedReportFromUrl } from './utils/shareReport';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import {
  ProtectedRoute,
  GuestOnlyRoute,
  VerifyEmailOnlyRoute,
} from './components/ProtectedRoute';
import LandingPage from './pages/LandingPage';
import { SkeletonCard, GlassCard, Button } from './components/ui/Primitives';

import {
  loadScannerPage,
  loadDemoLibraryPage,
  loadResultPage,
  loadComparePage,
  loadSavedPage,
  loadHistoryPage,
  loadPricingPage,
  loadUpiCheckoutPage,
  loadAuthPage,
  loadVerifyEmailPage,
  loadGymGuardPage,
  loadAboutShowcasePage,
  prefetchRoute,
} from './utils/routePreloaders';

const ScannerPage = lazy(loadScannerPage);
const DemoLibraryPage = lazy(loadDemoLibraryPage);
const ResultPage = lazy(loadResultPage);
const ComparePage = lazy(loadComparePage);
const SavedPage = lazy(loadSavedPage);
const HistoryPage = lazy(loadHistoryPage);
const PricingPage = lazy(loadPricingPage);
const UpiCheckoutPage = lazy(loadUpiCheckoutPage);
const AuthPage = lazy(loadAuthPage);
const VerifyEmailPage = lazy(loadVerifyEmailPage);
const GymGuardPage = lazy(loadGymGuardPage);
const AboutShowcasePage = lazy(loadAboutShowcasePage);
const TermsPage = lazy(() =>
  import('./pages/LegalAndNotFoundPages').then((m) => ({ default: m.TermsPage }))
);
const PrivacyPage = lazy(() =>
  import('./pages/LegalAndNotFoundPages').then((m) => ({ default: m.PrivacyPage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/LegalAndNotFoundPages').then((m) => ({ default: m.NotFoundPage }))
);

class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'Unexpected render error.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-md mx-auto px-4 py-20 text-center">
          <GlassCard className="p-8 space-y-4">
            <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
            <h2 className="text-xl font-display font-bold">Something went wrong</h2>
            <p className="text-xs text-zinc-500">{this.state.message}</p>
            <Button onClick={() => window.location.assign('/')}>Reload Home</Button>
          </GlassCard>
        </div>
      );
    }
    return this.props.children;
  }
}

function RouteLoadingFallback() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-12 grid grid-cols-1 md:grid-cols-2 gap-5">
      <SkeletonCard rows={4} />
      <SkeletonCard rows={4} />
    </div>
  );
}

function ScrollAndShareWatcher() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  useEffect(() => {
    if (search.includes('report=')) {
      const shared = readSharedReportFromUrl();
      if (shared && !pathname.startsWith('/result/')) {
        navigate('/result/shared', { state: { scanResult: shared } });
      }
    }
  }, [search, pathname, navigate]);

  // Warm primary /scan chunk gently on idle; other routes prefetch cleanly on hover/focus
  useEffect(() => {
    const prefetch = () => prefetchRoute('/scan');
    const rIC = typeof window !== 'undefined' && window.requestIdleCallback;
    if (rIC) {
      const id = rIC(prefetch, { timeout: 2200 });
      return () => window.cancelIdleCallback?.(id);
    }
    const tid = setTimeout(prefetch, 1400);
    return () => clearTimeout(tid);
  }, []);

  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <ToastProvider>
          <StoreProvider>
            <BrowserRouter>
              <ScrollAndShareWatcher />
              <div className="min-h-screen flex flex-col">
                <Navbar />
                <main className="flex-1">
                  <PageErrorBoundary>
                    <Suspense fallback={<RouteLoadingFallback />}>
                      <Routes>
                        <Route path="/" element={<LandingPage />} />
                        <Route path="/scan" element={<ProtectedRoute><ScannerPage /></ProtectedRoute>} />
                        <Route path="/demo" element={<ProtectedRoute><DemoLibraryPage /></ProtectedRoute>} />
                        <Route path="/result/:id" element={<ProtectedRoute><ResultPage /></ProtectedRoute>} />
                        <Route path="/compare" element={<ProtectedRoute><ComparePage /></ProtectedRoute>} />
                        <Route path="/saved" element={<ProtectedRoute><SavedPage /></ProtectedRoute>} />
                        <Route path="/history" element={<ProtectedRoute><HistoryPage /></ProtectedRoute>} />
                        <Route path="/pricing" element={<ProtectedRoute><PricingPage /></ProtectedRoute>} />
                        <Route path="/checkout/:planId" element={<ProtectedRoute><UpiCheckoutPage /></ProtectedRoute>} />
                        <Route path="/auth" element={<GuestOnlyRoute><AuthPage /></GuestOnlyRoute>} />
                        <Route path="/verify-email" element={<VerifyEmailOnlyRoute><VerifyEmailPage /></VerifyEmailOnlyRoute>} />
                        <Route path="/guardian" element={<ProtectedRoute><GymGuardPage /></ProtectedRoute>} />
                        <Route path="/about" element={<AboutShowcasePage />} />
                        <Route path="/terms" element={<TermsPage />} />
                        <Route path="/privacy" element={<PrivacyPage />} />
                        <Route path="*" element={<NotFoundPage />} />
                      </Routes>
                    </Suspense>
                  </PageErrorBoundary>
                </main>
                <Footer />
              </div>
            </BrowserRouter>
          </StoreProvider>
        </ToastProvider>
      </I18nProvider>
    </AuthProvider>
  );
}
