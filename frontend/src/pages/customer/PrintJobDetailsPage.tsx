import { useLocation, useParams, Link } from "react-router-dom";
import { CheckCircle2, Clock, Printer } from "lucide-react";

import type { PrintJob } from "../../types/printJob";

export default function PrintJobDetailsPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const location = useLocation();

  const job = location.state?.job as PrintJob | undefined;

  if (!job) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-5">
        <div className="w-full max-w-md rounded-2xl bg-white p-8 text-center shadow-sm">
          <Printer className="mx-auto text-slate-400" size={35} />

          <h1 className="mt-4 text-xl font-bold">Print job submitted</h1>

          <p className="mt-2 text-sm text-slate-500">
            Your job ID is {jobId}. Open your job list to view its latest
            status.
          </p>

          <Link
            to="/customer"
            className="mt-6 inline-block rounded-lg bg-primary-600 px-5 py-3 font-semibold text-white"
          >
            Back to dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
        <CheckCircle2 size={58} className="mx-auto text-green-600" />

        <h1 className="mt-5 text-2xl font-bold text-slate-900">
          Print job submitted!
        </h1>

        <p className="mt-2 text-sm text-slate-500">
          Your document has been added to the print station queue.
        </p>

        <div className="mt-8 rounded-xl bg-primary-50 p-6">
          <p className="text-sm font-medium text-primary-700">
            Your queue serial number
          </p>

          <p className="mt-2 text-5xl font-bold text-primary-800">
            {job.serial_number ?? "—"}
          </p>

          <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-slate-700">
            <Clock size={16} />
            {job.status}
          </div>
        </div>

        <div className="mt-6 space-y-2 text-left text-sm text-slate-600">
          <p>
            <strong>Job ID:</strong> {job.id}
          </p>
          <p>
            <strong>Copies:</strong> {job.copies}
          </p>
          <p>
            <strong>Paper:</strong> {job.paper_size}
          </p>
          <p>
            <strong>Color:</strong> {job.color_mode}
          </p>
          <p>
            <strong>Double-sided:</strong> {job.double_sided ? "Yes" : "No"}
          </p>
        </div>

        <Link
          to={`/customer/jobs/${job.id}`}
          className="mt-8 block w-full rounded-lg bg-primary-600 px-5 py-3 font-semibold text-white hover:bg-primary-700"
        >
          Track my print job
        </Link>

        <Link
          to="/customer"
          className="mt-4 inline-block text-sm font-medium text-slate-500 hover:text-primary-700"
        >
          Back to dashboard
        </Link>
      </div>
    </main>
  );
}
