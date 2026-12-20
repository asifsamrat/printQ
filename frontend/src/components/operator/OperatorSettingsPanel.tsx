import { useState, useEffect } from "react";
import { Crosshair, MapPin, Save, X } from "lucide-react";
import { updateStation } from "../../api/stationApi";
import type { OperatorStation } from "../../types/operator";

interface OperatorSettingsPanelProps {
  station: OperatorStation;
  onUpdated: (updated: Partial<OperatorStation>) => void;
}

export function OperatorSettingsPanel({ station, onUpdated }: OperatorSettingsPanelProps) {
  const [name, setName] = useState(station.name || "");
  const [address, setAddress] = useState(station.address || "");
  const [phone, setPhone] = useState(station.phone || "");
  const [description, setDescription] = useState(station.description || "");
  const [latitude, setLatitude] = useState(station.latitude != null ? String(station.latitude) : "");
  const [longitude, setLongitude] = useState(station.longitude != null ? String(station.longitude) : "");
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setName(station.name || "");
    setAddress(station.address || "");
    setPhone(station.phone || "");
    setDescription(station.description || "");
    setLatitude(station.latitude != null ? String(station.latitude) : "");
    setLongitude(station.longitude != null ? String(station.longitude) : "");
  }, [station]);

  // Customers see the distance to the station and can open it on a map.
  // A computer's location is a Wi-Fi guess and the first reading is often the worst, so
  // listen for a few seconds and keep the most accurate reading.
  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setFeedback("This browser cannot share its location. Enter the coordinates instead.");
      return;
    }
    setLocating(true);
    setFeedback(null);
    let best: GeolocationPosition | null = null;
    let watchId = 0;
    let timer = 0;
    const finish = (err?: GeolocationPositionError) => {
      navigator.geolocation.clearWatch(watchId);
      window.clearTimeout(timer);
      setLocating(false);
      if (best) {
        const accuracy = Math.round(best.coords.accuracy);
        setLatitude(best.coords.latitude.toFixed(6));
        setLongitude(best.coords.longitude.toFixed(6));
        setFeedback(
          accuracy <= 25
            ? `Location found (accurate to about ${accuracy} m). Save Changes to publish it.`
            : `This device's location is approximate (about ${accuracy} m off), so customers may see the wrong distance. For an exact pin, open Google Maps, right-click (or long-press) your station, click the coordinates to copy them, and paste them into Latitude.`
        );
        return;
      }
      setFeedback(
        err?.code === err?.PERMISSION_DENIED
          ? "Location permission was denied. Allow it in the browser, or enter the coordinates."
          : "Could not get your location. Try again or enter the coordinates."
      );
    };
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (!best || pos.coords.accuracy < best.coords.accuracy) best = pos;
        if (pos.coords.accuracy <= 15) finish();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) finish(err);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
    timer = window.setTimeout(() => finish(), 12000);
  };

  // Accepts "23.810331, 90.412521" as copied from Google Maps, filling both fields.
  const handleLatitudeChange = (value: string) => {
    const pair = value.match(/^\s*\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?\s*$/);
    if (pair) {
      setLatitude(pair[1]);
      setLongitude(pair[2]);
      return;
    }
    setLatitude(value);
  };

  const lat = latitude.trim() === "" ? null : Number(latitude);
  const lng = longitude.trim() === "" ? null : Number(longitude);
  const hasLocation = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const partial = (latitude.trim() === "") !== (longitude.trim() === "");
    if (partial || (lat !== null && lng !== null && !hasLocation)) {
      setFeedback("Enter both latitude and longitude as numbers, or leave both empty.");
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateStation(station.id, {
        name: name.trim(),
        address: address.trim(),
        // Send empty strings so cleared fields are actually removed on the server.
        phone: phone.trim(),
        description: description.trim(),
        ...(hasLocation ? { latitude: lat!, longitude: lng! } : { clear_location: true }),
      });
      // The API omits cleared fields, so set them explicitly to overwrite stale values.
      onUpdated({
        ...updated,
        phone: updated.phone ?? undefined,
        description: updated.description ?? undefined,
      });
      setFeedback("Station settings saved.");
    } catch (err: any) {
      setFeedback(err?.response?.data?.error || "Failed to update station settings.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl bg-white p-4 sm:p-6 space-y-4"
    >
      <h2 className="text-base font-bold text-slate-900">Station Settings</h2>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Station Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Phone</label>
          <input
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Address / Email</label>
        <input
          type="text"
          required
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-1">Description</label>
        <textarea
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
        />
      </div>

      <div className="rounded-xl border border-slate-200 p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-600">Station Location</p>
            <p className="text-2xs text-slate-500">
              Customers see how far away you are and can open your station on a map.
            </p>
          </div>
          <button
            type="button"
            onClick={useCurrentLocation}
            disabled={locating}
            className="inline-flex items-center gap-1.5 rounded-xl border border-primary-600 px-3 py-1.5 text-xs font-bold text-primary-700 transition hover:bg-primary-50 disabled:opacity-50"
          >
            <Crosshair size={14} />
            <span>{locating ? "Locating..." : "Use my current location"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="block text-2xs font-semibold text-slate-500 mb-1">Latitude</label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 23.810331 (or paste lat, lng)"
              value={latitude}
              onChange={(e) => handleLatitudeChange(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
            />
          </div>
          <div>
            <label className="block text-2xs font-semibold text-slate-500 mb-1">Longitude</label>
            <input
              type="text"
              inputMode="decimal"
              placeholder="e.g. 90.412521"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-primary-500"
            />
          </div>
        </div>

        {hasLocation ? (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-primary-700 hover:underline"
            >
              <MapPin size={13} />
              Check on map
            </a>
            <button
              type="button"
              onClick={() => {
                setLatitude("");
                setLongitude("");
              }}
              className="inline-flex items-center gap-1 font-semibold text-slate-500 hover:text-red-600"
            >
              <X size={13} />
              Remove location
            </button>
          </div>
        ) : (
          <p className="text-2xs text-amber-700">No location set — customers will not see a distance.</p>
        )}
      </div>

      {feedback && <p className="text-xs font-medium text-primary-700">{feedback}</p>}

      <button
        type="submit"
        disabled={saving}
        className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-primary-700 disabled:opacity-50"
      >
        <Save size={15} />
        <span>{saving ? "Saving..." : "Save Changes"}</span>
      </button>
    </form>
  );
}

