import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Printer,
  ChevronDown,
  LogOut,
  ArrowRightLeft,
  User,
  ListOrdered,
  Clock,
  BarChart3,
  Settings,
  RefreshCw,
  UserCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Calendar,
  Layers,
  Power,
  MapPin,
  Phone,
  Save,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import {
  getAssignedStations,
  getStationQueue,
  getStationWaitingList,
  callNextCustomer,
  callNextWaitingCustomer,
  startPrintingJob,
  completePrintingJob,
  markCustomerAbsent,
} from "../../api/operatorApi";
import { updateStation } from "../../api/stationApi";
import type { OperatorStation, WaitingListEntry } from "../../types/operator";
import type { PrintJob } from "../../types/printJob";
import { usePrintQWebSocket, type WebSocketEvent } from "../../hooks/usePrintQWebSocket";

type NavTab = "queue" | "waiting" | "summary" | "settings" | "profile";

export default function OperatorDashboardPage() {
  const { user, logout, switchRole } = useAuth();
  const navigate = useNavigate();

  // Navigation tab state
  const [activeTab, setActiveTab] = useState<NavTab>("queue");

  // Single station & queues (one account, one station)
  const [station, setStation] = useState<OperatorStation | null>(null);
  const [queue, setQueue] = useState<PrintJob[]>([]);
  const [waitingList, setWaitingList] = useState<WaitingListEntry[]>([]);
  const [activeJob, setActiveJob] = useState<PrintJob | null>(null);

  // Completed history jobs for overall summary calculations
  const [completedJobs, setCompletedJobs] = useState<PrintJob[]>([]);
  const [rejectedCount] = useState<number>(0);

  // Station settings state
  const [stationName, setStationName] = useState("");
  const [stationAddress, setStationAddress] = useState("");
  const [stationPhone, setStationPhone] = useState("");
  const [stationIsOpen, setStationIsOpen] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState("");

  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [error, setError] = useState("");

  // Switch to customer role
  const handleSwitchToCustomer = async () => {
    try {
      setSwitching(true);
      await switchRole("CUSTOMER");
      navigate("/customer");
    } catch (err) {
      console.error("Failed to switch role:", err);
      navigate("/customer");
    } finally {
      setSwitching(false);
    }
  };

  // Load the station assigned to this account
  const loadStationData = useCallback(async (stationId: string) => {
    if (!stationId) return;

    try {
      setError("");
      const [queueData, waitingData] = await Promise.all([
        getStationQueue(stationId),
        getStationWaitingList(stationId),
      ]);
      setQueue(queueData);
      setWaitingList(waitingData);
    } catch (err) {
      console.error("Failed to load queue data:", err);
      setError("Unable to retrieve queue data for this station.");
    }
  }, []);

  const loadStations = useCallback(async () => {
    try {
      setLoading(true);
      const data = await getAssignedStations();
      if (data && data.length > 0) {
        const primary = data[0];
        setStation(primary);
        setStationName(primary.name);
        setStationAddress(primary.address || "");
        setStationPhone(primary.phone || "");
        setStationIsOpen(primary.is_open);
        await loadStationData(primary.id);
      }
    } catch (err) {
      console.error("Failed to load operator station:", err);
      setError("Unable to retrieve station details.");
    } finally {
      setLoading(false);
    }
  }, [loadStationData]);

  useEffect(() => {
    loadStations();
  }, [loadStations]);

  // WebSocket Live Updates
  const handleWebSocketEvent = useCallback(
    (event: WebSocketEvent) => {
      if (
        event.type === "QUEUE_UPDATED" ||
        event.type === "WAITING_LIST_UPDATED"
      ) {
        if (station) {
          loadStationData(station.id);
        }
      }
    },
    [station, loadStationData]
  );

  usePrintQWebSocket({
    stationId: station?.id,
    onEvent: handleWebSocketEvent,
    enabled: !!station?.id,
  });

  // Station Queue Handlers
  const handleCallNext = async () => {
    if (!station) return;
    try {
      setActionLoading(true);
      setError("");
      const job = await callNextCustomer(station.id);
      setActiveJob(job);
      await loadStationData(station.id);
    } catch (err: any) {
      console.error("Failed to call next customer:", err);
      setError(err?.response?.data?.error || "Failed to call next customer.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleCallWaiting = async () => {
    if (!station) return;
    try {
      setActionLoading(true);
      setError("");
      const { job } = await callNextWaitingCustomer(station.id);
      setActiveJob(job);
      await loadStationData(station.id);
    } catch (err: any) {
      console.error("Failed to call waiting customer:", err);
      setError(err?.response?.data?.error || "Failed to call next waiting customer.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleStartPrinting = async () => {
    if (!activeJob) return;
    try {
      setActionLoading(true);
      setError("");
      const job = await startPrintingJob(activeJob.id);
      setActiveJob(job);
      if (station) await loadStationData(station.id);
    } catch (err: any) {
      console.error("Failed to start printing:", err);
      setError(err?.response?.data?.error || "Failed to start printing.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleComplete = async () => {
    if (!activeJob) return;
    try {
      setActionLoading(true);
      setError("");
      await completePrintingJob(activeJob.id);
      setCompletedJobs((prev) => [activeJob, ...prev]);
      setActiveJob(null);
      if (station) await loadStationData(station.id);
    } catch (err: any) {
      console.error("Failed to complete job:", err);
      setError(err?.response?.data?.error || "Failed to complete printing job.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleMarkAbsent = async () => {
    if (!activeJob) return;
    try {
      setActionLoading(true);
      setError("");
      await markCustomerAbsent(activeJob.id);
      setActiveJob(null);
      if (station) await loadStationData(station.id);
    } catch (err: any) {
      console.error("Failed to mark absent:", err);
      setError(err?.response?.data?.error || "Failed to mark customer absent.");
    } finally {
      setActionLoading(false);
    }
  };

  // Toggle station Open / Closed status
  const handleToggleOpenStatus = async () => {
    if (!station) return;
    try {
      setActionLoading(true);
      const updated = await updateStation(station.id, { is_open: !stationIsOpen });
      setStationIsOpen(updated.is_open);
      setStation((prev) => (prev ? { ...prev, is_open: updated.is_open } : null));
    } catch (err: any) {
      console.error("Failed to toggle station status:", err);
      setError("Unable to update station status.");
    } finally {
      setActionLoading(false);
    }
  };

  // Save station settings
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!station) return;
    try {
      setActionLoading(true);
      setSettingsSuccess("");
      setError("");
      const updated = await updateStation(station.id, {
        name: stationName,
        address: stationAddress,
        phone: stationPhone,
        is_open: stationIsOpen,
      });
      setStation(updated);
      setSettingsSuccess("Station settings updated successfully!");
      setTimeout(() => setSettingsSuccess(""), 3000);
    } catch (err: any) {
      console.error("Failed to save station settings:", err);
      setError("Failed to update station settings.");
    } finally {
      setActionLoading(false);
    }
  };

  // Metrics for Summary Tab
  const totalCompleted = completedJobs.length;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneWeekAgo = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  const oneMonthAgo = now.getTime() - 30 * 24 * 60 * 60 * 1000;

  const todayCount = completedJobs.filter(
    (j) => j.completed_at && new Date(j.completed_at).getTime() >= todayStart
  ).length;

  const weekCount = completedJobs.filter(
    (j) => j.completed_at && new Date(j.completed_at).getTime() >= oneWeekAgo
  ).length;

  const monthCount = completedJobs.filter(
    (j) => j.completed_at && new Date(j.completed_at).getTime() >= oneMonthAgo
  ).length;

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : "S";

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Bar: Same style as User view, without Send File and My Jobs */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-3 py-2.5 sm:px-6 sm:py-3.5 lg:px-8 w-full">
          {/* Brand Logo & Station Tag */}
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              to="/operator"
              className="flex items-center gap-2 sm:gap-2.5 text-xl sm:text-2xl font-bold tracking-tight text-primary-700"
            >
              <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-primary-600 text-white shadow-sm shadow-primary-200">
                <Printer size={20} className="sm:hidden" />
                <Printer size={22} className="hidden sm:block" />
              </div>
              <span>PrintQ</span>
            </Link>

            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              Station Console
            </span>
          </div>

          {/* Right Header Controls: Open/Close status & Profile Menu */}
          <div className="flex items-center gap-2 sm:gap-3">
            {station && (
              <button
                type="button"
                onClick={handleToggleOpenStatus}
                disabled={actionLoading}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-1.5 text-xs font-bold transition shadow-sm ${
                  stationIsOpen
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                    : "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                }`}
                title="Toggle Station Online / Offline"
              >
                <Power size={13} />
                <span className="hidden xs:inline">{stationIsOpen ? "Station Open" : "Station Closed"}</span>
                <span className="xs:hidden">{stationIsOpen ? "Open" : "Closed"}</span>
              </button>
            )}

            {/* Profile Avatar & Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className="flex items-center gap-2 rounded-xl p-1 text-slate-700 transition hover:bg-slate-100 focus:outline-none"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-700 text-sm font-bold text-white shadow-sm">
                  {userInitial}
                </div>
                <div className="hidden text-left md:block">
                  <p className="text-xs font-bold text-slate-900 leading-tight">
                    {user?.name || "Station"}
                  </p>
                  <p className="text-[11px] text-slate-500 capitalize leading-tight">
                    {station?.name || "Printer Station"}
                  </p>
                </div>
                <ChevronDown size={14} className="text-slate-400" />
              </button>

              {dropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setDropdownOpen(false)} />
                  <div className="absolute right-0 top-full z-50 mt-1.5 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5">
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="text-xs font-bold text-slate-900">{user?.name}</p>
                      <p className="truncate text-[11px] text-slate-500">{user?.email}</p>
                    </div>

                    <button
                      type="button"
                      disabled={switching}
                      onClick={handleSwitchToCustomer}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
                    >
                      <ArrowRightLeft size={14} className="text-primary-600" />
                      <span>{switching ? "Switching..." : "Switch to Customer"}</span>
                    </button>

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => logout()}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                    >
                      <LogOut size={14} />
                      <span>Log Out</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Layout: Left Navigation + Main Content Area */}
      <div className="mx-auto flex max-w-7xl w-full flex-1 flex-col md:flex-row px-3 py-4 sm:px-6 sm:py-6 lg:px-8 gap-5 lg:gap-6">
        {/* Left Navbar */}
        <aside className="w-60 shrink-0 hidden md:block">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm space-y-1">
            <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Station Menu
            </div>

            <button
              type="button"
              onClick={() => setActiveTab("queue")}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                activeTab === "queue"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <ListOrdered size={16} />
                <span>Current Queue</span>
              </div>
              <span className="rounded-full bg-primary-100 px-2 py-0.5 text-[11px] font-bold text-primary-800">
                {queue.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("waiting")}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                activeTab === "waiting"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <Clock size={16} />
                <span>Waiting Queue</span>
              </div>
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                {waitingList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("summary")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                activeTab === "summary"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <BarChart3 size={16} />
              <span>Overall Summary</span>
            </button>

            <div className="my-2 border-t border-slate-100" />

            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                activeTab === "settings"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <Settings size={16} />
              <span>Settings</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("profile")}
              className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-xs font-bold transition ${
                activeTab === "profile"
                  ? "bg-primary-50 text-primary-700 shadow-sm"
                  : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
              }`}
            >
              <User size={16} />
              <span>Profile</span>
            </button>
          </div>
        </aside>

        {/* Mobile Sub-Navigation Bar */}
        <div className="md:hidden flex overflow-x-auto gap-2 pb-1.5 scrollbar-none w-full -mx-1 px-1">
          <button
            type="button"
            onClick={() => setActiveTab("queue")}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition shadow-sm ${
              activeTab === "queue"
                ? "bg-primary-600 text-white shadow-primary-200"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <ListOrdered size={15} />
            <span>Queue</span>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${
                activeTab === "queue"
                  ? "bg-white/20 text-white"
                  : "bg-primary-100 text-primary-800"
              }`}
            >
              {queue.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("waiting")}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition shadow-sm ${
              activeTab === "waiting"
                ? "bg-primary-600 text-white shadow-primary-200"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Clock size={15} />
            <span>Waiting</span>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10px] font-black ${
                activeTab === "waiting"
                  ? "bg-white/20 text-white"
                  : "bg-amber-100 text-amber-800"
              }`}
            >
              {waitingList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("summary")}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition shadow-sm ${
              activeTab === "summary"
                ? "bg-primary-600 text-white shadow-primary-200"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <BarChart3 size={15} />
            <span>Summary</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition shadow-sm ${
              activeTab === "settings"
                ? "bg-primary-600 text-white shadow-primary-200"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Settings size={15} />
            <span>Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition shadow-sm ${
              activeTab === "profile"
                ? "bg-primary-600 text-white shadow-primary-200"
                : "bg-white text-slate-700 border border-slate-200 hover:bg-slate-50"
            }`}
          >
            <User size={15} />
            <span>Profile</span>
          </button>
        </div>

        {/* Content Panel Area */}
        <main className="flex-1 min-w-0 space-y-5">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-700 flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading && (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500">
              Loading station data...
            </div>
          )}

          {/* TAB 1: CURRENT QUEUE */}
          {!loading && activeTab === "queue" && (
            <div className="space-y-5">
              {/* Active Call / Printing Operations */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 sm:pb-4">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">Current Queue Actions</h2>
                    <p className="text-xs text-slate-500">Call and process customer print documents</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => station && loadStationData(station.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                  >
                    <RefreshCw size={13} />
                    <span>Refresh</span>
                  </button>
                </div>

                {activeJob ? (
                  <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/50 p-4 sm:p-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-blue-600">
                          Active Document in Process
                        </span>
                        <h3 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
                          Serial #{activeJob.serial_number ?? "—"}
                        </h3>
                        <p className="text-xs font-medium text-slate-600 mt-1">
                          {activeJob.copies} copies · {activeJob.paper_size} · {activeJob.color_mode} ·{" "}
                          {activeJob.double_sided ? "Double-sided" : "Single-sided"}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">Status: {activeJob.status}</p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                        {activeJob.status === "CALLED" && (
                          <>
                            <button
                              type="button"
                              onClick={handleStartPrinting}
                              disabled={actionLoading}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50 transition"
                            >
                              <Printer size={15} />
                              <span>Start Printing</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleMarkAbsent}
                              disabled={actionLoading}
                              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition"
                            >
                              <Clock size={14} />
                              <span>Absent & Wait</span>
                            </button>
                          </>
                        )}

                        {activeJob.status === "PRINTING" && (
                          <button
                            type="button"
                            onClick={handleComplete}
                            disabled={actionLoading}
                            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50 transition"
                          >
                            <UserCheck size={15} />
                            <span>Finish & Complete Job</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 sm:p-6 text-center sm:text-left">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800">No active job currently</h4>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {queue.length} customer document{queue.length === 1 ? "" : "s"} waiting in normal queue.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleCallNext}
                      disabled={actionLoading || queue.length === 0}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-600 px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50 transition"
                    >
                      <UserCheck size={16} />
                      <span>Call Next Customer ({queue.length})</span>
                    </button>
                  </div>
                )}
              </section>

              {/* Normal Queue Table / Cards */}
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="text-sm font-bold text-slate-900">Normal FIFO Queue ({queue.length})</h3>
                  <span className="text-xs text-slate-400">Order by arrival</span>
                </div>

                <div className="mt-3 divide-y divide-slate-100">
                  {queue.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">No customers in normal queue.</div>
                  ) : (
                    queue.map((job) => (
                      <div key={job.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 py-3">
                        <div>
                          <p className="text-sm font-bold text-slate-900">Serial #{job.serial_number}</p>
                          <p className="text-xs text-slate-500">
                            {job.copies} copies · {job.paper_size} · {job.color_mode} ·{" "}
                            {job.double_sided ? "Duplex" : "Single"}
                          </p>
                        </div>
                        <span className="self-start sm:self-auto rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600 mt-1 sm:mt-0">
                          {job.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 2: WAITING QUEUE */}
          {!loading && activeTab === "waiting" && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-3">
                  <div>
                    <h2 className="text-sm sm:text-base font-bold text-slate-900">Waiting List Queue ({waitingList.length})</h2>
                    <p className="text-xs text-slate-500">
                      Customers who were absent when called and placed on hold
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleCallWaiting}
                    disabled={actionLoading || waitingList.length === 0}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 transition w-full sm:w-auto"
                  >
                    <Clock size={14} />
                    <span>Call Waiting Customer</span>
                  </button>
                </div>

                <div className="mt-3 divide-y divide-slate-100">
                  {waitingList.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">No customers currently in waiting list.</div>
                  ) : (
                    waitingList.map((entry) => (
                      <div key={entry.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 py-3">
                        <div>
                          <p className="text-sm font-bold text-amber-700">Waiting #{entry.waiting_number}</p>
                          <p className="text-xs text-slate-500">
                            Status: <span className="font-semibold text-slate-700">{entry.status}</span>
                          </p>
                        </div>
                        <span className="self-start sm:self-auto rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700 border border-amber-200 mt-1 sm:mt-0">
                          On Hold
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: OVERALL SUMMARY */}
          {!loading && activeTab === "summary" && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900">Overall Printing Summary</h2>
                  <p className="text-xs text-slate-500">Comprehensive print volume and completion metrics</p>
                </div>

                <div className="mt-4 sm:mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
                  {/* Total Completed */}
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between text-emerald-600">
                      <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider">Total Printed</span>
                      <CheckCircle2 size={16} className="shrink-0" />
                    </div>
                    <p className="mt-1 sm:mt-2 text-xl sm:text-2xl font-black text-slate-900">{totalCompleted}</p>
                    <p className="text-[10px] sm:text-[11px] text-slate-500">Completed jobs</p>
                  </div>

                  {/* Rejected / Missed */}
                  <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between text-rose-600">
                      <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider">Rejected / Failed</span>
                      <XCircle size={16} className="shrink-0" />
                    </div>
                    <p className="mt-1 sm:mt-2 text-xl sm:text-2xl font-black text-slate-900">{rejectedCount}</p>
                    <p className="text-[10px] sm:text-[11px] text-slate-500">Cancelled or failed</p>
                  </div>

                  {/* Today Printed */}
                  <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between text-blue-600">
                      <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider">Today</span>
                      <Calendar size={16} className="shrink-0" />
                    </div>
                    <p className="mt-1 sm:mt-2 text-xl sm:text-2xl font-black text-slate-900">{todayCount}</p>
                    <p className="text-[10px] sm:text-[11px] text-slate-500">Printed today</p>
                  </div>

                  {/* Weekly & Monthly */}
                  <div className="rounded-xl border border-purple-100 bg-purple-50/40 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between text-purple-600">
                      <span className="text-[10px] sm:text-xs font-bold uppercase tracking-wider">Week / Month</span>
                      <Layers size={16} className="shrink-0" />
                    </div>
                    <p className="mt-1 sm:mt-2 text-xl sm:text-2xl font-black text-slate-900">
                      {weekCount} <span className="text-xs font-normal text-slate-400">/ {monthCount}</span>
                    </p>
                    <p className="text-[10px] sm:text-[11px] text-slate-500">Last 7d / Last 30d</p>
                  </div>
                </div>

                {/* Additional Metrics Breakdown */}
                <div className="mt-5 sm:mt-6 rounded-xl border border-slate-100 p-3.5 sm:p-4 bg-slate-50/50">
                  <h4 className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-slate-600 mb-2 sm:mb-3">
                    Station Status Breakdown
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 text-xs">
                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Queue In Line</span>
                      <span className="text-base sm:text-lg font-bold text-primary-700">{queue.length} documents</span>
                    </div>
                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Waiting On Hold</span>
                      <span className="text-base sm:text-lg font-bold text-amber-700">{waitingList.length} documents</span>
                    </div>
                    <div className="bg-white p-3 rounded-lg border border-slate-200">
                      <span className="text-slate-500 block">Operational Mode</span>
                      <span className={`text-base sm:text-lg font-bold ${stationIsOpen ? "text-emerald-700" : "text-rose-700"}`}>
                        {stationIsOpen ? "Accepting Jobs" : "Offline"}
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: STATION SETTINGS */}
          {!loading && activeTab === "settings" && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">Station Configuration</h2>
                  <p className="text-xs text-slate-500">Manage station identity, opening status, and details</p>
                </div>

                {settingsSuccess && (
                  <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                    {settingsSuccess}
                  </div>
                )}

                <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Station Name</label>
                    <input
                      type="text"
                      value={stationName}
                      onChange={(e) => setStationName(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-medium text-slate-800 outline-none focus:border-primary-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Station Address</label>
                    <input
                      type="text"
                      value={stationAddress}
                      onChange={(e) => setStationAddress(e.target.value)}
                      required
                      className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-medium text-slate-800 outline-none focus:border-primary-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={stationPhone}
                      onChange={(e) => setStationPhone(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-2.5 text-xs font-medium text-slate-800 outline-none focus:border-primary-500"
                    />
                  </div>

                  <div className="pt-2">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={stationIsOpen}
                        onChange={(e) => setStationIsOpen(e.target.checked)}
                        className="h-4 w-4 rounded accent-primary-600"
                      />
                      <span>Station is Open & Ready for customer submissions</span>
                    </label>
                  </div>

                  <div className="pt-3">
                    <button
                      type="submit"
                      disabled={actionLoading}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-primary-700 disabled:opacity-50"
                    >
                      <Save size={14} />
                      <span>{actionLoading ? "Saving..." : "Save Settings"}</span>
                    </button>
                  </div>
                </form>
              </section>
            </div>
          )}

          {/* TAB 5: PROFILE */}
          {!loading && activeTab === "profile" && (
            <div className="space-y-5">
              <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
                <div className="border-b border-slate-100 pb-3">
                  <h2 className="text-base font-bold text-slate-900">Operator Profile</h2>
                  <p className="text-xs text-slate-500">Account and assigned printing station overview</p>
                </div>

                <div className="mt-5 space-y-4 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-600 text-xl font-bold text-white shadow-md shadow-primary-200">
                      {userInitial}
                    </div>
                    <div>
                      <p className="text-base font-bold text-slate-900">{user?.name}</p>
                      <p className="text-slate-500">{user?.email}</p>
                      <span className="mt-1 inline-block rounded-md bg-primary-50 px-2 py-0.5 text-[11px] font-bold text-primary-700">
                        {user?.role} ACCOUNT
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-2 mt-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      Assigned Printing Station
                    </h4>
                    <p className="font-bold text-slate-900">{station?.name || "No station assigned"}</p>
                    <p className="text-slate-600 flex items-center gap-1">
                      <MapPin size={12} className="text-slate-400" />
                      <span>{station?.address || "—"}</span>
                    </p>
                    <p className="text-slate-600 flex items-center gap-1">
                      <Phone size={12} className="text-slate-400" />
                      <span>{station?.phone || "—"}</span>
                    </p>
                  </div>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
