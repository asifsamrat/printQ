import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Upload, Printer, X, Info } from "lucide-react";

import { createPrintJob } from "../../api/printJobApi";
import { useAuth } from "../../context/AuthContext";
import type { ColorMode, PaperSize } from "../../types/printJob";

const MAX_FILE_SIZE = 20 * 1024 * 1024;

const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png"];

export default function UploadPrintJobPage() {
  const { stationId } = useParams<{ stationId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("BLACK_WHITE");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [doubleSided, setDoubleSided] = useState(false);
  const [totalPages, setTotalPages] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0];

    if (!selectedFile) return;

    setError("");

    const extension = selectedFile.name
      .slice(selectedFile.name.lastIndexOf("."))
      .toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      setError("Unsupported file type. Select PDF, DOC, DOCX, JPG, or PNG.");
      event.target.value = "";
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("File size must not exceed 20 MB.");
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    setFile(null);

    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    if (!stationId) {
      setError("Station ID is missing.");
      return;
    }

    if (!file) {
      setError("Please select a document first.");
      return;
    }

    const parsedPages =
      totalPages.trim() === "" ? undefined : Number(totalPages);

    if (
      parsedPages !== undefined &&
      (!Number.isInteger(parsedPages) || parsedPages < 1)
    ) {
      setError("Total pages must be a positive whole number.");
      return;
    }

    try {
      setSubmitting(true);

      const job = await createPrintJob({
        station_id: stationId,
        copies,
        color_mode: colorMode,
        paper_size: paperSize,
        double_sided: doubleSided,
        total_pages: parsedPages,
        file,
      });

      // If submitted as guest, record ID into localStorage for claiming later
      if (!user && job?.id) {
        try {
          const stored = localStorage.getItem("guest_job_ids");
          const ids = stored ? JSON.parse(stored) : [];
          if (!ids.includes(job.id)) {
            ids.push(job.id);
            localStorage.setItem("guest_job_ids", JSON.stringify(ids));
          }
        } catch (e) {
          console.error("Failed to store guest job id:", e);
        }
      }

      navigate(`/customer/jobs/${job.id}`, {
        replace: true,
        state: { job },
      });
    } catch (err: any) {
      console.error("Print job submission failed:", err);

      const message =
        err.response?.data?.error ||
        err.response?.data?.message ||
        "Unable to submit your print job. Please try again.";

      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link
          to={`/customer/stations/${stationId}`}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-primary-700"
        >
          <ArrowLeft size={18} />
          Back to station
        </Link>

        <div className="mt-6">
          <h1 className="text-3xl font-bold text-slate-900">
            Upload your document
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            Choose your file and configure your printing preferences.
          </p>

          {!user && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              <Info className="h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <strong>Sending as a guest:</strong> You do not need to log in to print! If you want your documents saved to your history later, simply{" "}
                <Link to="/login" className="font-semibold underline hover:text-amber-950">
                  sign in or create an account
                </Link>
                .
              </div>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-6">
          {/* File selection */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">1. Select document</h2>

            {!file ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-5 py-10 text-center transition hover:border-primary-500 hover:bg-primary-50"
              >
                <Upload size={32} className="text-primary-600" />
                <span className="mt-3 font-semibold text-slate-800">
                  Click to upload a document
                </span>
                <span className="mt-2 text-xs text-slate-500">
                  PDF, DOC, DOCX, JPG, PNG · Maximum 20 MB
                </span>
              </button>
            ) : (
              <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <FileText className="shrink-0 text-primary-700" size={26} />

                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800">
                      {file.name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {(file.size / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={removeFile}
                  className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-red-600"
                  aria-label="Remove selected file"
                >
                  <X size={20} />
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
              onChange={handleFileChange}
              className="hidden"
            />
          </section>

          {/* Printing options */}
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="font-semibold text-slate-900">
              2. Printing preferences
            </h2>

            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Number of copies
                </label>

                <input
                  type="number"
                  min={1}
                  max={100}
                  value={copies}
                  onChange={(e) => setCopies(Number(e.target.value))}
                  required
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
                />
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Paper size
                </label>

                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 outline-none focus:border-primary-500"
                >
                  <option value="A4">A4</option>
                  <option value="A3">A3</option>
                  <option value="A5">A5</option>
                  <option value="LETTER">Letter</option>
                  <option value="LEGAL">Legal</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Color mode
                </label>

                <select
                  value={colorMode}
                  onChange={(e) => setColorMode(e.target.value as ColorMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-4 py-3 outline-none focus:border-primary-500"
                >
                  <option value="BLACK_WHITE">Black & white</option>
                  <option value="COLOR">Color</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700">
                  Total pages (optional)
                </label>

                <input
                  type="number"
                  min={1}
                  value={totalPages}
                  onChange={(e) => setTotalPages(e.target.value)}
                  placeholder="Enter total pages"
                  className="w-full rounded-lg border border-slate-300 px-4 py-3 outline-none focus:border-primary-500"
                />
              </div>
            </div>

            <label className="mt-6 flex cursor-pointer items-center gap-3 rounded-lg bg-slate-50 p-4">
              <input
                type="checkbox"
                checked={doubleSided}
                onChange={(e) => setDoubleSided(e.target.checked)}
                className="h-5 w-5 accent-emerald-600"
              />

              <span>
                <span className="block text-sm font-semibold text-slate-800">
                  Double-sided printing
                </span>
                <span className="text-xs text-slate-500">
                  Print on both sides of each sheet.
                </span>
              </span>
            </label>
          </section>

          {/* Submission */}
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !file || copies < 1 || copies > 100}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-600 px-5 py-4 font-semibold text-white transition hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Printer size={20} />
            {submitting ? "Submitting print job..." : "Submit print job"}
          </button>
        </form>
      </div>
    </main>
  );
}
