import { useEffect } from "react";
import { Printer, X } from "lucide-react";
import type { OperatorStation } from "../../types/operator";

export interface ActivePrintConfig {
  jobId: string;
  fileId?: string;
  fileName: string;
  fileUrl: string;
  customerName: string;
  customerEmail?: string;
  serialNumber?: number;
  copies: number;
  colorPages: number;
  bwPages: number;
  isWaiting?: boolean;
}

interface PrintConfigModalProps {
  config: ActivePrintConfig | null;
  station: OperatorStation | null;
  onChange: (next: ActivePrintConfig) => void;
  onConfirmPrint: () => void;
  onClose: () => void;
}

export function PrintConfigModal({
  config,
  station,
  onChange,
  onConfirmPrint,
  onClose,
}: PrintConfigModalProps) {
  useEffect(() => {
    if (!config) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [config, onClose]);

  if (!config) return null;

  const bwRate = station?.bw_price_per_page ?? 0;
  const colorRate = station?.color_price_per_page ?? 0;
  const totalColor = config.colorPages * config.copies;
  const totalBw = config.bwPages * config.copies;
  const totalPages = totalColor + totalBw;
  const estimatedPrice = totalColor * colorRate + totalBw * bwRate;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="print-config-title"
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="print-config-title" className="text-base font-bold text-slate-900">
              Print Configuration
            </h3>
            <p className="truncate text-xs text-slate-600 mt-0.5">{config.fileName}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print configuration"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="config-color-pages"
              className="block text-2xs font-bold text-slate-600 mb-1"
            >
              Color Pages
            </label>
            <input
              id="config-color-pages"
              type="number"
              min={0}
              value={config.colorPages}
              onChange={(e) =>
                onChange({ ...config, colorPages: Math.max(0, parseInt(e.target.value, 10) || 0) })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
            />
          </div>

          <div>
            <label
              htmlFor="config-bw-pages"
              className="block text-2xs font-bold text-slate-600 mb-1"
            >
              B&amp;W Pages
            </label>
            <input
              id="config-bw-pages"
              type="number"
              min={0}
              value={config.bwPages}
              onChange={(e) =>
                onChange({ ...config, bwPages: Math.max(0, parseInt(e.target.value, 10) || 0) })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
            />
          </div>

          <div>
            <label
              htmlFor="config-copies"
              className="block text-2xs font-bold text-slate-600 mb-1"
            >
              Copies
            </label>
            <input
              id="config-copies"
              type="number"
              min={1}
              value={config.copies}
              onChange={(e) =>
                onChange({ ...config, copies: Math.max(1, parseInt(e.target.value, 10) || 1) })
              }
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl bg-primary-50 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-primary-800">
            Total: {totalPages} {totalPages === 1 ? "page" : "pages"}
          </span>
          <span className="font-bold text-primary-700 tabular-nums">
            {estimatedPrice.toFixed(2)} TK
          </span>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirmPrint}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2 text-xs font-bold text-white hover:bg-primary-700 focus-visible:ring-2 focus-visible:ring-primary-500"
          >
            <Printer size={14} aria-hidden="true" />
            <span>Open &amp; Print</span>
          </button>
        </div>
      </div>
    </div>
  );
}
