import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Search, Printer, Bell, LogOut } from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { getStations } from "../../api/stationApi";

import StationCard from "../../components/common/StationCard";
import type { PrintStation } from "../../types/station";

export default function CustomerDashboard() {
  const { user, logout } = useAuth();

  const [stations, setStations] = useState<PrintStation[]>([]);
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadStations() {
      try {
        setLoading(true);
        setError("");

        const data = await getStations();
        setStations(data);
      } catch (err) {
        console.error("Failed to load stations:", err);
        setError("Unable to load print stations. Please try again.");
      } finally {
        setLoading(false);
      }
    }

    loadStations();
  }, []);

  const filteredStations = useMemo(() => {
    const keyword = search.trim().toLowerCase();

    return stations.filter((station) => {
      const matchesSearch =
        station.name.toLowerCase().includes(keyword) ||
        station.address.toLowerCase().includes(keyword) ||
        (station.description ?? "").toLowerCase().includes(keyword);

      const matchesStatus = !openOnly || station.is_open;

      return matchesSearch && matchesStatus;
    });
  }, [stations, search, openOnly]);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top navigation */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <Link
            to="/customer"
            className="flex items-center gap-2 text-2xl font-bold text-primary-700"
          >
            <Printer size={27} />
            PrintQ
          </Link>

          <div className="flex items-center gap-4">
            {/* <Link
              to="/customer/notifications"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Notifications"
            >
              <Bell size={21} />
            </Link> */}

            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold text-slate-800">
                {user?.name}
              </p>
              <p className="text-xs text-slate-500">Customer</p>
            </div>

            <button
              onClick={logout}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
            >
              <LogOut size={17} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {/* Hero section */}
        <section className="rounded-2xl bg-gradient-to-r from-primary-700 to-emerald-500 px-6 py-10 text-white sm:px-10">
          <p className="text-sm font-medium text-emerald-100">
            Welcome back, {user?.name}
          </p>

          <h1 className="mt-3 max-w-2xl text-3xl font-bold sm:text-4xl">
            Print your documents without waiting in line.
          </h1>

          <p className="mt-3 max-w-xl text-sm leading-6 text-emerald-50 sm:text-base">
            Choose a nearby print station, upload your document, and receive
            your queue number.
          </p>
        </section>

        {/* Station discovery */}
        <section className="mt-10">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <h2 className="text-2xl font-bold text-slate-900">
                Find a print station
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Choose an available station to submit your print job.
              </p>
            </div>

            <p className="text-sm text-slate-500">
              {filteredStations.length} station(s) found
            </p>
          </div>

          {/* Search and filters */}
          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                size={20}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />

              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search by station name or address..."
                className="w-full rounded-xl border border-slate-200 bg-white py-3 pl-12 pr-4 outline-none focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={openOnly}
                onChange={(event) => setOpenOnly(event.target.checked)}
                className="h-4 w-4 accent-emerald-600"
              />
              Show open stations only
            </label>
          </div>

          {/* Station results */}
          <div className="mt-6">
            {loading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-slate-500">
                Loading print stations...
              </div>
            ) : error ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center">
                <p className="text-sm text-red-700">{error}</p>

                <button
                  onClick={() => window.location.reload()}
                  className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
                >
                  Retry
                </button>
              </div>
            ) : filteredStations.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <Printer size={35} className="mx-auto text-slate-300" />
                <h3 className="mt-4 font-semibold text-slate-800">
                  No stations found
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  Try another search or change your filter.
                </p>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredStations.map((station) => (
                  <StationCard key={station.id} station={station} />
                ))}
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
