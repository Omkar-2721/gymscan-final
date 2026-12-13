import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { SkeletonCard } from './ui/Primitives';

function AuthLoadingScreen() {
  return (
    <div className="max-w-xl mx-auto px-4 py-20 space-y-4">
      <SkeletonCard rows={3} />
    </div>
  );
}

/**
 * Blocks unauthenticated visitors (redirects to /auth?redirect=...) and
 * unverified email accounts (redirects to /verify-email).
 */
export function ProtectedRoute({ children }) {
  const { user, authLoading } = useAuth();
  const location = useLocation();

  if (authLoading) return <AuthLoadingScreen />;

  if (!user) {
    const wanted = `${location.pathname}${location.search || ''}`;
    return <Navigate to={`/auth?redirect=${encodeURIComponent(wanted)}`} replace />;
  }

  if (!user.emailVerified) {
    return <Navigate to="/verify-email" state={{ from: location.pathname }} replace />;
  }

  return children;
}

/**
 * Redirects fully signed-in & verified users away from /auth back to their target page.
 */
export function GuestOnlyRoute({ children }) {
  const { user, authLoading } = useAuth();
  const location = useLocation();

  if (authLoading) return <AuthLoadingScreen />;

  if (user && !user.emailVerified) {
    return <Navigate to="/verify-email" replace />;
  }

  if (user && user.emailVerified) {
    const params = new URLSearchParams(location.search);
    const target = params.get('redirect') || '/scan';
    return <Navigate to={target} replace />;
  }

  return children;
}

/**
 * Shows the inbox verification gate strictly to signed-in but unverified users.
 */
export function VerifyEmailOnlyRoute({ children }) {
  const { user, authLoading } = useAuth();

  if (authLoading) return <AuthLoadingScreen />;

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (user.emailVerified) {
    return <Navigate to="/scan" replace />;
  }

  return children;
}
