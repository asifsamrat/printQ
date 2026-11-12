import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Printer, RefreshCw } from "lucide-react";

import { getMyPrintJobs } from "../../api/printJobApi";
import type { PrintJobTracking } from "../../types/printJobTracking";

export default function PrintJobHistoryPage() {
  const [jobs, setJobs] = useState<PrintJobTracking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  useEffect(() => {
    loadJobs();
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/customer"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-blue-700"
          >
            <ArrowLeft size={18} />
            Back to dashboard
          </Link>

          <button
            onClick={loadJobs}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Print Jobs</h1>
          <p className="text-sm text-slate-500">Track all your submitted documents</p>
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
          <div className="space-y-3">
            {jobs.map((job) => (
              <Link
                key={job.id}
                to={`/customer/jobs/${job.id}`}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-blue-400 hover:shadow"
              >
                <div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900">
                      Serial #{job.serial_number ?? "—"}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                      {job.status}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{job.station_name}</p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {job.copies} {job.copies === 1 ? "copy" : "copies"} · {job.paper_size} · {job.color_mode}
                  </p>
                </div>

                <div className="text-right">
                  <span className="text-xs text-slate-400">
                    {new Date(job.created_at).toLocaleDateString()}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
