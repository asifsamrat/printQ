import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bookmark,
  Trash2,
  Send,
  User,
  Mail,
} from "lucide-react";

import { getStations } from "../../api/stationApi";
import type { PrintStation } from "../../types/station";

export default function SavedStationsPage() {
  const navigate = useNavigate();
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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

  const handleRemoveSaved = (stationId: string) => {
    setSavedStationIds((prev) => {
      const updated = prev.filter((id) => id !== stationId);
      localStorage.setItem("saved_station_ids", JSON.stringify(updated));
      return updated;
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
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <Link
            to="/customer"
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-blue-700"
          >
            <ArrowLeft size={18} />
            Back to dashboard
          </Link>
        </div>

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
                      onClick={() => handleRemoveSaved(station.id)}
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
  );
}
