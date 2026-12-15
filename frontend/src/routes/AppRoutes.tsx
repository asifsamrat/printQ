import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

const LoginPage = lazy(() => import("../pages/auth/LoginPage"));
const RegisterPage = lazy(() => import("../pages/auth/RegisterPage"));
const CustomerDashboard = lazy(() => import("../pages/customer/CustomerDashboard"));
const OperatorDashboardPage = lazy(() => import("../pages/operator/OperatorDashboardPage"));
const PrintJobHistoryPage = lazy(() => import("../pages/customer/PrintJobHistoryPage"));
const SavedStationsPage = lazy(() => import("../pages/customer/SavedStationsPage"));

function PageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-8">
      <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-500">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary-600 border-t-transparent" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <PageLoader />;
  }

  if (!user) {
    // Remember where the visitor was going so sign-in can send them back there.
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }

  return children;
}

function HomeRedirect() {
  const { user, loading } = useAuth();

  if (loading) {
    return <PageLoader />;
  }

  if (!user) return <Navigate to="/customer" replace />;

  if (user.role === "OPERATOR") {
    return <Navigate to="/operator" replace />;
  }

  return <Navigate to="/customer" replace />;
}

export default function AppRoutes() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />

        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />

        <Route path="/customer" element={<CustomerDashboard />} />

        <Route
          path="/customer/jobs"
          element={
            <ProtectedRoute>
              <PrintJobHistoryPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/customer/saved-stations"
          element={
            <ProtectedRoute>
              <SavedStationsPage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/customer/jobs/:jobId"
          element={<Navigate to="/customer/jobs" replace />}
        />

        <Route
          path="/operator"
          element={
            <ProtectedRoute>
              <OperatorDashboardPage />
            </ProtectedRoute>
          }
        />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
