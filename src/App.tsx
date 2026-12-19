import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './data/AuthContext';
import { AppDataProvider, useAppData } from './data/AppData';
import { isConfigured } from './data/supabase';
import { ErrorBanner, FullSpinner, ToastProvider } from './components/ui';
import Layout from './components/Layout';
import Login from './pages/Login';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const LogPage = lazy(() => import('./pages/LogPage'));
const CalendarPage = lazy(() => import('./pages/CalendarPage'));
const ActivitiesPage = lazy(() => import('./pages/ActivitiesPage'));
const ActivityDetail = lazy(() => import('./pages/ActivityDetail'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const Onboarding = lazy(() => import('./pages/Onboarding'));

function SetupNeeded() {
  return (
    <div className="auth-wrap">
      <div className="card stack auth-card">
        <h1>Connect Supabase</h1>
        <p className="muted">
          LifeMetrics stores each person's activities in your own Supabase project. Copy <code>.env.example</code> to{' '}
          <code>.env</code>, set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>, apply the
          migration in <code>supabase/migrations</code>, then restart the dev server. See the README for details.
        </p>
      </div>
    </div>
  );
}

function RequireAuth() {
  const { user, loading } = useAuth();
  if (loading) return <FullSpinner label="Checking your session" />;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AppDataProvider key={user.id}>
      <Gate />
    </AppDataProvider>
  );
}

/** Waits for the signed-in user's own data before rendering any screen. */
function Gate() {
  const { status, error, reload } = useAppData();
  if (status === 'loading') return <FullSpinner label="Loading your activities" />;
  if (status === 'error')
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <ErrorBanner message={error ?? 'Could not load your data.'} onRetry={() => void reload()} />
        </div>
      </div>
    );
  return <Outlet />;
}

function OnboardingGuard() {
  const { settings } = useAppData();
  return settings.onboarding_completed ? <Outlet /> : <Navigate to="/onboarding" replace />;
}

export default function App() {
  if (!isConfigured) return <SetupNeeded />;
  return (
    <AuthProvider>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<FullSpinner />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<RequireAuth />}>
                <Route path="/onboarding" element={<Onboarding />} />
                <Route element={<OnboardingGuard />}>
                  <Route element={<Layout />}>
                    <Route index element={<Dashboard />} />
                    <Route path="log" element={<LogPage />} />
                    <Route path="calendar" element={<CalendarPage />} />
                    <Route path="activities" element={<ActivitiesPage />} />
                    <Route path="activities/:id" element={<ActivityDetail />} />
                    <Route path="settings" element={<SettingsPage />} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </AuthProvider>
  );
}
