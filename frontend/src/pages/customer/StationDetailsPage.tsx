import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, MapPin, Phone, Printer } from "lucide-react";

import { getStationById } from "../../api/stationApi";
import type { PrintStation } from "../../types/station";

export default function StationDetailsPage() {
  const { stationId } = useParams<{ stationId: string }>();

  const [station, setStation] = useState<PrintStation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    async function loadStation() {
      if (!stationId) {
        setError("Invalid station ID.");
        setLoading(false);
        return;
      }

      try {
        const data = await getStationById(stationId);
        setStation(data);
      } catch (err) {
        console.error("Failed to load station:", err);
        setError("Unable to load station details.");
      } finally {
        setLoading(false);
      }
    }

    loadStation();
  }, [stationId]);

  if (loading) {
    return (
      <div className="p-10 text-center text-slate-500">
        Loading station details...
      </div>
    );
  }

  if (error || !station) {
    return (
      <div className="mx-auto max-w-2xl p-8 text-center">
        <p className="text-red-600">{error || "Station not found."}</p>
        <Link
          to="/customer"
          className="mt-4 inline-block font-semibold text-primary-700 hover:underline"
        >
          Back to stations
        </Link>
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <Link
          to="/customer"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-primary-700"
        >
          <ArrowLeft size={18} />
          Back to stations
        </Link>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-primary-700">
                Print station
              </p>
              <h1 className="mt-2 text-3xl font-bold text-slate-900">
                {station.name}
              </h1>
            </div>

            <div className="rounded-xl bg-primary-50 p-3 text-primary-700">
              <Printer size={28} />
            </div>
          </div>

          <span
            className={`mt-5 inline-flex rounded-full px-3 py-1 text-sm font-semibold ${
              station.is_open
                ? "bg-green-100 text-green-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {station.is_open ? "Currently open" : "Currently closed"}
          </span>

          {station.description && (
            <p className="mt-6 leading-7 text-slate-600">
              {station.description}
            </p>
          )}

          <div className="mt-8 space-y-4 border-t border-slate-100 pt-6">
            <div className="flex items-start gap-3">
              <MapPin className="mt-1 text-primary-600" size={20} />
              <div>
                <p className="text-sm font-semibold text-slate-800">Address</p>
                <p className="mt-1 text-sm text-slate-600">{station.address}</p>
              </div>
            </div>

            {station.phone && (
              <div className="flex items-start gap-3">
                <Phone className="mt-1 text-primary-600" size={20} />
                <div>
                  <p className="text-sm font-semibold text-slate-800">
                    Contact
                  </p>
                  <p className="mt-1 text-sm text-slate-600">{station.phone}</p>
                </div>
              </div>
            )}
          </div>

          <div className="mt-8 rounded-xl bg-slate-50 p-5">
            <h2 className="font-semibold text-slate-900">Ready to print?</h2>

            <p className="mt-2 text-sm leading-6 text-slate-600">
              Upload your document, choose your printing preferences, and get
              your queue number.
            </p>

            {station.is_open ? (
              <Link
                to={`/customer/stations/${station.id}/upload`}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-5 py-3 font-semibold text-white transition hover:bg-primary-700"
              >
                <Printer size={18} />
                Upload document
              </Link>
            ) : (
              <p className="mt-3 text-sm font-medium text-amber-700">
                This station is closed. You cannot submit a print job right now.
              </p>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
