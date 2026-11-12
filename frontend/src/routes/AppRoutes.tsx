import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

import LoginPage from "../pages/auth/LoginPage";
import RegisterPage from "../pages/auth/RegisterPage";

import CustomerDashboard from "../pages/customer/CustomerDashboard";
import OperatorDashboardPage from "../pages/operator/OperatorDashboardPage";
import AdminDashboard from "../pages/admin/AdminDashboard";
import StationDetailsPage from "../pages/customer/StationDetailsPage";
import UploadPrintJobPage from "../pages/customer/UploadPrintJobPage";
import PrintJobDetailsPage from "../pages/customer/PrintJobDetailsPage";
import PrintJobHistoryPage from "../pages/customer/PrintJobHistoryPage";

import type { UserRole } from "../types/auth";

function ProtectedRoute({
  children,
  allowedRoles,
}: {
  children: React.ReactNode;
  allowedRoles: UserRole[];
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return <div className="p-8 text-center">Loading...</div>;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />;
  }

  return children;
}

function HomeRedirect() {
  const { user, loading } = useAuth();

  if (loading) return <div className="p-8 text-center">Loading...</div>;

  if (!user) return <Navigate to="/customer" replace />;

  switch (user.role) {
    case "CUSTOMER":
      return <Navigate to="/customer" replace />;
    case "OPERATOR":
      return <Navigate to="/operator" replace />;
    case "ADMIN":
      return <Navigate to="/admin" replace />;
    default:
      return <Navigate to="/customer" replace />;
  }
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
          <ProtectedRoute allowedRoles={["CUSTOMER", "OPERATOR", "ADMIN"]}>
            <PrintJobHistoryPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/customer/stations/:stationId"
        element={<StationDetailsPage />}
      />

      <Route
        path="/customer/stations/:stationId/upload"
        element={<UploadPrintJobPage />}
      />

      <Route
        path="/customer/jobs/:jobId"
        element={<PrintJobDetailsPage />}
      />

      <Route
        path="/operator"
        element={
          <ProtectedRoute allowedRoles={["OPERATOR", "ADMIN"]}>
            <OperatorDashboardPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/admin"
        element={
          <ProtectedRoute allowedRoles={["ADMIN"]}>
            <AdminDashboard />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
