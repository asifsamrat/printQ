import { Navigate, Route, Routes } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

import LoginPage from "../pages/auth/LoginPage";
import RegisterPage from "../pages/auth/RegisterPage";

import CustomerDashboard from "../pages/customer/CustomerDashboard";
import OperatorDashboard from "../pages/operator/OperatorDashboard";
import AdminDashboard from "../pages/admin/AdminDashboard";
import StationDetailsPage from "../pages/customer/StationDetailsPage";
import UploadPrintJobPage from "../pages/customer/UploadPrintJobPage";
import PrintJobDetailsPage from "../pages/customer/PrintJobDetailsPage";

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

  if (!user) return <Navigate to="/login" replace />;

  switch (user.role) {
    case "CUSTOMER":
      return <Navigate to="/customer" replace />;
    case "OPERATOR":
      return <Navigate to="/operator" replace />;
    case "ADMIN":
      return <Navigate to="/admin" replace />;
    default:
      return <Navigate to="/login" replace />;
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
        element={
          <ProtectedRoute allowedRoles={["CUSTOMER"]}>
            <CustomerDashboard />
          </ProtectedRoute>
        }
      />

      <Route
        path="/operator"
        element={
          <ProtectedRoute allowedRoles={["OPERATOR", "ADMIN"]}>
            <OperatorDashboard />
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

      <Route
        path="/customer/stations/:stationId"
        element={
          <ProtectedRoute allowedRoles={["CUSTOMER"]}>
            <StationDetailsPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/customer/stations/:stationId/upload"
        element={
          <ProtectedRoute allowedRoles={["CUSTOMER"]}>
            <UploadPrintJobPage />
          </ProtectedRoute>
        }
      />

      <Route
        path="/customer/jobs/:jobId"
        element={
          <ProtectedRoute allowedRoles={["CUSTOMER"]}>
            <PrintJobDetailsPage />
          </ProtectedRoute>
        }
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
