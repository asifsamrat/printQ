import { Power, Megaphone, Layers, Clock, CheckCircle2 } from "lucide-react";
import type { OperatorStation } from "../../types/operator";

interface StationStatusBarProps {
  station: OperatorStation;
  isOpen: boolean;
  toggling: boolean;
  callingNext: boolean;
  queueCount: number;
  waitingCount: number;
  todayPrinted: number;
  onToggleOpen: () => void;
  onCallNext: () => void;
}

export function StationStatusBar({
  station,
  isOpen,
  toggling,
  callingNext,
  queueCount,
  waitingCount,
  todayPrinted,
  onToggleOpen,
  onCallNext,
}: StationStatusBarProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900">{station.name}</h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-2xs font-bold ${
                isOpen
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-rose-50 text-rose-700"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isOpen ? "bg-emerald-500" : "bg-rose-500"
                }`}
              />
              {isOpen ? "Online" : "Offline"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">{station.address}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={callingNext || queueCount === 0}
            onClick={onCallNext}
            className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-primary-700 disabled:opacity-50"
          >
            <Megaphone size={15} />
            <span>{callingNext ? "Calling..." : "Call Next"}</span>
          </button>

          <button
            type="button"
            disabled={toggling}
            onClick={onToggleOpen}
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              isOpen
                ? "border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100"
                : "border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-100"
            }`}
          >
            <Power size={14} />
            <span>{isOpen ? "Go Offline" : "Go Online"}</span>
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
            <Layers size={16} />
          </div>
          <div>
            <p className="text-2xs text-slate-500">In Queue</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{queueCount}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
            <Clock size={16} />
          </div>
          <div>
            <p className="text-2xs text-slate-500">Waiting</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{waitingCount}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <CheckCircle2 size={16} />
          </div>
          <div>
            <p className="text-2xs text-slate-500">Today</p>
            <p className="text-sm font-bold text-slate-900 tabular-nums">{todayPrinted}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

