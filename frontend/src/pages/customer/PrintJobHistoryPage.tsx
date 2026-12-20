import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Printer,
  MoreVertical,
  Trash2,
  CheckCircle2,
  Clock,
  ExternalLink,
  RotateCw,
  FilePlus,
  Mail,
} from "lucide-react";

import {
  getMyPrintJobs,
  deletePrintJob,
  resendPrintJob,
  addFilesToPrintJob,
} from "../../api/printJobApi";
import { useAuth } from "../../context/AuthContext";
import type { PrintJobTracking } from "../../types/printJobTracking";
import CustomerNavbar from "../../components/layout/CustomerNavbar";
import { ConfirmModal } from "../../components/common/ConfirmModal";
import { FileFormatIcon } from "../../components/common/FileFormatIcon";
import { usePrintQWebSocket } from "../../hooks/usePrintQWebSocket";
import { getJobFileUrl } from "../../utils/apiConfig";
import {
  formatColorMode,
  formatJobTimestamp,
} from "../../utils/formatters";

interface ConfirmModalState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

export default function PrintJobHistoryPage() {
  const { user } = useAuth();
  const [jobs, setJobs] = useState<PrintJobTracking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openMenuJobId, setOpenMenuJobId] = useState<string | null>(null);
  const [expandedDetails, setExpandedDetails] = useState<Record<string, boolean>>({});
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [resendingJobId, setResendingJobId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);
  const [addingFilesJobId, setAddingFilesJobId] = useState<string | null>(null);
  const [activeJobForUpload, setActiveJobForUpload] = useState<string | null>(null);
  const addFileInputRef = useRef<HTMLInputElement>(null);

  const triggerAddFiles = (jobId: string) => {
    setActiveJobForUpload(jobId);
    if (addFileInputRef.current) {
      addFileInputRef.current.value = "";
      addFileInputRef.current.click();
    }
  };

  const handleFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    if (!selectedFiles.length || !activeJobForUpload) return;

    const targetJobId = activeJobForUpload;
    try {
      setAddingFilesJobId(targetJobId);
      setError("");
      await addFilesToPrintJob(targetJobId, selectedFiles);
      await loadJobs();
    } catch (err: any) {
      console.error("Failed to add files to job:", err);
      setError(
        err?.response?.data?.error ||
        err?.message ||
        "Failed to add files to the print queue."
      );
    } finally {
      setAddingFilesJobId(null);
      setActiveJobForUpload(null);
    }
  };

  const loadJobs = async () => {
    try {
      setLoading(true);
      setError("");
      const res = await getMyPrintJobs(50, 0);
      setJobs(res.jobs || []);
    } catch (err: any) {
      console.error("Failed to load jobs history:", err);
      if (err?.response?.status === 401) {
        setError("Your session has expired. Redirecting to sign in...");
      } else {
        setError("Unable to load print jobs history. Please make sure the server is running and try again.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendJob = async (jobId: string) => {
    try {
      setResendingJobId(jobId);
      setOpenMenuJobId(null);
      await resendPrintJob(jobId);
      await loadJobs();
    } catch (err) {
      console.error("Failed to resend print job:", err);
      setError("Failed to resend job to queue.");
    } finally {
      setResendingJobId(null);
    }
  };

  const requestDeleteJob = (jobId: string) => {
    setOpenMenuJobId(null);
    setConfirmModal({
      title: "Delete Print Job",
      message: "Are you sure you want to delete this print job from your history?",
      confirmLabel: "Delete Job",
      onConfirm: async () => {
        try {
          setDeletingJobId(jobId);
          setError("");
          await deletePrintJob(jobId);
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
        } catch (err: any) {
          console.error("Failed to delete print job:", err);
          setError(err?.response?.data?.error || "Failed to delete print job. Please try again.");
        } finally {
          setDeletingJobId(null);
        }
      },
    });
  };

  const requestClearJobs = (list: PrintJobTracking[], title: string, message: string, confirmLabel: string, failMsg: string) => {
    if (list.length === 0) return;

    setConfirmModal({
      title,
      message,
      confirmLabel,
      onConfirm: async () => {
        try {
          setClearingAll(true);
          setError("");
          const results = await Promise.allSettled(list.map((j) => deletePrintJob(j.id)));
          const removedIds = new Set(
            list.filter((_, idx) => results[idx].status === "fulfilled").map((j) => j.id)
          );
          if (removedIds.size > 0) {
            setJobs((prev) => prev.filter((j) => !removedIds.has(j.id)));
          }
          if (removedIds.size < list.length) {
            setError(failMsg);
          }
        } catch (err) {
          console.error("Failed to clear jobs:", err);
          setError(failMsg);
        } finally {
          setClearingAll(false);
        }
      },
    });
  };

  const refreshJobsQuietly = async () => {
    if (!user) return;
    try {
      const res = await getMyPrintJobs(50, 0);
      if (res?.jobs) {
        setJobs(res.jobs);
        setError("");
      }
    } catch {
      // quiet refresh
    }
  };

  usePrintQWebSocket({
    enabled: !!user,
    onEvent: () => {
      void refreshJobsQuietly();
    },
  });

  useEffect(() => {
    if (!user) return;
    void loadJobs();
    const interval = setInterval(() => {
      void refreshJobsQuietly();
    }, 4000);
    return () => clearInterval(interval);
  }, [user]);

  const activeJobs = jobs
    .filter((j) => j.status !== "COMPLETED")
    .sort((a, b) => {
      const sa = a.serial_number ?? Number.MAX_SAFE_INTEGER;
      const sb = b.serial_number ?? Number.MAX_SAFE_INTEGER;
      if (sa !== sb) return sa - sb;
      return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    });
  const completedJobs = jobs.filter((j) => j.status === "COMPLETED");

  const renderJobCard = (job: PrintJobTracking, idx: number, isCompletedList: boolean = false) => {
    const isQueueActive =
      job.status === "QUEUED" ||
      job.status === "CALLED" ||
      job.status === "PRINTING" ||
      job.status === "OWNER_ABSENT";

    const fileNamesList =
      job.file_names && job.file_names.length > 0
        ? job.file_names
        : job.file_name
          ? [job.file_name]
          : [`Document #${idx + 1}`];

    const isStationOffline = job.station_is_open === false;
    const isNotDeliveredOffline = isStationOffline && job.status === "QUEUED";
    const isClosedOut = job.status === "CANCELLED" || job.status === "FAILED";
    const statusLabel: Record<string, { text: string; className: string }> = {
      CALLED: { text: "Your turn", className: "border-emerald-200 bg-emerald-50 text-emerald-700" },
      PRINTING: { text: "Printing", className: "border-primary-200 bg-primary-50 text-primary-700" },
      OWNER_ABSENT: { text: "Waiting list", className: "border-amber-200 bg-amber-50 text-amber-700" },
    };
    const statusPill = statusLabel[job.status];

    const liveSerial =
      job.waiting_number !== null && job.waiting_number !== undefined
        ? `W${job.waiting_number}`
        : isCompletedList || job.status === "COMPLETED"
          ? (job.serial_number !== null && job.serial_number !== undefined ? `${job.serial_number}` : "—")
          : job.queue_position !== null && job.queue_position !== undefined
            ? `${job.queue_position}`
            : job.serial_number !== null && job.serial_number !== undefined
              ? `${job.serial_number}`
              : "—";

    const jobId =
      job.serial_number !== null && job.serial_number !== undefined
        ? `${job.serial_number}`
        : "—";

    const formattedTimestamp = formatJobTimestamp(job.created_at);

    return (
      <div
        key={job.id}
        className={`relative rounded-2xl border p-3.5 sm:p-5 transition ${isQueueActive
          ? "border-primary-200 bg-primary-50/25 shadow-sm"
          : "border-slate-200 bg-white shadow-sm"
          }`}
      >
        {/* Top right timestamp + three-dot menu */}
        <div className="absolute right-3 top-3 sm:right-3.5 sm:top-3.5 z-20 flex items-center gap-1.5 sm:gap-2">
          {formattedTimestamp && (
            <span
              className="text-2xs font-semibold text-slate-400 select-none whitespace-nowrap tabular-nums"
              title={`Sent at ${new Date(job.created_at).toLocaleString()}`}
            >
              {formattedTimestamp}
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuJobId(openMenuJobId === job.id ? null : job.id);
            }}
            aria-label="Job actions"
            aria-expanded={openMenuJobId === job.id}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition"
            title="Actions"
          >
            <MoreVertical size={16} aria-hidden="true" />
          </button>

          {openMenuJobId === job.id && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuJobId(null);
                }}
              />
              <div className="absolute right-0 top-full z-40 mt-1 w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg divide-y divide-slate-100">
                {job.status !== "COMPLETED" && job.status !== "CANCELLED" && (
                  <button
                    type="button"
                    disabled={addingFilesJobId === job.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuJobId(null);
                      triggerAddFiles(job.id);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
                  >
                    <FilePlus size={13} className={`text-primary-600 ${addingFilesJobId === job.id ? "animate-spin" : ""}`} />
                    <span>{addingFilesJobId === job.id ? "Adding..." : "Add File"}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={resendingJobId === job.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleResendJob(job.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition disabled:opacity-50"
                >
                  <RotateCw size={13} className={`text-primary-600 ${resendingJobId === job.id ? "animate-spin" : ""}`} />
                  <span>{resendingJobId === job.id ? "Resending..." : "Resend"}</span>
                </button>

                <button
                  type="button"
                  disabled={deletingJobId === job.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    requestDeleteJob(job.id);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition disabled:opacity-50"
                >
                  <Trash2 size={13} />
                  <span>{deletingJobId === job.id ? "Deleting..." : "Delete"}</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0 flex-1 pr-24 sm:pr-28">
            {/* Station / Receiver Name + id pill + status pill */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-xs sm:text-sm font-bold text-white shadow-sm ring-2 ring-emerald-100 select-none">
                {job.station_name ? job.station_name.trim().charAt(0).toUpperCase() : <Printer size={14} className="text-white" />}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <p className="truncate text-sm sm:text-base font-bold text-black">
                    {job.station_name}
                  </p>
                  {jobId !== "—" && (
                    <span className="inline-flex shrink-0 items-center rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-2xs font-bold text-slate-600 shadow-sm select-none tabular-nums">
                      ID: {jobId}
                    </span>
                  )}
                  {!isCompletedList && statusPill && (
                    <span className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-2xs font-bold select-none ${statusPill.className}`}>
                      {statusPill.text}
                    </span>
                  )}
                </div>
                {job.station_email && (
                  <p className="mt-0.5 flex items-center gap-1 truncate text-2xs font-medium text-black">
                    <Mail size={11} className="shrink-0 text-black" />
                    <span className="truncate">{job.station_email}</span>
                  </p>
                )}
              </div>
            </div>

            <div className="mt-2.5 pl-9">
              <button
                type="button"
                onClick={() =>
                  setExpandedDetails((prev) => ({ ...prev, [job.id]: !prev[job.id] }))
                }
                className="text-2xs font-semibold text-primary-700 hover:underline"
              >
                {expandedDetails[job.id] ? "Hide Details" : "Show Details"}
              </button>
            </div>

            {expandedDetails[job.id] && (
              <>
                {/* File(s) vertical list */}
                <div className="mt-2 flex flex-col items-start gap-1.5 pl-9">
              {fileNamesList.map((fName, fIdx) => {
                const matchedFile = job.files?.find((f) => f.original_filename === fName) || job.files?.[fIdx];
                const fileUrl = matchedFile?.id ? getJobFileUrl(matchedFile.id) : undefined;

                return (
                  <a
                    key={fIdx}
                    href={fileUrl || "#"}
                    target={fileUrl ? "_blank" : undefined}
                    rel={fileUrl ? "noopener noreferrer" : undefined}
                    onClick={(e) => {
                      if (!fileUrl) e.preventDefault();
                    }}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1 -ml-2 max-w-full transition ${fileUrl ? "cursor-pointer hover:bg-primary-50/80 active:bg-primary-100" : ""
                      }`}
                    title={fileUrl ? "Click to open full preview in new tab" : fName}
                  >
                    <FileFormatIcon fileName={fName} />
                    <span
                      className={`truncate text-sm font-semibold transition-colors ${fileUrl ? "text-slate-900 hover:text-primary-700 hover:underline" : "text-slate-900"
                        }`}
                    >
                      {fName}
                    </span>
                    {fileUrl && (
                      <ExternalLink size={12} className="text-slate-400 opacity-60 hover:opacity-100 shrink-0" />
                    )}
                  </a>
                );
              })}
            </div>

            {/* Print details */}
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-9 text-xs font-medium text-slate-600 tabular-nums">
              <span>{job.copies} {job.copies === 1 ? "copy" : "copies"}</span>
              <span>•</span>
              <span>{formatColorMode(job.color_mode)}</span>
              <span>•</span>
              <span>{job.paper_size}</span>
              {job.double_sided && (
                <>
                  <span>•</span>
                  <span>Double-sided</span>
                </>
              )}
            </div>

                {(job as any).message && (
                  <p className="mt-2 ml-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Note:</span>{" "}
                    {(job as any).message}
                  </p>
                )}
              </>
            )}
          </div>

          {isCompletedList ? null : isClosedOut ? (
            <div className="flex w-full sm:w-auto sm:min-w-[170px] sm:mt-5 flex-col items-center justify-center text-center px-4 py-3 rounded-xl bg-red-50 border border-red-200 self-center">
              <span className="text-xs font-bold text-red-700">
                {job.status === "FAILED" ? "Print failed" : "Removed by station"}
              </span>
              <span className="text-2xs text-red-600 font-medium mt-1">
                Use Resend to queue it again
              </span>
            </div>
          ) : isNotDeliveredOffline ? (
            <div className="flex w-full sm:w-auto sm:min-w-[170px] sm:mt-5 flex-col items-center justify-center text-center px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 self-center">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                <Clock size={14} className="shrink-0 text-amber-600 animate-pulse" />
                <span>Not delivered yet</span>
              </div>
              <span className="text-2xs text-amber-600 font-medium mt-1">
                Station is currently offline
              </span>
            </div>
          ) : (
            <div className="w-full sm:w-auto flex items-center justify-center pt-3 sm:pt-5 sm:self-center border-t sm:border-t-0 border-slate-100">
              {/* Circular clock-inspired serial dial centered vertically & horizontally */}
              <div className="flex flex-col items-center justify-center mx-auto sm:mx-0">
                <div
                  className={`relative flex h-14 w-14 sm:h-16 sm:w-16 items-center justify-center rounded-full border-2 transition-all ${job.waiting_number
                    ? "border-amber-400 bg-gradient-to-br from-amber-50 via-white to-amber-100/70 shadow-md shadow-amber-200/50 ring-2 ring-amber-100"
                    : "border-primary-500 bg-gradient-to-br from-primary-50 via-white to-emerald-100/60 shadow-md shadow-primary-200/50 ring-2 ring-primary-100"
                    }`}
                >
                  <span className={`absolute top-1 left-1/2 -translate-x-1/2 h-1 w-0.5 rounded-full ${job.waiting_number ? "bg-amber-400" : "bg-primary-400"}`} />
                  <span className={`absolute bottom-1 left-1/2 -translate-x-1/2 h-1 w-0.5 rounded-full ${job.waiting_number ? "bg-amber-400" : "bg-primary-400"}`} />
                  <span className={`absolute left-1 top-1/2 -translate-y-1/2 h-0.5 w-1 rounded-full ${job.waiting_number ? "bg-amber-400" : "bg-primary-400"}`} />
                  <span className={`absolute right-1 top-1/2 -translate-y-1/2 h-0.5 w-1 rounded-full ${job.waiting_number ? "bg-amber-400" : "bg-primary-400"}`} />

                  <div className="flex flex-col items-center justify-center text-center">
                    <span
                      className={`text-xl sm:text-2xl font-black tracking-tight leading-none tabular-nums ${job.waiting_number ? "text-amber-700" : "text-primary-700"
                        }`}
                      title="Live Queue Position"
                    >
                      {liveSerial}
                    </span>
                  </div>
                </div>

                <div
                  className={`mt-1 text-2xs font-bold uppercase tracking-wider text-center ${job.waiting_number ? "text-amber-600" : "text-primary-600"
                    }`}
                >
                  Queue
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <CustomerNavbar />

      {/* Hidden file input for adding files to an existing queued print job */}
      <input
        type="file"
        ref={addFileInputRef}
        onChange={handleFileSelection}
        multiple
        accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
        className="hidden"
      />

      <main className="flex-1 px-3 sm:px-4 py-6 sm:py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
              My Print Jobs
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-500">
              Track your live serial position
            </p>
          </div>

          {loading ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500 shadow-sm">
              Loading jobs...
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-200 bg-white p-8 text-center shadow-sm space-y-4">
              <p className="text-sm font-medium text-red-600">{error}</p>
              <button
                type="button"
                onClick={loadJobs}
                className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-700 transition"
              >
                <RotateCw size={14} />
                <span>Try Again</span>
              </button>
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 sm:p-12 text-center shadow-sm">
              <Printer className="mx-auto text-slate-300" size={48} />
              <p className="mt-4 text-sm text-slate-600">You haven't submitted any print jobs yet.</p>
              <Link
                to="/customer"
                className="mt-4 inline-block rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-primary-700 transition"
              >
                Send Document
              </Link>
            </div>
          ) : (
            <div className="space-y-8">
              {/* Active / In-Progress Queue Jobs */}
              {activeJobs.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Clock className="text-primary-600" size={18} />
                      <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 tabular-nums">
                        In Queue ({activeJobs.length})
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        requestClearJobs(
                          activeJobs,
                          "Clear All In-Queue Jobs",
                          `Are you sure you want to remove all ${activeJobs.length} job(s) from the queue? This cannot be undone.`,
                          "Clear All Queue",
                          "Some queued print jobs could not be removed. Please try again."
                        )
                      }
                      disabled={clearingAll}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm hover:bg-red-100 hover:text-red-700 hover:border-red-300 transition disabled:opacity-50"
                    >
                      <Trash2 size={13} className={clearingAll ? "animate-pulse" : ""} />
                      <span>{clearingAll ? "Clearing..." : "All Clear"}</span>
                    </button>
                  </div>

                  <div className="space-y-3.5">
                    {activeJobs.map((job, idx) => renderJobCard(job, idx, false))}
                  </div>
                </div>
              )}

              {/* Recent Completed Jobs */}
              <div className="space-y-3.5 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-6">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="text-emerald-600" size={18} />
                    <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700 tabular-nums">
                      Recent Completed Jobs ({completedJobs.length})
                    </h2>
                  </div>

                  {completedJobs.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        requestClearJobs(
                          completedJobs,
                          "Clear Completed Jobs",
                          `Are you sure you want to clear all ${completedJobs.length} completed job(s) from your history?`,
                          "Clear All Completed",
                          "Some completed jobs could not be removed. Please try again."
                        )
                      }
                      disabled={clearingAll}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm hover:bg-red-100 hover:text-red-700 hover:border-red-300 transition disabled:opacity-50"
                    >
                      <Trash2 size={13} className={clearingAll ? "animate-pulse" : ""} />
                      <span>{clearingAll ? "Clearing..." : "All Clear"}</span>
                    </button>
                  )}
                </div>

                {completedJobs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500">
                    No print jobs completed yet.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {completedJobs.map((job, idx) => renderJobCard(job, idx, true))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {confirmModal && (
        <ConfirmModal
          title={confirmModal.title}
          message={confirmModal.message}
          confirmLabel={confirmModal.confirmLabel}
          onCancel={() => setConfirmModal(null)}
          onConfirm={async () => {
            const action = confirmModal.onConfirm;
            setConfirmModal(null);
            await action();
          }}
        />
      )}
    </div>
  );
}
