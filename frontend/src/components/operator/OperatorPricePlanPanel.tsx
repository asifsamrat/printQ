import { useEffect, useState } from "react";
import { Pencil, Save, Tag, X } from "lucide-react";
import { updateStation } from "../../api/stationApi";
import type { OperatorStation } from "../../types/operator";
import type { PaperSize } from "../../types/printJob";

interface OperatorPricePlanPanelProps {
  station: OperatorStation;
  onUpdated: (updated: Partial<OperatorStation>) => void;
}

const PAPER_SIZES: PaperSize[] = ["A4", "A3", "A5", "LETTER", "LEGAL"];

type PaperSizeRates = Record<PaperSize, { bw: number; color: number }>;

function getStorageKey(stationId: string) {
  return `printq_paper_prices_${stationId}`;
}

function loadPaperRates(station: OperatorStation): PaperSizeRates {
  const defaultBw = station.bw_price_per_page ?? 0;
  const defaultColor = station.color_price_per_page ?? 0;
  const fallback: PaperSizeRates = {
    A4: { bw: defaultBw, color: defaultColor },
    A3: { bw: defaultBw, color: defaultColor },
    A5: { bw: defaultBw, color: defaultColor },
    LETTER: { bw: defaultBw, color: defaultColor },
    LEGAL: { bw: defaultBw, color: defaultColor },
  };
  try {
    const raw = localStorage.getItem(getStorageKey(station.id));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PaperSizeRates>;
    return {
      A4: {
        bw: parsed.A4?.bw ?? defaultBw,
        color: parsed.A4?.color ?? defaultColor,
      },
      A3: {
        bw: parsed.A3?.bw ?? defaultBw,
        color: parsed.A3?.color ?? defaultColor,
      },
      A5: {
        bw: parsed.A5?.bw ?? defaultBw,
        color: parsed.A5?.color ?? defaultColor,
      },
      LETTER: {
        bw: parsed.LETTER?.bw ?? defaultBw,
        color: parsed.LETTER?.color ?? defaultColor,
      },
      LEGAL: {
        bw: parsed.LEGAL?.bw ?? defaultBw,
        color: parsed.LEGAL?.color ?? defaultColor,
      },
    };
  } catch {
    return fallback;
  }
}

export function OperatorPricePlanPanel({
  station,
  onUpdated,
}: OperatorPricePlanPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [ratesBySize, setRatesBySize] = useState<PaperSizeRates>(() =>
    loadPaperRates(station)
  );
  const [bwPrice, setBwPrice] = useState(
    String(loadPaperRates(station).A4.bw)
  );
  const [colorPrice, setColorPrice] = useState(
    String(loadPaperRates(station).A4.color)
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const loaded = loadPaperRates(station);
    setRatesBySize(loaded);
    setBwPrice(String(loaded[paperSize].bw));
    setColorPrice(String(loaded[paperSize].color));
  }, [station.id, station.bw_price_per_page, station.color_price_per_page]);

  const handlePaperSizeChange = (nextSize: PaperSize) => {
    setPaperSize(nextSize);
    setBwPrice(String(ratesBySize[nextSize].bw));
    setColorPrice(String(ratesBySize[nextSize].color));
    setFeedback(null);
  };

  const handleCancel = () => {
    setBwPrice(String(ratesBySize[paperSize].bw));
    setColorPrice(String(ratesBySize[paperSize].color));
    setFeedback(null);
    setIsEditing(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const bw = Math.max(0, parseFloat(bwPrice) || 0);
    const color = Math.max(0, parseFloat(colorPrice) || 0);

    setSaving(true);
    setFeedback(null);
    try {
      const nextRates: PaperSizeRates = {
        ...ratesBySize,
        [paperSize]: { bw, color },
      };

      if (paperSize === "A4") {
        await updateStation(station.id, {
          bw_price_per_page: bw,
          color_price_per_page: color,
        });
        onUpdated({
          bw_price_per_page: bw,
          color_price_per_page: color,
        });
      }

      try {
        localStorage.setItem(getStorageKey(station.id), JSON.stringify(nextRates));
      } catch {
        // Ignore storage errors
      }

      setRatesBySize(nextRates);
      setIsEditing(false);
      setFeedback(`${paperSize} price plan updated.`);
    } catch (err: any) {
      setFeedback(err?.response?.data?.error || "Failed to update price plan.");
    } finally {
      setSaving(false);
    }
  };

  const activeRate = ratesBySize[paperSize];

  return (
    <div className="flex w-full justify-center pt-4 sm:pt-8">
      <div className="w-full max-w-lg rounded-2xl bg-white p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
              <Tag size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isEditing ? "Edit Price Plan" : "Price Plan"}
              </h2>
              <p className="text-xs text-slate-500">
                {isEditing ? "Select paper size and set per-page rates" : "Active per-page rates"}
              </p>
            </div>
          </div>

          {!isEditing && (
            <button
              type="button"
              onClick={() => {
                setBwPrice(String(ratesBySize[paperSize].bw));
                setColorPrice(String(ratesBySize[paperSize].color));
                setFeedback(null);
                setIsEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:border-primary-300 hover:bg-primary-50 hover:text-primary-700"
            >
              <Pencil size={13} />
              <span>Edit</span>
            </button>
          )}
        </div>

        {!isEditing ? (
          <div className="space-y-4">
            <div className="flex items-center justify-end gap-2">
              <label
                htmlFor="view-paper-size"
                className="text-xs font-bold text-slate-700"
              >
                Paper Size
              </label>
              <select
                id="view-paper-size"
                value={paperSize}
                onChange={(e) => handlePaperSizeChange(e.target.value as PaperSize)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-900 outline-none focus:border-primary-500"
              >
                {PAPER_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm text-xs">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-slate-300 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="px-3.5 py-2.5">Color</th>
                    <th className="px-3 py-2.5 text-center">Page</th>
                    <th className="px-3.5 py-2.5 text-right">Price (Tk)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr className="bg-white">
                    <td className="px-3.5 py-3">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-gradient-to-tr from-pink-500 via-amber-400 to-cyan-500" />
                        <span>Color</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-slate-900 tabular-nums">
                      1
                    </td>
                    <td className="px-3.5 py-3 text-right font-bold text-slate-900 tabular-nums">
                      {activeRate.color.toFixed(2)}
                    </td>
                  </tr>
                  <tr className="bg-white">
                    <td className="px-3.5 py-3">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-slate-700" />
                        <span>B&amp;W</span>
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center font-bold text-slate-900 tabular-nums">
                      1
                    </td>
                    <td className="px-3.5 py-3 text-right font-bold text-slate-900 tabular-nums">
                      {activeRate.bw.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {feedback && (
              <p className="text-xs font-semibold text-primary-700">{feedback}</p>
            )}
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-3">
              <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-12 sm:gap-3">
                <label
                  htmlFor="edit-paper-size"
                  className="text-xs font-bold text-slate-700 sm:col-span-5"
                >
                  Paper Size
                </label>
                <div className="sm:col-span-7">
                  <select
                    id="edit-paper-size"
                    value={paperSize}
                    onChange={(e) => handlePaperSizeChange(e.target.value as PaperSize)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-primary-500"
                  >
                    {PAPER_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-12 sm:gap-3">
                <label className="text-xs font-bold text-slate-700 sm:col-span-5">
                  Color Print (Per Page)
                </label>
                <div className="relative sm:col-span-7">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={colorPrice}
                    onChange={(e) => setColorPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 pr-12 text-sm font-semibold text-slate-900 outline-none focus:border-primary-500"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                    Tk
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-12 sm:gap-3">
                <label className="text-xs font-bold text-slate-700 sm:col-span-5">
                  Black &amp; White (Per Page)
                </label>
                <div className="relative sm:col-span-7">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={bwPrice}
                    onChange={(e) => setBwPrice(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 pr-12 text-sm font-semibold text-slate-900 outline-none focus:border-primary-500"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                    Tk
                  </span>
                </div>
              </div>
            </div>

            {feedback && (
              <p className="text-xs font-semibold text-rose-600">{feedback}</p>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleCancel}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <X size={14} />
                <span>Cancel</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-primary-700 disabled:opacity-50"
              >
                <Save size={14} />
                <span>{saving ? "Saving..." : "Save Price Plan"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
