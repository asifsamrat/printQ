import { useState, useEffect } from "react";
import { Save } from "lucide-react";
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
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    setName(station.name || "");
    setAddress(station.address || "");
    setPhone(station.phone || "");
    setDescription(station.description || "");
  }, [station]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateStation(station.id, {
        name: name.trim(),
        address: address.trim(),
        // Send empty strings so cleared fields are actually removed on the server.
        phone: phone.trim(),
        description: description.trim(),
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

