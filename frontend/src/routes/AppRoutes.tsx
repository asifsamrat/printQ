import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

import LoginPage from "../pages/auth/LoginPage";
import RegisterPage from "../pages/auth/RegisterPage";

import CustomerDashboard from "../pages/customer/CustomerDashboard";
import OperatorDashboardPage from "../pages/operator/OperatorDashboardPage";
import PrintJobHistoryPage from "../pages/customer/PrintJobHistoryPage";
import SavedStationsPage from "../pages/customer/SavedStationsPage";

function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-8 text-sm font-medium text-slate-500">
        Loading...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function HomeRedirect() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-8 text-sm font-medium text-slate-500">
        Loading...
      </div>
    );
  }

  if (!user) return <Navigate to="/customer" replace />;

  if (user.role === "OPERATOR") {
    return <Navigate to="/operator" replace />;
  }

  return <Navigate to="/customer" replace />;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />

      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route
        path="/customer"
        element={<CustomerDashboard />}
      />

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
  );
}
