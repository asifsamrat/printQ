import { useMemo, useState } from "react";
import { Printer, Clock, Trash2, Mail, User } from "lucide-react";
import { FileFormatIcon } from "../common/FileFormatIcon";
import type { PrintJob } from "../../types/printJob";

interface OperatorQueuePanelProps {
  queue: PrintJob[];
  title?: string;
  emptyMessage?: string;
  searchQuery?: string;
  onPreviewFile: (job: PrintJob, fileId?: string) => void;
  onPrintJob: (job: PrintJob, fileId?: string) => void;
  onWaitJob: (jobId: string) => void;
  onClearAll?: () => void;
}

export function OperatorQueuePanel({
  queue,
  title = "Current Queue",
  emptyMessage = "No documents in current queue.",
  searchQuery = "",
  onPreviewFile,
  onPrintJob,
  onWaitJob,
  onClearAll,
}: OperatorQueuePanelProps) {
  const [isScrolled, setIsScrolled] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, "");
    return queue.filter((job, idx) => {
      if (!q) return true;
      const serial = String(job.serial_number ?? idx + 1);
      const userName = (job.user_name || "guest").toLowerCase();
      const fileNames = [job.file_name, ...(job.file_names || [])]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return serial.includes(q) || userName.includes(q) || fileNames.includes(q);
    });
  }, [queue, searchQuery]);

  return (
    <div className="flex flex-1 min-h-0 h-[calc(100vh-6.5rem)] lg:h-full flex-col overflow-hidden rounded-2xl bg-white">
      <div
        className={`flex shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-5 py-2.5 transition-colors ${isScrolled ? "border-slate-200" : "border-transparent"
          }`}
      >
        <div>
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        </div>

        {onClearAll && (
          <button
            type="button"
            disabled={queue.length === 0}
            onClick={onClearAll}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-800 bg-red-700 px-3 py-1 text-xs font-bold text-white transition hover:bg-red-800 disabled:opacity-50"
          >
            <Trash2 size={13} />
            <span>Clear All</span>
          </button>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="mx-4 sm:mx-5 my-4 rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-500">
          {queue.length === 0 ? emptyMessage : "No matching jobs found."}
        </div>
      ) : (
        <div
          onScroll={(e) => setIsScrolled(e.currentTarget.scrollTop > 0)}
          className="flex-1 overflow-y-auto divide-y divide-slate-200 operator-scrollbar"
        >
          {filtered.map((job, idx) => {
            const files = job.files?.length
              ? job.files
              : (job.file_names || [job.file_name || "Document"]).map((name, i) => ({
                id: `${job.id}-${i}`,
                original_filename: name,
              }));

            return (
              <div
                key={job.id}
                className="relative w-full bg-white px-4 sm:px-5 py-3.5 sm:py-4 transition hover:z-10 hover:bg-white hover:shadow-[rgba(9,30,66,0.25)_0px_4px_8px_-2px,rgba(9,30,66,0.08)_0px_0px_0px_1px]"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch sm:justify-between">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-600 text-sm font-bold text-white"
                      title={`#${job.serial_number ?? idx + 1}`}
                    >
                      {job.user_name ? (
                        job.user_name.charAt(0).toUpperCase()
                      ) : (
                        <User size={16} />
                      )}
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div>
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {job.user_name || "Guest Customer"}
                        </p>
                        {job.user_email && (
                          <p className="text-2xs text-slate-500 flex items-center gap-1 truncate">
                            <Mail size={11} className="shrink-0 text-slate-400" />
                            <span className="truncate">{job.user_email}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {files.map((f) => (
                          <div key={f.id} className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onPrintJob(job, f.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-primary-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-primary-700"
                              title="Print"
                            >
                              <Printer size={12} />
                              <span>Print</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onPreviewFile(job, f.id)}
                              className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-2xs transition hover:border-primary-300 hover:bg-primary-50/40"
                              title="Click to preview"
                            >
                              <FileFormatIcon fileName={f.original_filename} />
                              <span className="truncate font-medium text-slate-800 hover:text-primary-700">
                                {f.original_filename}
                              </span>
                            </button>
                          </div>
                        ))}
                      </div>

                      <p className="text-2xs text-slate-500">
                        {job.copies} {job.copies === 1 ? "copy" : "copies"} ·{" "}
                        {job.color_mode === "COLOR" ? "Color" : "B&W"} · {job.paper_size}
                        {job.double_sided ? " · Double-sided" : ""}
                      </p>

                      {((job as any).message || (job as any).note) && (
                        <p className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-2xs text-slate-600">
                          <span className="font-semibold text-slate-700">Note:</span>{" "}
                          {(job as any).message || (job as any).note}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-row sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onWaitJob(job.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
                      title="Move to waiting list"
                    >
                      <Clock size={13} />
                      <span>Wait</span>
                    </button>

                    <span className="text-[11px] font-semibold text-slate-500">
                      Serial ID{" "}
                      <span className="font-bold text-slate-800">
                        #{job.serial_number ?? idx + 1}
                      </span>
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

