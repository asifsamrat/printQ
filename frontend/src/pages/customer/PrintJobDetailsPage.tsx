import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Printer,
  RefreshCw,
  AlertCircle,
  Wifi,
  WifiOff,
  UserCheck,
  FileText,
  File,
  Image as ImageIcon,
} from "lucide-react";

import { getPrintJob } from "../../api/printJobApi";
import { useAuth } from "../../context/AuthContext";
import type { PrintJobTracking } from "../../types/printJobTracking";
import { usePrintQWebSocket, type WebSocketEvent } from "../../hooks/usePrintQWebSocket";

const statusLabels: Record<string, string> = {
  QUEUED: "Waiting in normal queue",
  CALLED: "Your turn has been called",
  PRINTING: "Printing in progress",
  COMPLETED: "Printing completed",
  OWNER_ABSENT: "Moved to waiting list",
  CANCELLED: "Job cancelled",
  FAILED: "Printing failed",
};

export default function PrintJobDetailsPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const { user } = useAuth();

  const [job, setJob] = useState<PrintJobTracking | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadJob = useCallback(async () => {
    if (!jobId) {
      setError("Invalid job ID.");
      setLoading(false);
      return;
    }

    try {
      setError("");
      const data = await getPrintJob(jobId);
      setJob(data);
    } catch (err) {
      console.error("Failed to load print job:", err);
      setError("Unable to retrieve this print job.");
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    loadJob();
  }, [loadJob]);

  // Connect live WebSocket updates for customer
  const handleWebSocketEvent = useCallback(
    (event: WebSocketEvent) => {
      if (
        event.type === "JOB_CALLED" ||
        event.type === "JOB_PRINTING" ||
        event.type === "JOB_COMPLETED" ||
        event.type === "CUSTOMER_ABSENT" ||
        event.type === "WAITING_CALLED"
      ) {
        loadJob();
      }
    },
    [loadJob]
  );

  const { isConnected } = usePrintQWebSocket({
    onEvent: handleWebSocketEvent,
    enabled: true,
  });

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-10 text-center text-slate-500">
        Loading print job...
      </div>
    );
  }

  if (error || !job) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-5">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="text-red-600">{error || "Job not found."}</p>
          <button
            onClick={loadJob}
            className="mt-5 rounded-lg bg-blue-600 px-5 py-3 text-white hover:bg-blue-700"
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  const isWaiting = job.status === "OWNER_ABSENT";

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/customer/jobs"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-blue-700"
          >
            <ArrowLeft size={18} />
            My print jobs
          </Link>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            {isConnected ? (
              <span className="inline-flex items-center gap-1 text-emerald-600">
                <Wifi size={14} /> Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-slate-400">
                <WifiOff size={14} /> Connecting...
              </span>
            )}
            <button
              onClick={loadJob}
              className="rounded p-1 hover:bg-slate-200"
              title="Refresh"
            >
              <RefreshCw size={14} />
            </button>
          </div>
        </div>

        <section className="overflow-hidden rounded-2xl bg-white p-6 shadow-sm">
          {!user && (
            <div className="mb-4 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800">
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-blue-600 shrink-0" />
                <span>
                  Tracked as guest. <strong>Want to save this to your account?</strong> Sign in now to associate this document.
                </span>
              </div>
              <Link
                to="/login"
                className="ml-4 whitespace-nowrap rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Log In / Register
              </Link>
            </div>
          )}

          <div className="border-b border-slate-100 pb-5">
            <h1 className="text-xl font-bold text-slate-900">{job.station_name}</h1>
            <p className="text-sm text-slate-500">Job ID: {job.id}</p>

            {/* Document(s) */}
            <div className="mt-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Documents ({job.file_names && job.file_names.length > 0 ? job.file_names.length : 1})
              </span>
              <div className="mt-2 space-y-2">
                {(job.file_names && job.file_names.length > 0
                  ? job.file_names
                  : job.file_name
                  ? [job.file_name]
                  : ["Document"]
                ).map((fName, fIdx) => {
                  const ext = fName.slice(fName.lastIndexOf(".")).toLowerCase();
                  return (
                    <div
                      key={fIdx}
                      className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50/50 p-2 text-sm font-medium text-slate-800"
                    >
                      {ext === ".pdf" ? (
                        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-red-200 bg-red-50 text-red-600">
                          <FileText size={16} />
                          <span className="absolute -bottom-1 -right-1 rounded bg-red-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
                            pdf
                          </span>
                        </span>
                      ) : [".jpg", ".jpeg", ".png", ".webp"].includes(ext) ? (
                        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-purple-200 bg-purple-50 text-purple-600">
                          <ImageIcon size={16} />
                          <span className="absolute -bottom-1 -right-1 rounded bg-purple-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
                            img
                          </span>
                        </span>
                      ) : (
                        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-600">
                          <File size={16} />
                          <span className="absolute -bottom-1 -right-1 rounded bg-blue-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
                            doc
                          </span>
                        </span>
                      )}
                      <span className="truncate">{fName}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="my-6 flex flex-col items-center justify-center rounded-xl bg-slate-50 p-6 text-center">
            {job.station_is_open === false && job.status !== "COMPLETED" ? (
              <div className="flex flex-col items-center justify-center py-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800">
                  <Clock size={14} className="animate-pulse" />
                  Not delivered yet
                </span>
                <span className="mt-3 text-2xl font-black text-slate-800">
                  Station is Offline
                </span>
                <p className="mt-2 text-xs text-slate-500 max-w-xs">
                  Your document has been sent and will be placed in the live queue as soon as the station comes online.
                </p>
              </div>
            ) : isWaiting ? (
              <>
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-600">
                  Waiting Number
                </span>
                <span className="mt-1 text-4xl font-extrabold text-amber-700">
                  #{job.waiting_number ?? "—"}
                </span>
                <p className="mt-2 text-xs text-slate-500">
                  You missed your serial call. Please show this waiting number to the operator.
                </p>
              </>
            ) : (
              <>
                <span className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                  Serial Number
                </span>
                <span className="mt-1 text-5xl font-extrabold text-slate-900">
                  #{job.serial_number ?? "—"}
                </span>
                {job.queue_position !== null && job.queue_position !== undefined && (
                  <p className="mt-2 text-sm font-medium text-slate-600">
                    Queue position:{" "}
                    <span className="font-bold text-slate-900">
                      {job.queue_position === 1 ? "Next in line!" : job.queue_position}
                    </span>
                  </p>
                )}

                {job.last_finished_serial !== undefined && job.last_finished_serial !== null && (
                  <p className="mt-1 text-xs font-medium text-slate-500">
                    Finished until:{" "}
                    <span className="font-bold text-emerald-700">
                      {job.last_finished_serial > 0 ? `Serial #${job.last_finished_serial}` : "None yet"}
                    </span>
                  </p>
                )}
              </>
            )}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-slate-100 p-4">
              <span className="text-sm font-medium text-slate-600">Current Status</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                {job.status === "COMPLETED" ? (
                  <CheckCircle2 size={14} />
                ) : job.status === "PRINTING" ? (
                  <Printer size={14} />
                ) : job.status === "OWNER_ABSENT" ? (
                  <AlertCircle size={14} />
                ) : (
                  <Clock size={14} />
                )}
                {statusLabels[job.status] || job.status}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500">Copies</span>
                <p className="font-semibold text-slate-800">{job.copies}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500">Color Mode</span>
                <p className="font-semibold text-slate-800">{job.color_mode}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500">Paper Size</span>
                <p className="font-semibold text-slate-800">{job.paper_size}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <span className="text-xs text-slate-500">Double Sided</span>
                <p className="font-semibold text-slate-800">
                  {job.double_sided ? "Yes" : "No"}
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
