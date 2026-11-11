import { useAuth } from "../../context/AuthContext";

export default function OperatorDashboard() {
  const { user, logout } = useAuth();

  return (
    <main className="min-h-screen p-8">
      <h1 className="text-3xl font-bold">Operator Dashboard</h1>
      <p className="mt-2 text-slate-500">
        Welcome, {user?.name}. Manage your station queue here.
      </p>

      <button
        onClick={logout}
        className="mt-6 rounded-lg bg-slate-900 px-5 py-2 text-white"
      >
        Logout
      </button>
    </main>
  );
}
