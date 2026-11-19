import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Printer,
  MoreVertical,
  Trash2,
  CheckCircle2,
  Clock,
  FileText,
  File,
  Image as ImageIcon,
  User,
  ExternalLink,
  RotateCw,
  AlertTriangle,
} from "lucide-react";

import { getMyPrintJobs, deletePrintJob, resendPrintJob } from "../../api/printJobApi";
import type { PrintJobTracking } from "../../types/printJobTracking";
import CustomerNavbar from "../../components/layout/CustomerNavbar";
import { usePrintQWebSocket } from "../../hooks/usePrintQWebSocket";

interface ConfirmModalState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => Promise<void> | void;
}

export default function PrintJobHistoryPage() {
  const [jobs, setJobs] = useState<PrintJobTracking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openMenuJobId, setOpenMenuJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);
  const [resendingJobId, setResendingJobId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);

  const loadJobs = async () => {
    try {
      setLoading(true);
      setError("");
      const res = await getMyPrintJobs(50, 0);
      setJobs(res.jobs || []);
    } catch (err) {
      console.error("Failed to load jobs history:", err);
      setError("Unable to load print jobs history.");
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
          await deletePrintJob(jobId);
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
        } catch (err) {
          console.error("Failed to delete print job:", err);
          setJobs((prev) => prev.filter((j) => j.id !== jobId));
        } finally {
          setDeletingJobId(null);
        }
      },
    });
  };

  const requestClearAllQueue = () => {
    const queueList = jobs.filter((j) => j.status !== "COMPLETED");
    if (queueList.length === 0) return;

    setConfirmModal({
      title: "Clear All In-Queue Jobs",
      message: `Are you sure you want to remove all ${queueList.length} job(s) from the queue? This cannot be undone.`,
      confirmLabel: "Clear All Queue",
      onConfirm: async () => {
        try {
          setClearingAll(true);
          await Promise.allSettled(queueList.map((j) => deletePrintJob(j.id)));
          setJobs((prev) => prev.filter((j) => j.status === "COMPLETED"));
        } catch (err) {
          console.error("Failed to clear queue jobs:", err);
        } finally {
          setClearingAll(false);
        }
      },
    });
  };

  const requestClearAllCompleted = () => {
    const completedList = jobs.filter((j) => j.status === "COMPLETED");
    if (completedList.length === 0) return;

    setConfirmModal({
      title: "Clear Completed Jobs",
      message: `Are you sure you want to clear all ${completedList.length} completed job(s) from your history?`,
      confirmLabel: "Clear All Completed",
      onConfirm: async () => {
        try {
          setClearingAll(true);
          await Promise.allSettled(completedList.map((j) => deletePrintJob(j.id)));
          setJobs((prev) => prev.filter((j) => j.status !== "COMPLETED"));
        } catch (err) {
          console.error("Failed to clear completed jobs:", err);
        } finally {
          setClearingAll(false);
        }
      },
    });
  };

  const refreshJobsQuietly = async () => {
    try {
      const res = await getMyPrintJobs(50, 0);
      if (res?.jobs) setJobs(res.jobs);
    } catch {
      // quiet refresh
    }
  };

  usePrintQWebSocket({
    onEvent: () => {
      refreshJobsQuietly();
    },
  });

  useEffect(() => {
    loadJobs();
    const interval = setInterval(() => {
      refreshJobsQuietly();
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  const activeJobs = jobs.filter((j) => j.status !== "COMPLETED");
  const completedJobs = jobs.filter((j) => j.status === "COMPLETED");

  const getFileIcon = (fileName?: string) => {
    if (!fileName) {
      return (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500">
          <File size={16} />
        </span>
      );
    }
    const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
    if (ext === ".pdf") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-red-200 bg-red-50 text-red-600 shadow-xs">
          <FileText size={16} />
          <span className="absolute -bottom-1 -right-1 rounded bg-red-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            pdf
          </span>
        </span>
      );
    }
    if (ext === ".doc" || ext === ".docx") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-600 shadow-xs">
          <FileText size={16} />
          <span className="absolute -bottom-1 -right-1 rounded bg-blue-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            doc
          </span>
        </span>
      );
    }
    if (ext === ".jpg" || ext === ".jpeg" || ext === ".png") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-xs">
          <ImageIcon size={15} />
          <span className="absolute -bottom-1 -right-1 rounded bg-emerald-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            img
          </span>
        </span>
      );
    }
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500">
        <File size={16} />
      </span>
    );
  };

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

    // Live serial (queue position in line for active jobs, waiting number for on-hold jobs, or permanent serial for completed)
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

    return (
      <div
        key={job.id}
        className={`relative rounded-xl border p-4 sm:p-5 transition ${isQueueActive
          ? "border-blue-200 bg-blue-50/40 shadow-sm"
          : isCompletedList
            ? "border-slate-200 bg-white"
            : "border-slate-200 bg-white"
          }`}
      >
        {/* Three dot actions menu positioned at top right */}
        <div className="absolute right-3.5 top-3.5 z-20">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpenMenuJobId(openMenuJobId === job.id ? null : job.id);
            }}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
            title="Actions"
          >
            <MoreVertical size={16} />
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
                <button
                  type="button"
                  disabled={resendingJobId === job.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleResendJob(job.id);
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

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pr-7 sm:pr-8">
          <div className="min-w-0 flex-1">
            {/* First: Station Name with Profile/User Icon (srl number removed) */}
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
                <User size={15} />
              </span>
              <p className="truncate text-base font-bold text-primary-700">
                {job.station_name}
              </p>
            </div>

            {/* Second: File(s) with format icon - one file per row in a vertical list */}
            <div className="mt-2.5 flex flex-col items-start gap-1.5 pl-9">
              {fileNamesList.map((fName, fIdx) => {
                const matchedFile = job.files?.find((f) => f.original_filename === fName) || job.files?.[fIdx];
                const fileUrl = matchedFile?.id
                  ? `${import.meta.env.VITE_API_BASE_URL || "http://localhost:8080/api/v1"}/print-jobs/files/${matchedFile.id}`
                  : undefined;

                return (
                  <a
                    key={fIdx}
                    href={fileUrl || "#"}
                    target={fileUrl ? "_blank" : undefined}
                    rel={fileUrl ? "noopener noreferrer" : undefined}
                    onClick={(e) => {
                      if (!fileUrl) {
                        e.preventDefault();
                      }
                    }}
                    className={`flex items-center gap-2 rounded-lg px-2 py-1 -ml-2 max-w-full transition ${fileUrl
                        ? "cursor-pointer hover:bg-primary-50/80 active:bg-primary-100"
                        : ""
                      }`}
                    title={fileUrl ? "Click to open full preview in new tab" : fName}
                  >
                    {getFileIcon(fName)}
                    <span
                      className={`truncate text-sm font-semibold transition-colors ${fileUrl
                          ? "text-slate-900 hover:text-primary-700 hover:underline"
                          : "text-slate-900"
                        }`}
                    >
                      {fName}
                    </span>
                    {fileUrl && (
                      <ExternalLink
                        size={12}
                        className="text-slate-400 opacity-60 hover:opacity-100 shrink-0"
                      />
                    )}
                  </a>
                );
              })}
            </div>

            {/* Print details */}
            <div className="mt-2 flex flex-wrap items-center gap-2 pl-9 text-xs font-medium text-slate-600">
              <span>{job.copies} {job.copies === 1 ? "copy" : "copies"}</span>
              <span>•</span>
              <span>{job.color_mode}</span>
              <span>•</span>
              <span>{job.paper_size}</span>
              <span>•</span>
              <span>{new Date(job.created_at).toLocaleDateString()}</span>
            </div>
          </div>

          {isStationOffline && isQueueActive ? (
            /* Replacing queue SL and ID section when station is not online */
            <div className="flex flex-col items-center justify-center text-center px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 min-w-[170px] self-center">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700">
                <Clock size={14} className="shrink-0 text-amber-600 animate-pulse" />
                <span>Not delivered yet</span>
              </div>
              <span className="text-[10px] text-amber-600 font-medium mt-1">
                Station is currently offline
              </span>
            </div>
          ) : (
            <div className="flex items-center justify-between sm:justify-end gap-4 sm:gap-7 shrink-0 self-center pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
              {/* Field 1: Live Serial / SL (Top: Number, Bottom: Definition) - perfectly centered */}
              <div className="flex flex-col items-center justify-center text-center min-w-[90px]">
                <span
                  className={`text-3xl sm:text-4xl font-black tracking-tight text-center ${job.waiting_number
                      ? "text-amber-600"
                      : isCompletedList
                        ? "text-emerald-600"
                        : "text-primary-600"
                    }`}
                  title="Live Serial Position"
                >
                  {liveSerial}
                </span>
                <div className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 text-center">
                  Serial
                </div>
              </div>

              {/* Field 2: Permanent ID (Top: Number, Bottom: Definition) - perfectly centered */}
              <div className="border-l border-slate-200 pl-4 sm:pl-7 flex flex-col items-center justify-center text-center min-w-[70px]">
                <div className="text-3xl sm:text-4xl font-black tracking-tight text-slate-800 text-center">
                  #{jobId}
                </div>
                <div className="mt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 text-center">
                  ID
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

      <main className="flex-1 px-4 py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">My Print Jobs</h1>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white p-12 text-center text-slate-500 shadow-sm">
              Loading jobs...
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-white p-8 text-center text-red-600 shadow-sm">
              {error}
            </div>
          ) : jobs.length === 0 ? (
            <div className="rounded-2xl bg-white p-12 text-center shadow-sm">
              <Printer className="mx-auto text-slate-300" size={48} />
              <p className="mt-4 text-slate-600">You haven't submitted any print jobs yet.</p>
              <Link
                to="/customer"
                className="mt-4 inline-block rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                Find a Station
              </Link>
            </div>
          ) : (
            <div className="space-y-8">
              {/* Active / In-Progress Queue Jobs */}
              {activeJobs.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Clock className="text-primary-600" size={18} />
                      <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                        In Queue ({activeJobs.length})
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={requestClearAllQueue}
                      disabled={clearingAll}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/80 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-xs hover:bg-red-100 hover:text-red-700 hover:border-red-300 transition disabled:opacity-50"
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

              {/* Recent Completed Jobs Section */}
              <div className="space-y-3.5 pt-2">
                <div className="flex items-center justify-between border-t border-slate-200/80 pt-6">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="text-emerald-600" size={18} />
                    <h2 className="text-sm font-bold uppercase tracking-wider text-slate-700">
                      Recent Completed Jobs ({completedJobs.length})
                    </h2>
                  </div>

                  {completedJobs.length > 0 && (
                    <button
                      type="button"
                      onClick={requestClearAllCompleted}
                      disabled={clearingAll}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50/80 px-3 py-1.5 text-xs font-semibold text-red-600 shadow-xs hover:bg-red-100 hover:text-red-700 hover:border-red-300 transition disabled:opacity-50"
                    >
                      <Trash2 size={13} className={clearingAll ? "animate-pulse" : ""} />
                      <span>{clearingAll ? "Clearing..." : "All Clear"}</span>
                    </button>
                  )}
                </div>

                {completedJobs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-white/70 p-6 text-center text-xs text-slate-500">
                    No completed jobs yet. Finished prints will appear here.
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

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <AlertTriangle size={20} />
              </span>
              <div className="flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  {confirmModal.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {confirmModal.message}
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const action = confirmModal.onConfirm;
                  setConfirmModal(null);
                  await action();
                }}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-red-700 transition"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
