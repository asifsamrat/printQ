import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Bookmark,
  Trash2,
  Send,
  User,
  Mail,
  AlertTriangle,
} from "lucide-react";

import { getStations } from "../../api/stationApi";
import type { PrintStation } from "../../types/station";
import CustomerNavbar from "../../components/layout/CustomerNavbar";

interface ConfirmModalState {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}

export default function SavedStationsPage() {
  const navigate = useNavigate();
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(null);

  const [savedStationIds, setSavedStationIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("saved_station_ids");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    async function loadAllStations() {
      try {
        setLoading(true);
        setError("");
        const res = await getStations();
        setStations(res || []);
      } catch (err) {
        console.error("Failed to load stations:", err);
        setError("Unable to load stations list.");
      } finally {
        setLoading(false);
      }
    }
    loadAllStations();
  }, []);

  const requestRemoveSaved = (station: PrintStation) => {
    setConfirmModal({
      title: "Remove Saved Station",
      message: `Are you sure you want to remove "${station.name}" from your saved stations?`,
      confirmLabel: "Remove Station",
      onConfirm: () => {
        setSavedStationIds((prev) => {
          const updated = prev.filter((id) => id !== station.id);
          localStorage.setItem("saved_station_ids", JSON.stringify(updated));
          return updated;
        });
      },
    });
  };

  const handleSelectAndSend = (stationId: string) => {
    // Navigate to customer dashboard with the selected station ID preselected
    navigate(`/customer?selectedStation=${stationId}`);
  };

  const savedStationsList = stations.filter((s) =>
    savedStationIds.includes(s.id)
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <CustomerNavbar />

      <main className="flex-1 px-4 py-8">
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">My Saved Stations</h1>
          </div>

          {loading ? (
            <div className="rounded-2xl bg-white p-12 text-center text-slate-500 shadow-sm">
              Loading saved stations...
            </div>
          ) : error ? (
            <div className="rounded-2xl bg-white p-8 text-center text-red-600 shadow-sm">
              {error}
            </div>
          ) : savedStationsList.length === 0 ? (
            <div className="rounded-2xl bg-white p-12 text-center shadow-sm">
              <Bookmark className="mx-auto text-slate-300" size={48} />
              <p className="mt-4 text-base font-semibold text-slate-700">
                No saved stations yet
              </p>
              <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
                Search and bookmark any printing station from the dashboard to easily access it here.
              </p>
              <Link
                to="/customer"
                className="mt-5 inline-block rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-700 transition"
              >
                Browse & Search Stations
              </Link>
            </div>
          ) : (
            <div className="space-y-3.5">
              {savedStationsList.map((station) => (
                <div
                  key={station.id}
                  className="group rounded-xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm transition hover:border-primary-300 hover:shadow-md"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
                          <User size={16} />
                        </div>
                        <h3 className="truncate text-base font-bold text-slate-900 group-hover:text-primary-700 transition-colors">
                          {station.name}
                        </h3>
                      </div>

                      {station.owner_email && (
                        <p className="mt-1 flex items-center gap-1.5 pl-9 text-xs font-semibold text-primary-700">
                          <Mail size={13} className="shrink-0 text-primary-600" />
                          <span>{station.owner_email}</span>
                        </p>
                      )}
                    </div>

                    {/* Actions: Send Document, and Delete button directly to the right */}
                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                      <button
                        type="button"
                        onClick={() => handleSelectAndSend(station.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-primary-700 transition"
                        title="Send documents to this station"
                      >
                        <Send size={13} />
                        <span>Send Document</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => requestRemoveSaved(station)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 shadow-sm hover:bg-red-50 hover:border-red-300 transition"
                        title="Delete from saved stations"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {/* Confirmation Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl animate-in fade-in zoom-in-95 duration-150"
            role="dialog"
            aria-modal="true"
          >
            <div className="flex items-start gap-3.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <AlertTriangle size={20} />
              </span>
              <div className="flex-1">
                <h3 className="text-base font-bold text-slate-900">
                  {confirmModal.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  {confirmModal.message}
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmModal.onConfirm;
                  setConfirmModal(null);
                  action();
                }}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-red-700 transition"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
