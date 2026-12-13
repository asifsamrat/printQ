import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ListOrdered, Clock, Tag, BarChart3, AlertTriangle } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { printDocumentDirectly } from "../../utils/directPrinter";
import { getJobFileUrl } from "../../utils/apiConfig";
import {
  OperatorNavbar,
  type OperatorNavTab,
} from "../../components/operator/OperatorNavbar";
import { OperatorQueuePanel } from "../../components/operator/OperatorQueuePanel";
import { OperatorWaitingPanel } from "../../components/operator/OperatorWaitingPanel";
import { OperatorSummaryPanel } from "../../components/operator/OperatorSummaryPanel";
import { OperatorPricePlanPanel } from "../../components/operator/OperatorPricePlanPanel";
import { OperatorSettingsPanel } from "../../components/operator/OperatorSettingsPanel";
import {
  SidebarCustomerActivity,
  computeJobBilling,
  type RecentCustomerRecord,
} from "../../components/operator/SidebarCustomerActivity";
import type { ActivePrintConfig } from "../../components/operator/PrintConfigModal";
import { ConfirmModal } from "../../components/common/ConfirmModal";
import {
  getAssignedStations,
  getStationQueue,
  getStationWaitingList,
  getStationSummary,
  startPrintingJob,
  completePrintingJob,
  markCustomerAbsent,
  removeWaitingEntry,
  deletePrintJob,
  type StationSummaryResponse,
} from "../../api/operatorApi";
import type { OperatorStation, WaitingListEntry } from "../../types/operator";
import type { PrintJob } from "../../types/printJob";
import { usePrintQWebSocket, type WebSocketEvent } from "../../hooks/usePrintQWebSocket";

export default function OperatorDashboardPage() {
  const { user, logout, switchRole } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<OperatorNavTab>("queue");
  const [station, setStation] = useState<OperatorStation | null>(null);
  const [queue, setQueue] = useState<PrintJob[]>([]);
  const [waitingList, setWaitingList] = useState<WaitingListEntry[]>([]);
  const [summaryData, setSummaryData] = useState<StationSummaryResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [clearTarget, setClearTarget] = useState<"queue" | "waiting" | null>(null);
  const [recentCustomers, setRecentCustomers] = useState<RecentCustomerRecord[]>([]);
  const [reportRecords, setReportRecords] = useState<RecentCustomerRecord[]>([]);
  const [livePrintConfig, setLivePrintConfig] = useState<ActivePrintConfig | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [waitingSearchQuery, setWaitingSearchQuery] = useState("");
  const [emergencyJobIds, setEmergencyJobIds] = useState<string[]>([]);
  const [detectedJobPages, setDetectedJobPages] = useState<Record<string, number>>({});
  const [error, setError] = useState("");

  const loadStationData = useCallback(async (stationId: string) => {
    if (!stationId) return;
    try {
      const [queueData, waitingData, summaryResp] = await Promise.all([
        getStationQueue(stationId),
        getStationWaitingList(stationId),
        getStationSummary(stationId).catch(() => null),
      ]);
      setQueue(queueData || []);
      setWaitingList(waitingData || []);
      if (summaryResp) setSummaryData(summaryResp);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Unable to retrieve queue data.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        setLoading(true);
        const data = await getAssignedStations();
        if (data && data.length > 0) {
          const primary = data[0];
          setStation(primary);
          await loadStationData(primary.id);
        }
      } catch {
        setError("Unable to retrieve station details.");
      } finally {
        setLoading(false);
      }
    })();
  }, [loadStationData]);

  useEffect(() => {
    if (!station?.id) return;
    try {
      const raw = localStorage.getItem(`printq_report_records_${station.id}`);
      if (raw) {
        const parsed = JSON.parse(raw) as RecentCustomerRecord[];
        if (Array.isArray(parsed)) setReportRecords(parsed);
      }
    } catch {
      // Ignore storage errors
    }
  }, [station?.id]);

  useEffect(() => {
    if (!station?.id) return;
    const interval = setInterval(() => loadStationData(station.id), 15000);
    return () => clearInterval(interval);
  }, [station?.id, loadStationData]);

  const handleWebSocketEvent = useCallback(
    (event: WebSocketEvent) => {
      if (!station?.id) return;
      const targetStationId = event.data?.station_id as string | undefined;
      if (targetStationId && targetStationId !== station.id) return;

      if (
        event.type === "QUEUE_UPDATED" ||
        event.type === "WAITING_LIST_UPDATED" ||
        event.type === "JOB_CALLED" ||
        event.type === "JOB_PRINTING" ||
        event.type === "JOB_COMPLETED" ||
        event.type === "CUSTOMER_ABSENT"
      ) {
        loadStationData(station.id);
      } else if (event.type === "STATION_UPDATED" && typeof event.data?.is_open === "boolean") {
        setStation((prev) => (prev ? { ...prev, is_open: event.data.is_open } : prev));
      }
    },
    [station?.id, loadStationData]
  );

  usePrintQWebSocket({
    stationId: station?.id,
    onEvent: handleWebSocketEvent,
    enabled: !!station?.id,
  });

  const resolveFileId = (files?: { id?: string }[], fallbackId?: string, fileId?: string) =>
    fileId || (files && files.length > 0 && files[0].id ? files[0].id : fallbackId || "");

  const handlePreviewFile = (job: PrintJob, fileId?: string) => {
    window.open(getJobFileUrl(resolveFileId(job.files, job.id, fileId)), "_blank");
  };

  const handlePreviewWaitingFile = (entry: WaitingListEntry, fileId?: string) => {
    window.open(getJobFileUrl(resolveFileId(entry.files, entry.print_job_id, fileId)), "_blank");
  };

  const detectPdfPageCount = async (fileUrl: string, fileName: string, fallback: number) => {
    if (!fileName.toLowerCase().endsWith(".pdf")) return fallback;
    try {
      const res = await fetch(fileUrl);
      const buf = await res.arrayBuffer();
      const text = new TextDecoder("latin1").decode(buf);
      const matches = text.match(/\/Type\s*\/Page\b/g);
      return matches && matches.length > 0 ? matches.length : fallback;
    } catch {
      return fallback;
    }
  };

  const handlePrintJob = async (job: PrintJob, fileId?: string) => {
    if (!station) return;
    const matched = job.files?.find((f) => f.id === fileId) || job.files?.[0];
    const fileName =
      matched?.original_filename || job.file_names?.[0] || job.file_name || "Document";
    const fileUrl = getJobFileUrl(resolveFileId(job.files, job.id, fileId));
    const fallbackPages = job.total_pages && job.total_pages > 0 ? job.total_pages : 1;
    const pages = await detectPdfPageCount(fileUrl, fileName, fallbackPages);
    const copies = Math.max(1, job.copies || 1);
    const isColor = job.color_mode === "COLOR";
    const colorPages = isColor ? pages * copies : 0;
    const bwPages = isColor ? 0 : pages * copies;
    const estimatedPrice =
      colorPages * (station.color_price_per_page ?? 0) +
      bwPages * (station.bw_price_per_page ?? 0);

    const cfg: ActivePrintConfig = {
      jobId: job.id,
      fileId: matched?.id || fileId,
      fileName,
      fileUrl,
      customerName: job.user_name || "Guest Customer",
      customerEmail: job.user_email || undefined,
      serialNumber: job.serial_number ?? undefined,
      copies,
      colorPages: isColor ? pages : 0,
      bwPages: isColor ? 0 : pages,
    };
    setLivePrintConfig(cfg);
    setRecentCustomers((prev) => [
      {
        id: `${job.id}-${matched?.id || "file"}`,
        serialNumber: job.serial_number ?? undefined,
        customerName: job.user_name || "Guest Customer",
        customerEmail: job.user_email || undefined,
        fileName,
        bwPages,
        colorPages,
        estimatedPrice,
        completedAt: new Date().toISOString(),
      },
      ...prev.filter((r) => r.id !== `${job.id}-${matched?.id || "file"}`),
    ].slice(0, 10));

    try {
      setError("");
      await startPrintingJob(job.id);
      await loadStationData(station.id);
      await printDocumentDirectly(fileUrl);
    } catch (err: any) {
      setError(err?.message || "Failed to start printing.");
    }
  };

  const handlePrintWaiting = async (entry: WaitingListEntry, fileId?: string) => {
    if (!station) return;
    const matched = entry.files?.find((f) => f.id === fileId) || entry.files?.[0];
    const fileName =
      matched?.original_filename || entry.file_names?.[0] || entry.file_name || "Document";
    const fileUrl = getJobFileUrl(resolveFileId(entry.files, entry.print_job_id, fileId));
    const pages = await detectPdfPageCount(fileUrl, fileName, 1);
    const copies = Math.max(1, entry.copies || 1);
    const isColor = entry.color_mode === "COLOR";
    const colorPages = isColor ? pages * copies : 0;
    const bwPages = isColor ? 0 : pages * copies;
    const estimatedPrice =
      colorPages * (station.color_price_per_page ?? 0) +
      bwPages * (station.bw_price_per_page ?? 0);

    const cfg: ActivePrintConfig = {
      jobId: entry.print_job_id,
      fileId: matched?.id || fileId,
      fileName,
      fileUrl,
      customerName: entry.user_name || "Guest Customer",
      customerEmail: entry.user_email || undefined,
      serialNumber: entry.serial_number ?? entry.waiting_number,
      copies,
      colorPages: isColor ? pages : 0,
      bwPages: isColor ? 0 : pages,
      isWaiting: true,
    };
    setLivePrintConfig(cfg);
    setRecentCustomers((prev) => [
      {
        id: `${entry.print_job_id}-${matched?.id || "file"}`,
        serialNumber: entry.serial_number ?? entry.waiting_number,
        customerName: entry.user_name || "Guest Customer",
        customerEmail: entry.user_email || undefined,
        fileName,
        bwPages,
        colorPages,
        estimatedPrice,
        completedAt: new Date().toISOString(),
      },
      ...prev.filter((r) => r.id !== `${entry.print_job_id}-${matched?.id || "file"}`),
    ].slice(0, 10));

    try {
      setError("");
      await startPrintingJob(entry.print_job_id);
      await loadStationData(station.id);
      await printDocumentDirectly(fileUrl);
    } catch (err: any) {
      setError(err?.message || "Failed to start printing waiting job.");
    }
  };

  const handleCompleteJob = async (jobId: string) => {
    if (!station) return;
    try {
      setError("");
      const completedJob =
        queue.find((j) => j.id === jobId) ||
        (selectedCurrentJob?.id === jobId ? selectedCurrentJob : undefined);
      await completePrintingJob(jobId);
      if (completedJob) {
        const useLive = livePrintConfig && livePrintConfig.jobId === jobId;
        const billing = useLive
          ? (() => {
            const colorPages = livePrintConfig.colorPages * livePrintConfig.copies;
            const bwPages = livePrintConfig.bwPages * livePrintConfig.copies;
            return {
              fileName: livePrintConfig.fileName,
              bwPages,
              colorPages,
              estimatedPrice:
                colorPages * (station.color_price_per_page ?? 0) +
                bwPages * (station.bw_price_per_page ?? 0),
            };
          })()
          : computeJobBilling(
            detectedJobPages[completedJob.id] !== undefined
              ? { ...completedJob, total_pages: detectedJobPages[completedJob.id] }
              : completedJob,
            station
          );
        const record: RecentCustomerRecord = {
          id: completedJob.id,
          serialNumber: completedJob.serial_number ?? undefined,
          customerName: completedJob.user_name || "Guest Customer",
          customerEmail: completedJob.user_email || undefined,
          fileName: billing.fileName,
          bwPages: billing.bwPages,
          colorPages: billing.colorPages,
          estimatedPrice: billing.estimatedPrice,
          completedAt: new Date().toISOString(),
        };
        setRecentCustomers((prev) =>
          [
            record,
            ...prev.filter((r) => r.id !== record.id && !r.id.startsWith(`${completedJob.id}-`)),
          ].slice(0, 10)
        );
        setReportRecords((prev) => {
          const next = [record, ...prev.filter((r) => r.id !== record.id)];
          try {
            localStorage.setItem(`printq_report_records_${station.id}`, JSON.stringify(next));
          } catch {
            // Ignore storage errors
          }
          return next;
        });
        if (useLive) setLivePrintConfig(null);
      }
      if (searchQuery.trim() && selectedCurrentJob?.id === jobId) {
        setSearchQuery("");
      }
      setEmergencyJobIds((prev) => prev.filter((id) => id !== jobId));
      await loadStationData(station.id);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to complete job.");
    }
  };

  const handleWaitJob = async (jobId: string) => {
    if (!station) return;
    try {
      setError("");
      await markCustomerAbsent(jobId);
      await loadStationData(station.id);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to move job to waiting list.");
    }
  };

  const handleRemoveWaiting = async (waitingId: string) => {
    if (!station) return;
    try {
      setError("");
      await removeWaitingEntry(waitingId);
      await loadStationData(station.id);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to remove waiting entry.");
    }
  };

  const handleConfirmClearAll = async () => {
    if (!station || !clearTarget) return;
    const target = clearTarget;
    setClearTarget(null);
    setError("");
    try {
      if (target === "queue") {
        await Promise.all(queue.map((job) => deletePrintJob(job.id)));
      } else {
        await Promise.all(waitingList.map((entry) => removeWaitingEntry(entry.id)));
      }
      await loadStationData(station.id);
    } catch (err: any) {
      setError(err?.response?.data?.error || "Failed to clear all documents.");
    }
  };

  const selectedCurrentJob = useMemo(() => {
    if (activeTab === "waiting") {
      const q = waitingSearchQuery.trim().toLowerCase().replace(/^#/, "");
      if (q) {
        const qNum = q.replace(/^w-/, "");
        const matched =
          waitingList.find(
            (entry) =>
              String(entry.waiting_number ?? "") === qNum ||
              String(entry.serial_number ?? "") === qNum
          ) ||
          waitingList.find((entry) => {
            const waitNum = String(entry.waiting_number ?? "");
            const serial = String(entry.serial_number ?? "");
            const name = (entry.user_name || "guest").toLowerCase();
            return waitNum.includes(qNum) || serial.includes(qNum) || name.includes(q);
          });
        if (!matched) return null;
        return {
          id: matched.print_job_id,
          station_id: station?.id || "",
          user_id: "",
          user_name: matched.user_name,
          user_email: matched.user_email,
          file_name: matched.file_name,
          file_names: matched.file_names,
          files: matched.files,
          copies: matched.copies || 1,
          color_mode: (matched.color_mode as PrintJob["color_mode"]) || "BLACK_WHITE",
          paper_size: (matched.paper_size as PrintJob["paper_size"]) || "A4",
          double_sided: false,
          status: "QUEUED",
          serial_number: matched.serial_number ?? matched.waiting_number,
          total_pages: (matched as any).total_pages,
          created_at: (matched as any).created_at || "",
        } satisfies PrintJob;
      }
    }

    const activeList =
      activeTab === "emergency"
        ? queue.filter((j) => Boolean(j.is_urgent) || emergencyJobIds.includes(j.id))
        : queue.filter((j) => !j.is_urgent && !emergencyJobIds.includes(j.id));

    const q = searchQuery.trim().toLowerCase().replace(/^#/, "");
    if (q) {
      const exactSerial = activeList.find(
        (job, idx) => String(job.serial_number ?? idx + 1) === q
      );
      if (exactSerial) return exactSerial;
      return (
        activeList.find((job, idx) => {
          const serial = String(job.serial_number ?? idx + 1);
          const userName = (job.user_name || "guest").toLowerCase();
          const fileNames = [job.file_name, ...(job.file_names || [])]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          return serial.includes(q) || userName.includes(q) || fileNames.includes(q);
        }) || null
      );
    }
    return (
      activeList.find((j) => j.status === "PRINTING") ||
      activeList.find((j) => j.status === "CALLED") ||
      activeList[0] ||
      null
    );
  }, [activeTab, queue, emergencyJobIds, waitingList, searchQuery, waitingSearchQuery, station?.id]);

  const activeLiveConfig =
    livePrintConfig && selectedCurrentJob && livePrintConfig.jobId === selectedCurrentJob.id
      ? livePrintConfig
      : null;

  useEffect(() => {
    if (!selectedCurrentJob) return;
    const jobId = selectedCurrentJob.id;
    if (detectedJobPages[jobId] !== undefined) return;

    let cancelled = false;
    const fileEntries = selectedCurrentJob.files?.length
      ? selectedCurrentJob.files.map((f) => ({
        url: getJobFileUrl(f.id),
        name: f.original_filename || "Document",
      }))
      : [
        {
          url: getJobFileUrl(jobId),
          name:
            selectedCurrentJob.file_names?.[0] ||
            selectedCurrentJob.file_name ||
            "Document",
        },
      ];

    Promise.all(fileEntries.map((f) => detectPdfPageCount(f.url, f.name, 1))).then((counts) => {
      if (cancelled) return;
      const total = counts.reduce((sum, n) => sum + n, 0);
      setDetectedJobPages((prev) => (prev[jobId] === total ? prev : { ...prev, [jobId]: total }));
    });

    return () => {
      cancelled = true;
    };
  }, [selectedCurrentJob, detectedJobPages]);

  const resolvedCurrentJob = useMemo(() => {
    if (!selectedCurrentJob) return null;
    const detected = detectedJobPages[selectedCurrentJob.id];
    return detected !== undefined
      ? { ...selectedCurrentJob, total_pages: detected }
      : selectedCurrentJob;
  }, [selectedCurrentJob, detectedJobPages]);

  const handleUpdateActiveCounts = (colorPages: number, bwPages: number) => {
    const activeJob = selectedCurrentJob;

    const base = activeLiveConfig || (activeJob
      ? {
        jobId: activeJob.id,
        fileId: activeJob.files?.[0]?.id,
        fileName:
          activeJob.file_names?.[0] ||
          activeJob.file_name ||
          activeJob.files?.[0]?.original_filename ||
          "Document",
        fileUrl: "",
        customerName: activeJob.user_name || "Guest Customer",
        customerEmail: activeJob.user_email || undefined,
        serialNumber: activeJob.serial_number ?? undefined,
        copies: 1,
        colorPages,
        bwPages,
      }
      : null);

    if (!base) return;
    const nextCfg: ActivePrintConfig = {
      ...base,
      copies: 1,
      colorPages,
      bwPages,
    };
    setLivePrintConfig(nextCfg);

    const estimatedPrice =
      colorPages * (station?.color_price_per_page ?? 0) +
      bwPages * (station?.bw_price_per_page ?? 0);
    const recId = `${nextCfg.jobId}-${nextCfg.fileId || "file"}`;
    setRecentCustomers((prev) =>
      prev.map((r) =>
        r.id === recId
          ? { ...r, colorPages, bwPages, estimatedPrice }
          : r
      )
    );
  };

  const handleSwitchToCustomer = async () => {
    try {
      await switchRole("CUSTOMER");
      navigate("/");
    } catch {
      setError("Could not switch to customer mode.");
    }
  };

  const emergencyJobs = useMemo(
    () => queue.filter((job) => Boolean(job.is_urgent) || emergencyJobIds.includes(job.id)),
    [queue, emergencyJobIds]
  );

  const regularQueue = useMemo(
    () => queue.filter((job) => !job.is_urgent && !emergencyJobIds.includes(job.id)),
    [queue, emergencyJobIds]
  );

  const showCustomerSidebar = activeTab !== "pricing" && activeTab !== "summary";

  const navItems: { key: OperatorNavTab; label: string; icon: any; badge?: number }[] = [
    { key: "queue", label: "Current Queue", icon: ListOrdered, badge: regularQueue.length },
    { key: "waiting", label: "Waiting Queue", icon: Clock, badge: waitingList.length },
    { key: "pricing", label: "Price Plan", icon: Tag },
    { key: "summary", label: "Reports", icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen lg:h-screen flex flex-col lg:overflow-hidden bg-slate-100">
      <OperatorNavbar
        user={user}
        station={station}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        queueCount={regularQueue.length}
        waitingCount={waitingList.length}
        emergencyCount={emergencyJobs.length}
        searchQuery={activeTab === "waiting" ? waitingSearchQuery : searchQuery}
        onSearchChange={(q) =>
          activeTab === "waiting" ? setWaitingSearchQuery(q) : setSearchQuery(q)
        }
        onSwitchToCustomer={handleSwitchToCustomer}
        onLogout={() => {
          logout();
          navigate("/login");
        }}
      />

      <main className="flex-1 min-h-0 w-full px-3 pt-0.5 pb-3 sm:px-5 lg:pl-3 lg:pr-6 flex flex-col">
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Sidebar Navigation */}
          <aside className="hidden lg:block lg:col-span-2 lg:h-full lg:overflow-y-auto lg:pt-3">
            <div className="w-full space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setActiveTab(item.key)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-bold transition ${active
                      ? "bg-white text-primary-700 shadow-sm"
                      : "text-slate-700 hover:bg-white/60"
                      }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon size={16} />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Workspace */}
          <section
            className={`${
              showCustomerSidebar
                ? "lg:col-span-7"
                : "lg:col-span-10 lg:overflow-y-auto operator-scrollbar"
            } flex flex-col min-h-0 space-y-4`}
          >
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                <AlertTriangle size={15} />
                <span>{error}</span>
              </div>
            )}

            {loading ? (
              <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500">
                Loading station data...
              </div>
            ) : !station ? (
              <div className="rounded-2xl bg-white p-10 text-center text-sm text-slate-500">
                No printing station assigned to this account.
              </div>
            ) : (
              <>
                {activeTab === "queue" && (
                  <OperatorQueuePanel
                    queue={regularQueue}
                    searchQuery={searchQuery}
                    onPreviewFile={handlePreviewFile}
                    onPrintJob={handlePrintJob}
                    onWaitJob={handleWaitJob}
                    onClearAll={() => setClearTarget("queue")}
                  />
                )}

                {activeTab === "emergency" && (
                  <OperatorQueuePanel
                    queue={emergencyJobs}
                    title="Urgent List"
                    emptyMessage="No urgent documents right now."
                    searchQuery={searchQuery}
                    onPreviewFile={handlePreviewFile}
                    onPrintJob={handlePrintJob}
                    onWaitJob={handleWaitJob}
                  />
                )}

                {activeTab === "waiting" && (
                  <OperatorWaitingPanel
                    waitingList={waitingList}
                    searchQuery={waitingSearchQuery}
                    onPreviewFile={handlePreviewWaitingFile}
                    onPrintWaiting={handlePrintWaiting}
                    onRemoveEntry={handleRemoveWaiting}
                    onClearAll={() => setClearTarget("waiting")}
                  />
                )}

                {activeTab === "pricing" && (
                  <OperatorPricePlanPanel
                    station={station}
                    onUpdated={(updated) =>
                      setStation((prev) => (prev ? { ...prev, ...updated } : prev))
                    }
                  />
                )}

                {activeTab === "summary" && (
                  <OperatorSummaryPanel
                    station={station}
                    operatorName={user?.name || "Operator"}
                    records={reportRecords}
                    summary={summaryData}
                    queueCount={queue.length}
                    waitingCount={waitingList.length}
                  />
                )}

                {activeTab === "settings" && (
                  <OperatorSettingsPanel
                    station={station}
                    onUpdated={(updated) =>
                      setStation((prev) => (prev ? { ...prev, ...updated } : prev))
                    }
                  />
                )}

                {activeTab === "profile" && (
                  <div className="rounded-2xl bg-white p-5 space-y-3">
                    <h2 className="text-base font-bold text-slate-900">
                      Printing Station Profile
                    </h2>
                    <div className="text-sm text-slate-700 space-y-1">
                      <p>
                        <span className="font-semibold">Operator:</span> {user?.name || "—"}
                      </p>
                      <p>
                        <span className="font-semibold">Email:</span> {user?.email || "—"}
                      </p>
                      <p>
                        <span className="font-semibold">Station:</span> {station.name}
                      </p>
                      <p>
                        <span className="font-semibold">Address:</span> {station.address}
                      </p>
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Top-Right Sidebar: Current & Recent Customer */}
          {showCustomerSidebar && (
            <aside className="lg:col-span-3 lg:h-full lg:overflow-y-auto lg:pt-3 operator-scrollbar">
              <SidebarCustomerActivity
                currentJob={resolvedCurrentJob}
                activePrintConfig={activeLiveConfig}
                station={station}
                recentCustomers={recentCustomers}
                onUpdateActiveCounts={handleUpdateActiveCounts}
                onCompleteJob={handleCompleteJob}
              />
            </aside>
          )}
        </div>
      </main>

      {clearTarget && (
        <ConfirmModal
          title={clearTarget === "queue" ? "Clear Current Queue?" : "Clear Waiting Queue?"}
          message={
            clearTarget === "queue"
              ? `This will remove all ${queue.length} document(s) from the current queue.`
              : `This will remove all ${waitingList.length} document(s) from the waiting queue.`
          }
          confirmLabel="Clear All"
          onConfirm={handleConfirmClearAll}
          onCancel={() => setClearTarget(null)}
        />
      )}
    </div>
  );
}
