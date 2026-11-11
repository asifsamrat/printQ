import { Link } from "react-router-dom";
import { MapPin, Phone, ArrowRight } from "lucide-react";

import type { PrintStation } from "../../types/station";

interface Props {
  station: PrintStation;
}

export default function StationCard({ station }: Props) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {station.name}
          </h2>

          <span
            className={`mt-2 inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
              station.is_open
                ? "bg-green-100 text-green-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {station.is_open ? "Open" : "Closed"}
          </span>
        </div>

        <div className="rounded-lg bg-primary-50 p-3 text-primary-700">
          <MapPin size={22} />
        </div>
      </div>

      {station.description && (
        <p className="mt-4 text-sm text-slate-500">{station.description}</p>
      )}

      <div className="mt-4 flex items-start gap-2 text-sm text-slate-600">
        <MapPin size={17} className="mt-0.5 shrink-0" />
        <span>{station.address}</span>
      </div>

      {station.phone && (
        <div className="mt-2 flex items-center gap-2 text-sm text-slate-600">
          <Phone size={16} />
          <span>{station.phone}</span>
        </div>
      )}

      <div className="mt-5 border-t border-slate-100 pt-4">
        <Link
          to={`/customer/stations/${station.id}`}
          className={`flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition ${
            station.is_open
              ? "bg-primary-600 text-white hover:bg-primary-700"
              : "cursor-not-allowed bg-slate-100 text-slate-400"
          }`}
          onClick={(event) => {
            if (!station.is_open) event.preventDefault();
          }}
          aria-disabled={!station.is_open}
        >
          {station.is_open ? "View station" : "Currently closed"}
          {station.is_open && <ArrowRight size={17} />}
        </Link>
      </div>
    </div>
  );
}
