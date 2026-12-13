import { useMemo, useState } from "react";
import { Calendar, CheckCircle2, FileBarChart2, Printer } from "lucide-react";
import type { StationSummaryResponse } from "../../api/operatorApi";
import type { OperatorStation } from "../../types/operator";
import type { RecentCustomerRecord } from "./SidebarCustomerActivity";

interface OperatorSummaryPanelProps {
  station: OperatorStation;
  operatorName: string;
  records: RecentCustomerRecord[];
  summary: StationSummaryResponse | null;
  queueCount: number;
  waitingCount: number;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function getOrdinal(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  switch (day % 10) {
    case 1:
      return `${day}st`;
    case 2:
      return `${day}nd`;
    case 3:
      return `${day}rd`;
    default:
      return `${day}th`;
  }
}

export function OperatorSummaryPanel({
  station,
  operatorName,
  records,
  summary,
  queueCount,
  waitingCount,
}: OperatorSummaryPanelProps) {
  const today = useMemo(() => new Date(), []);
  const currentYear = today.getFullYear();

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number>(today.getMonth() + 1); // 0 = All
  const [selectedDay, setSelectedDay] = useState<number>(today.getDate()); // 0 = All

  const [generatedFilter, setGeneratedFilter] = useState({
    year: currentYear,
    month: today.getMonth() + 1,
    day: today.getDate(),
  });

  const years = useMemo(() => {
    const list: number[] = [];
    for (let y = currentYear - 3; y <= currentYear + 1; y++) {
      list.push(y);
    }
    return list;
  }, [currentYear]);

  const daysInSelectedMonth = useMemo(() => {
    if (selectedMonth === 0) return 31;
    return new Date(selectedYear, selectedMonth, 0).getDate();
  }, [selectedYear, selectedMonth]);

  const bwRate = station.bw_price_per_page ?? 0;
  const colorRate = station.color_price_per_page ?? 0;

  const computeTotals = (list: RecentCustomerRecord[]) => {
    let colorQty = 0;
    let bwQty = 0;
    let colorAmount = 0;
    let bwAmount = 0;

    list.forEach((r) => {
      colorQty += r.colorPages || 0;
      bwQty += r.bwPages || 0;
      colorAmount += (r.colorPages || 0) * colorRate;
      bwAmount += (r.bwPages || 0) * bwRate;
    });

    return {
      colorQty,
      bwQty,
      colorAmount,
      bwAmount,
      totalQty: colorQty + bwQty,
      totalAmount: colorAmount + bwAmount,
      jobCount: list.length,
    };
  };

  const reportRecords = useMemo(() => {
    return records.filter((r) => {
      const d = new Date(r.completedAt);
      if (Number.isNaN(d.getTime())) return false;
      if (d.getFullYear() !== generatedFilter.year) return false;
      if (generatedFilter.month !== 0 && d.getMonth() + 1 !== generatedFilter.month) {
        return false;
      }
      if (generatedFilter.day !== 0 && d.getDate() !== generatedFilter.day) {
        return false;
      }
      return true;
    });
  }, [records, generatedFilter]);

  const todayRecords = useMemo(() => {
    return records.filter((r) => {
      const d = new Date(r.completedAt);
      if (Number.isNaN(d.getTime())) return false;
      return (
        d.getFullYear() === today.getFullYear() &&
        d.getMonth() === today.getMonth() &&
        d.getDate() === today.getDate()
      );
    });
  }, [records, today]);

  const reportTotals = useMemo(() => computeTotals(reportRecords), [reportRecords, bwRate, colorRate]);
  const todayTotals = useMemo(() => computeTotals(todayRecords), [todayRecords, bwRate, colorRate]);

  const reportTitle = useMemo(() => {
    const { year, month, day } = generatedFilter;
    if (month !== 0 && day !== 0) {
      return `${getOrdinal(day)} ${MONTH_NAMES[month - 1]} ${year} Printing Report`;
    }
    if (month !== 0) {
      return `${MONTH_NAMES[month - 1]} ${year} Printing Report`;
    }
    return `${year} Printing Report`;
  }, [generatedFilter]);

  const reportDateLabel = useMemo(() => {
    const { year, month, day } = generatedFilter;
    if (month !== 0 && day !== 0) {
      return `${day} ${MONTH_NAMES[month - 1]} ${year}`;
    }
    if (month !== 0) {
      return `${MONTH_NAMES[month - 1]} ${year}`;
    }
    return String(year);
  }, [generatedFilter]);

  const todayDateLabel = `${getOrdinal(today.getDate())} ${MONTH_NAMES[today.getMonth()]} ${today.getFullYear()}`;

  const handleGenerateReport = () => {
    const clampedDay =
      selectedMonth === 0
        ? 0
        : Math.min(selectedDay, new Date(selectedYear, selectedMonth, 0).getDate());
    setSelectedDay(clampedDay);
    setGeneratedFilter({
      year: selectedYear,
      month: selectedMonth,
      day: clampedDay,
    });
  };

  const handlePrintReport = () => {
    const printWin = window.open("", "_blank", "width=800,height=650");
    if (!printWin) return;
    printWin.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${reportTitle}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 32px; color: #0f172a; }
            .header { text-align: center; margin-bottom: 20px; }
            .org { font-size: 22px; font-weight: 800; margin: 0 0 6px; }
            .meta { font-size: 13px; color: #475569; margin: 2px 0; }
            .title { font-size: 16px; font-weight: 700; margin-top: 12px; color: #0f172a; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 14px; }
            th, td { border: 1px solid #94a3b8; padding: 10px 14px; }
            th { background: #f1f5f9; text-align: left; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; }
            .center { text-align: center; }
            .right { text-align: right; }
            tfoot td { font-weight: 800; background: #f8fafc; }
          </style>
        </head>
        <body>
          <div class="header">
            <p class="org">${station.name}</p>
            <p class="meta">Station Operator: ${operatorName}</p>
            <p class="meta">Date: ${reportDateLabel}</p>
            <p class="title">${reportTitle}</p>
          </div>
          <table>
            <thead>
              <tr>
                <th>Color</th>
                <th class="center">Quantity</th>
                <th class="right">Amount (Tk)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Color</td>
                <td class="center">${reportTotals.colorQty}</td>
                <td class="right">${reportTotals.colorAmount.toFixed(2)}</td>
              </tr>
              <tr>
                <td>B&amp;W</td>
                <td class="center">${reportTotals.bwQty}</td>
                <td class="right">${reportTotals.bwAmount.toFixed(2)}</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td class="center">${reportTotals.totalQty}</td>
                <td class="right">${reportTotals.totalAmount.toFixed(2)} Tk</td>
              </tr>
            </tfoot>
          </table>
        </body>
      </html>
    `);
    printWin.document.close();
    printWin.focus();
    printWin.print();
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Middle UI: Report Generator & Printable Report */}
      <div className="lg:col-span-8 space-y-4">
        {/* Date Filter Controls */}
        <div className="rounded-2xl bg-white p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
              <FileBarChart2 size={16} />
            </div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Report
            </h2>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <label className="shrink-0 text-xs font-bold text-slate-600">Year</label>
                <select
                  value={selectedYear}
                  onChange={(e) => setSelectedYear(Number(e.target.value))}
                  className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-primary-500"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="shrink-0 text-xs font-bold text-slate-600">Month</label>
                <select
                  value={selectedMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setSelectedMonth(m);
                    if (m === 0) setSelectedDay(0);
                  }}
                  className="h-9 w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-primary-500"
                >
                  <option value={0}>All Months</option>
                  {MONTH_NAMES.map((name, idx) => (
                    <option key={name} value={idx + 1}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5">
                <label className="shrink-0 text-xs font-bold text-slate-600">Day</label>
                <select
                  value={selectedDay}
                  disabled={selectedMonth === 0}
                  onChange={(e) => setSelectedDay(Number(e.target.value))}
                  className="h-9 w-24 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-900 outline-none focus:border-primary-500 disabled:opacity-50"
                >
                  <option value={0}>All Days</option>
                  {Array.from({ length: daysInSelectedMonth }, (_, i) => i + 1).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerateReport}
              className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 px-4 text-xs font-bold text-white transition hover:bg-emerald-700"
            >
              Generate Report
            </button>
          </div>
        </div>

        {/* Printable PDF Report Preview Sheet */}
        <div className="rounded-sm border border-slate-300 bg-white p-6 sm:p-8 shadow-md space-y-6">
          <div className="text-center space-y-1">
            <h3 className="text-xl font-extrabold tracking-tight text-slate-900">
              {station.name}
            </h3>
            <p className="text-xs font-medium text-slate-600">
              Station Operator: <span className="font-bold text-slate-800">{operatorName}</span>
            </p>
            <p className="text-xs text-slate-500">Date: {reportDateLabel}</p>
            <p className="pt-2 text-sm font-bold text-slate-900">{reportTitle}</p>
          </div>

          <div className="bg-white text-xs">
            <table className="w-full border-collapse border border-slate-400 text-left">
              <thead>
                <tr className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-700">
                  <th className="border border-slate-400 px-4 py-2.5">Color</th>
                  <th className="border border-slate-400 px-4 py-2.5 text-center">Quantity</th>
                  <th className="border border-slate-400 px-4 py-2.5 text-right">Amount (Tk)</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white">
                  <td className="border border-slate-400 px-4 py-3 font-semibold text-slate-800">
                    Color
                  </td>
                  <td className="border border-slate-400 px-4 py-3 text-center font-bold text-slate-900 tabular-nums">
                    {reportTotals.colorQty}
                  </td>
                  <td className="border border-slate-400 px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                    {reportTotals.colorAmount.toFixed(2)}
                  </td>
                </tr>
                <tr className="bg-white">
                  <td className="border border-slate-400 px-4 py-3 font-semibold text-slate-800">
                    B&amp;W
                  </td>
                  <td className="border border-slate-400 px-4 py-3 text-center font-bold text-slate-900 tabular-nums">
                    {reportTotals.bwQty}
                  </td>
                  <td className="border border-slate-400 px-4 py-3 text-right font-semibold text-slate-900 tabular-nums">
                    {reportTotals.bwAmount.toFixed(2)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold text-slate-900">
                  <td className="border border-slate-400 px-4 py-3">Total</td>
                  <td className="border border-slate-400 px-4 py-3 text-center tabular-nums">
                    {reportTotals.totalQty}
                  </td>
                  <td className="border border-slate-400 px-4 py-3 text-right tabular-nums">
                    {reportTotals.totalAmount.toFixed(2)} Tk
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-primary-700"
            >
              <Printer size={14} />
              <span>Print Report</span>
            </button>
          </div>
        </div>
      </div>

      {/* Right Side UI: Current Day's Information */}
      <div className="lg:col-span-4 space-y-4">
        <div className="rounded-2xl bg-white p-4 sm:p-5 space-y-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
              Todays Report
            </h3>
            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
              <Calendar size={11} />
              <span>{todayDateLabel}</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between text-slate-500">
                <span className="text-[10px] font-semibold">Today Printed</span>
                <CheckCircle2 size={13} className="text-emerald-600" />
              </div>
              <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                {Math.max(summary?.today_printed ?? 0, todayTotals.jobCount)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <span className="text-[10px] font-semibold text-slate-500 block">
                Today Amount
              </span>
              <p className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
                {todayTotals.totalAmount.toFixed(2)} Tk
              </p>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-300 bg-white text-xs">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-slate-300 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="px-3 py-2">Color</th>
                  <th className="px-2 py-2 text-center">Qty</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                <tr>
                  <td className="px-3 py-2 font-semibold text-slate-700">Color</td>
                  <td className="px-2 py-2 text-center font-bold text-slate-900 tabular-nums">
                    {todayTotals.colorQty}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                    {todayTotals.colorAmount.toFixed(2)}
                  </td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-semibold text-slate-700">B&amp;W</td>
                  <td className="px-2 py-2 text-center font-bold text-slate-900 tabular-nums">
                    {todayTotals.bwQty}
                  </td>
                  <td className="px-3 py-2 text-right font-semibold text-slate-900 tabular-nums">
                    {todayTotals.bwAmount.toFixed(2)}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-300 bg-slate-100 font-bold text-slate-900">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-2 py-2 text-center tabular-nums">
                    {todayTotals.totalQty}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {todayTotals.totalAmount.toFixed(2)} Tk
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="rounded-xl border border-slate-200 p-3">
              <span className="text-[10px] text-slate-500 block">Queue In Line</span>
              <span className="text-sm font-bold text-primary-700">{queueCount} docs</span>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <span className="text-[10px] text-slate-500 block">Waiting On Hold</span>
              <span className="text-sm font-bold text-amber-700">{waitingCount} docs</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

