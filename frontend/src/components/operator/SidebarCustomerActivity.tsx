import { useState } from "react";
import { User, Mail, ChevronDown, ChevronUp, CheckCircle2 } from "lucide-react";
import type { OperatorStation } from "../../types/operator";
import type { PrintJob } from "../../types/printJob";
import type { ActivePrintConfig } from "./PrintConfigModal";

export interface RecentCustomerRecord {
  id: string;
  serialNumber?: number;
  customerName: string;
  customerEmail?: string;
  fileName: string;
  bwPages: number;
  colorPages: number;
  estimatedPrice: number;
  completedAt: string;
}

interface SidebarCustomerActivityProps {
  currentJob: PrintJob | null;
  activePrintConfig?: ActivePrintConfig | null;
  station: OperatorStation | null;
  recentCustomers: RecentCustomerRecord[];
  onUpdateActiveCounts?: (colorPages: number, bwPages: number) => void;
  onCompleteJob?: (jobId: string) => void;
}

export function computeJobBilling(job: PrintJob, station: OperatorStation | null) {
  const pagesPerCopy = job.total_pages && job.total_pages > 0 ? job.total_pages : 1;
  const totalPages = pagesPerCopy * Math.max(1, job.copies || 1);
  const isColor = job.color_mode === "COLOR";
  const colorPages = isColor ? totalPages : 0;
  const bwPages = isColor ? 0 : totalPages;
  const bwRate = station?.bw_price_per_page ?? 0;
  const colorRate = station?.color_price_per_page ?? 0;
  const estimatedPrice = colorPages * colorRate + bwPages * bwRate;
  const fileName =
    job.file_names?.[0] || job.file_name || job.files?.[0]?.original_filename || "Document";

  return {
    fileName,
    bwPages,
    colorPages,
    totalPages: bwPages + colorPages,
    estimatedPrice,
  };
}

interface BillingSummaryTableProps {
  colorPages: number;
  bwPages: number;
  totalPages: number;
  estimatedPrice: number;
  colorRate: number;
  bwRate: number;
  onUpdateCounts?: (colorPages: number, bwPages: number) => void;
}

function BillingSummaryTable({
  colorPages,
  bwPages,
  totalPages,
  estimatedPrice,
  colorRate,
  bwRate,
  onUpdateCounts,
}: BillingSummaryTableProps) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm text-xs">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-slate-300 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600">
            <th className="px-3 py-2">Type</th>
            <th className="px-2 py-2 text-center">Page</th>
            <th className="px-3 py-2 text-right">Amount (tk)</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          <tr className="bg-white transition-colors focus-within:bg-slate-50/80">
            <td className="px-3 py-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="h-2 w-2 shrink-0 rounded-full bg-gradient-to-tr from-pink-500 via-amber-400 to-cyan-500" />
                <span>Color</span>
              </span>
            </td>
            <td className="px-2 py-1.5 text-center">
              {onUpdateCounts ? (
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Color pages"
                  value={colorPages}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "");
                    onUpdateCounts(digits ? parseInt(digits, 10) : 0, bwPages);
                  }}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 tabular-nums outline-none transition hover:border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              ) : (
                <span className="font-bold text-slate-900 tabular-nums">{colorPages}</span>
              )}
            </td>
            <td className="px-3 py-2 text-right font-semibold text-slate-800 tabular-nums">
              {(colorPages * colorRate).toFixed(2)}
            </td>
          </tr>
          <tr className="bg-white transition-colors focus-within:bg-slate-50/80">
            <td className="px-3 py-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                <span className="h-2 w-2 shrink-0 rounded-full bg-slate-700" />
                <span>B&amp;W</span>
              </span>
            </td>
            <td className="px-2 py-1.5 text-center">
              {onUpdateCounts ? (
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Black and white pages"
                  value={bwPages}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/\D/g, "");
                    onUpdateCounts(colorPages, digits ? parseInt(digits, 10) : 0);
                  }}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1 text-center text-xs font-bold text-slate-900 tabular-nums outline-none transition hover:border-slate-300 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                />
              ) : (
                <span className="font-bold text-slate-900 tabular-nums">{bwPages}</span>
              )}
            </td>
            <td className="px-3 py-2 text-right font-semibold text-slate-800 tabular-nums">
              {(bwPages * bwRate).toFixed(2)}
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 bg-slate-100 font-bold text-slate-900">
            <td className="px-3 py-2">Total</td>
            <td className="px-2 py-2 text-center tabular-nums">{totalPages}</td>
            <td className="px-3 py-2 text-right tabular-nums">
              {estimatedPrice.toFixed(2)} tk
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function SidebarCustomerActivity({
  currentJob,
  activePrintConfig,
  station,
  recentCustomers,
  onUpdateActiveCounts,
  onCompleteJob,
}: SidebarCustomerActivityProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const activeJobId = activePrintConfig?.jobId || currentJob?.id || null;

  const bwRate = station?.bw_price_per_page ?? 0;
  const colorRate = station?.color_price_per_page ?? 0;

  const currentBilling = activePrintConfig
    ? (() => {
        const colorPages = activePrintConfig.colorPages * activePrintConfig.copies;
        const bwPages = activePrintConfig.bwPages * activePrintConfig.copies;
        return {
          fileName: activePrintConfig.fileName,
          colorPages,
          bwPages,
          totalPages: colorPages + bwPages,
          estimatedPrice: colorPages * colorRate + bwPages * bwRate,
          customerName: activePrintConfig.customerName,
          customerEmail: activePrintConfig.customerEmail,
          serialNumber: activePrintConfig.serialNumber,
        };
      })()
    : currentJob
    ? {
        ...computeJobBilling(currentJob, station),
        customerName: currentJob.user_name || "Guest Customer",
        customerEmail: currentJob.user_email || undefined,
        serialNumber: currentJob.serial_number ?? undefined,
      }
    : null;

  return (
    <div className="space-y-4">
      {/* Current Customer */}
      <div className="rounded-2xl bg-transparent p-1 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Current Customer
          </h3>
          {currentBilling && (
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-bold text-primary-700">
              #{currentBilling.serialNumber ?? "—"}
            </span>
          )}
        </div>

        {!currentBilling ? (
          <p className="text-xs text-slate-600">No active customer printing</p>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-600 text-xs font-bold text-white">
                {currentBilling.customerName ? (
                  currentBilling.customerName.charAt(0).toUpperCase()
                ) : (
                  <User size={14} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-900">
                  {currentBilling.customerName}
                </p>
                {currentBilling.customerEmail && (
                  <p className="truncate text-[11px] text-slate-500 flex items-center gap-1">
                    <Mail size={10} className="shrink-0 text-slate-400" />
                    <span className="truncate">{currentBilling.customerEmail}</span>
                  </p>
                )}
              </div>
            </div>

            <BillingSummaryTable
              colorPages={currentBilling.colorPages}
              bwPages={currentBilling.bwPages}
              totalPages={currentBilling.totalPages}
              estimatedPrice={currentBilling.estimatedPrice}
              colorRate={colorRate}
              bwRate={bwRate}
              onUpdateCounts={onUpdateActiveCounts}
            />

            {onCompleteJob && activeJobId && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => onCompleteJob(activeJobId)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-700"
                >
                  <CheckCircle2 size={14} />
                  <span>Done</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent Customers */}
      <div className="rounded-2xl bg-transparent p-1 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
          Recent Customer
        </h3>

        {recentCustomers.length === 0 ? (
          <p className="text-xs text-slate-600">No recent completed customers</p>
        ) : (
          <div className="space-y-2.5">
            {recentCustomers.slice(0, 5).map((rc) => {
              const isExpanded = expandedId === rc.id;
              return (
                <div
                  key={rc.id}
                  className="rounded-xl bg-white/90 p-2.5 shadow-sm space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                        {rc.customerName.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">
                          {rc.customerName}
                        </p>
                        {rc.customerEmail && (
                          <p className="truncate text-[10px] text-slate-500 flex items-center gap-1">
                            <Mail size={9} className="shrink-0 text-slate-400" />
                            <span className="truncate">{rc.customerEmail}</span>
                          </p>
                        )}
                        {rc.serialNumber != null && (
                          <p className="text-[10px] text-slate-500">#{rc.serialNumber}</p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : rc.id)}
                      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-primary-700 hover:underline"
                    >
                      <span>{isExpanded ? "Hide" : "More details"}</span>
                      {isExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="pt-1">
                      <BillingSummaryTable
                        colorPages={rc.colorPages}
                        bwPages={rc.bwPages}
                        totalPages={rc.colorPages + rc.bwPages}
                        estimatedPrice={rc.estimatedPrice}
                        colorRate={colorRate}
                        bwRate={bwRate}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

