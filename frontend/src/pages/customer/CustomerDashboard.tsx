import { useCallback, useEffect, useMemo, useState, useRef, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Printer,
  FileText,
  Upload,
  Search,
  Check,
  X,
  AlertCircle,
  Bookmark,
  ExternalLink,
  User,
  Mail,
  RotateCw,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { getStations } from "../../api/stationApi";
import { createPrintJob } from "../../api/printJobApi";
import CustomerNavbar from "../../components/layout/CustomerNavbar";
import { FileFormatIcon } from "../../components/common/FileFormatIcon";
import { loadSavedStationIds, saveSavedStationIds } from "../../utils/savedStations";
import { usePrintQWebSocket } from "../../hooks/usePrintQWebSocket";

import type { PrintStation } from "../../types/station";
import type { ColorMode, PaperSize } from "../../types/printJob";

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png"];

export default function CustomerDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const [highlightSearch, setHighlightSearch] = useState(false);

  // Stations & Search
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [stationsError, setStationsError] = useState("");
  const [stationSearch, setStationSearch] = useState("");
  const [selectedStationId, setSelectedStationId] = useState<string>(() => {
    return searchParams.get("selectedStation") || "";
  });
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(true);

  // Embedded File Selection & Options (Supports Multiple Files)
  const [files, setFiles] = useState<File[]>([]);
  const [copies, setCopies] = useState(1);
  const [customCopies, setCustomCopies] = useState(false);
  const [colorMode, setColorMode] = useState<ColorMode>("BLACK_WHITE");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [doubleSided, setDoubleSided] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);
  const [noteMessage, setNoteMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // Saved Stations List (strictly isolated per user account)
  const [savedStationIds, setSavedStationIds] = useState<string[]>(() =>
    loadSavedStationIds(user?.id)
  );

  useEffect(() => {
    setSavedStationIds(loadSavedStationIds(user?.id));
  }, [user?.id]);

  const toggleSaveStation = (stationId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSavedStationIds((prev) => {
      const updated = prev.includes(stationId)
        ? prev.filter((id) => id !== stationId)
        : [...prev, stationId];
      saveSavedStationIds(updated, user?.id);
      return updated;
    });
  };

  const savedStations = useMemo(() => {
    return stations.filter((s) => savedStationIds.includes(s.id));
  }, [stations, savedStationIds]);

  // Filter stations based on search query (by station name, operator/owner email, address, description, or phone)
  const filteredStations = useMemo(() => {
    if (!stationSearch.trim()) return stations;
    const term = stationSearch.toLowerCase();
    return stations.filter(
      (st) =>
        st.name.toLowerCase().includes(term) ||
        (st.owner_email && st.owner_email.toLowerCase().includes(term)) ||
        (st.owner_name && st.owner_name.toLowerCase().includes(term)) ||
        st.address.toLowerCase().includes(term) ||
        (st.phone && st.phone.toLowerCase().includes(term)) ||
        (st.description && st.description.toLowerCase().includes(term))
    );
  }, [stations, stationSearch]);

  // Selected station object
  const selectedStation = useMemo(() => {
    return stations.find((s) => s.id === selectedStationId) || null;
  }, [stations, selectedStationId]);

  // Do NOT auto-select mock or unwanted stations; only clear if stations loaded and id is invalid
  useEffect(() => {
    if (!loading && stations.length > 0 && selectedStationId) {
      if (!stations.some((s) => s.id === selectedStationId)) {
        setSelectedStationId("");
      }
    }
  }, [loading, stations, selectedStationId]);

  // Load Stations & Sync with URL search params
  useEffect(() => {
    const stationFromUrl = searchParams.get("selectedStation");
    if (stationFromUrl) {
      setSelectedStationId(stationFromUrl);
      setTimeout(() => {
        const fileSection = document.getElementById("file-selection-section");
        if (fileSection) {
          fileSection.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 100);
    }
  }, [searchParams]);

  const loadStations = useCallback(async () => {
    try {
      setLoading(true);
      setStationsError("");
      const data = await getStations();
      setStations(data);
    } catch (err) {
      console.error("Failed to load stations:", err);
      setStationsError("Unable to load stations. Please check connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshStationsQuietly = useCallback(async () => {
    try {
      const data = await getStations();
      setStations(data);
      setStationsError("");
    } catch {
      // silent background refresh
    }
  }, []);

  useEffect(() => {
    loadStations();
  }, [loadStations]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    const handleFocus = () => {
      void refreshStationsQuietly();
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refreshStationsQuietly]);

  usePrintQWebSocket({
    enabled: !!user,
    onEvent: (event) => {
      if (event.type === "STATION_UPDATED") {
        void refreshStationsQuietly();
      }
    },
  });

  // Handle multiple files choosing
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFiles = event.target.files;
    if (!selectedFiles || selectedFiles.length === 0) return;

    setUploadError("");
    const newFiles: File[] = [];

    for (let i = 0; i < selectedFiles.length; i++) {
      const f = selectedFiles[i];
      const extension = f.name
        .slice(f.name.lastIndexOf("."))
        .toLowerCase();

      if (!ALLOWED_EXTENSIONS.includes(extension)) {
        setUploadError(`"${f.name}" is an unsupported file type. Select PDF, DOC, DOCX, JPG, or PNG.`);
        continue;
      }

      if (f.size > MAX_FILE_SIZE) {
        setUploadError(`"${f.name}" exceeds the 20 MB size limit.`);
        continue;
      }

      newFiles.push(f);
    }

    if (newFiles.length > 0) {
      setFiles((prev) => [...prev, ...newFiles]);
    }

    // Reset input value so the same file can be re-selected if removed
    event.target.value = "";
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function clearAllFiles() {
    setFiles([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleOpenFilePreview(f: File) {
    const url = URL.createObjectURL(f);
    window.open(url, "_blank", "noopener,noreferrer");
    // Free the blob once the new tab has had time to load it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // Handle sending the documents
  async function handleSendDocument(e: FormEvent) {
    e.preventDefault();
    setUploadError("");

    if (!selectedStation) {
      setUploadError("Please select a print station first.");
      return;
    }

    if (files.length === 0) {
      setUploadError("Please select at least one document to send.");
      return;
    }

    try {
      setSubmitting(true);

      let guestName: string | undefined;
      if (!user) {
        try {
          let stored = localStorage.getItem("printq_guest_name");
          if (!stored) {
            stored = `Guest-${Math.floor(1000 + Math.random() * 9000)}`;
            localStorage.setItem("printq_guest_name", stored);
          }
          guestName = stored;
        } catch {
          guestName = `Guest-${Math.floor(1000 + Math.random() * 9000)}`;
        }
      }

      // Send all files under a single print job in one queue
      const job = await createPrintJob({
        station_id: selectedStation.id,
        copies,
        color_mode: colorMode,
        paper_size: paperSize,
        double_sided: doubleSided,
        is_urgent: isUrgent,
        guest_name: guestName,
        message: noteMessage.trim() || undefined,
        files: files,
      } as any);

      // Save guest job if unauthenticated
      if (!user && job?.id) {
        try {
          const stored = localStorage.getItem("guest_job_ids");
          const ids: string[] = stored ? JSON.parse(stored) : [];
          if (!ids.includes(job.id)) ids.push(job.id);
          localStorage.setItem("guest_job_ids", JSON.stringify(ids));
        } catch (err) {
          console.error("Failed to store guest job id:", err);
        }
      }

      // Clear files
      clearAllFiles();

      // Navigate to My Print Jobs page so user can see their job in queue directly without redirecting to a separate page
      navigate("/customer/jobs");
    } catch (err: any) {
      console.error("Failed to send print job:", err);
      const message =
        err?.response?.data?.error ||
        err?.response?.data?.message ||
        "Unable to send document. Please try again.";
      setUploadError(message);
    } finally {
      setSubmitting(false);
    }
  }

  const handleSendClick = () => {
    if (searchInputRef.current) {
      searchInputRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInputRef.current.focus();
      setHighlightSearch(true);
      setTimeout(() => setHighlightSearch(false), 2000);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <CustomerNavbar onSendClick={handleSendClick} />

      <main className="flex-1 mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8 lg:px-8 w-full">
        <div className="grid gap-5 lg:gap-6 lg:grid-cols-12">
          {/* Left Side: Send Documents */}
          <div className="lg:col-span-7 space-y-4 sm:space-y-5">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                Send Documents
              </h1>
            </div>

            <section className="rounded-2xl bg-white p-4 sm:p-6 shadow-sm">
              {stationsError && (
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle size={15} className="shrink-0 text-amber-600" />
                    <span>{stationsError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={loadStations}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-2xs font-bold text-white hover:bg-amber-700 transition shrink-0"
                  >
                    <RotateCw size={12} />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              <form onSubmit={handleSendDocument} className="space-y-5">
                {/* To: Search Printing Station */}
                <div className="space-y-2">
                  <div className="flex items-center gap-3 sm:gap-4">
                    <label
                      htmlFor="station-search-input"
                      className="w-12 sm:w-14 shrink-0 text-xs sm:text-sm font-bold uppercase tracking-wider text-slate-700"
                    >
                      To:
                    </label>

                    {/* Search input with dynamic popup suggestions and right-side Saved shortcut */}
                    <div ref={searchContainerRef} className="relative flex-1 flex items-center gap-2 min-w-0">
                      <div className="relative min-w-0 flex-1">
                        <Search size={16} aria-hidden="true" className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${highlightSearch ? "text-primary-600" : "text-slate-400"}`} />
                        <input
                          id="station-search-input"
                          ref={searchInputRef}
                          type="text"
                          value={stationSearch}
                          onChange={(e) => {
                            setStationSearch(e.target.value);
                            setShowSuggestions(e.target.value.trim().length > 0);
                          }}
                          onFocus={() => {
                            if (stationSearch.trim().length > 0) {
                              setShowSuggestions(true);
                            }
                          }}
                          placeholder="Search email or name..."
                          className={`w-full rounded-xl border py-2.5 pl-10 pr-8 text-xs sm:text-sm font-medium text-slate-800 shadow-sm outline-none transition-all duration-300 ${highlightSearch
                            ? "border-primary-500 bg-primary-50/30 ring-4 ring-primary-400/50 scale-[1.01]"
                            : "border-slate-300 bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
                            }`}
                        />
                        {stationSearch && (
                          <button
                            type="button"
                            onClick={() => {
                              setStationSearch("");
                              setShowSuggestions(false);
                            }}
                            aria-label="Clear station search"
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700"
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {/* Small Saved button at the right of search bar */}
                      <Link
                        to="/customer/saved-stations"
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs font-bold text-amber-800 shadow-sm transition hover:bg-amber-100 active:scale-95"
                        title="View My Saved Stations"
                      >
                        <Bookmark size={14} className="fill-amber-600 text-amber-700" />
                        <span>Saves</span>
                        {savedStations.length > 0 && (
                          <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-2xs font-bold text-white leading-none">
                            {savedStations.length}
                          </span>
                        )}
                      </Link>

                      {/* Autocomplete suggestion popup - only shows when typing and hides immediately upon select */}
                      {showSuggestions && stationSearch.trim().length > 0 && (
                        <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5 space-y-1">
                          {loading ? (
                            <p className="p-3 text-center text-xs text-slate-500">Loading stations...</p>
                          ) : filteredStations.length === 0 ? (
                            <p className="p-3 text-center text-xs text-slate-500">
                              No station matching "{stationSearch}"
                            </p>
                          ) : (
                            filteredStations.map((st) => {
                              const isSelected = selectedStationId === st.id;
                              return (
                                <div
                                  key={st.id}
                                  onClick={() => {
                                    setSelectedStationId(st.id);
                                    setShowSuggestions(false);
                                    setStationSearch("");
                                  }}
                                  className={`flex cursor-pointer items-center justify-between rounded-lg p-2.5 text-xs transition ${isSelected
                                    ? "border border-primary-500 bg-primary-50/50 shadow-sm"
                                    : "hover:bg-slate-50"
                                    }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-xs font-bold text-white shadow-xs select-none">
                                      {st.name ? st.name.trim().charAt(0).toUpperCase() : <Printer size={13} className="text-white" />}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className={`text-xs sm:text-sm font-bold truncate ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                                        {st.name}
                                      </p>
                                      {st.owner_email && (
                                        <p className="truncate text-2xs text-primary-600 font-medium flex items-center gap-1 mt-0.5 min-w-0">
                                          <Mail size={12} className="shrink-0 text-primary-500" />
                                          <span className="truncate">{st.owner_email}</span>
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0 ml-2">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-2xs font-bold ${st.is_open
                                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                        : "border-slate-200 bg-slate-100 text-slate-500"
                                        }`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${st.is_open ? "bg-emerald-500" : "bg-slate-400"
                                          }`}
                                      />
                                      {st.is_open ? "Online" : "Offline"}
                                    </span>
                                    {isSelected && <Check size={14} className="text-primary-600 font-bold" />}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Selected Station Confirmation */}
                  {selectedStation && (
                    <div className="sm:pl-[4.25rem]">
                      <div className="relative flex items-center justify-between rounded-xl border border-primary-200 bg-primary-50/40 p-2.5 sm:p-3 shadow-sm min-w-0 gap-3">
                        {/* Highlighted Cross button on top right outer corner */}
                        <button
                          type="button"
                          onClick={() => setSelectedStationId("")}
                          className="absolute -top-2.5 -right-2.5 z-10 flex h-6 w-6 items-center justify-center rounded-full bg-rose-50 text-rose-600 border border-rose-200 shadow-sm ring-2 ring-white hover:bg-rose-500 hover:text-white hover:border-rose-500 transition active:scale-95"
                          title="Remove station"
                          aria-label="Remove station"
                        >
                          <X size={13} strokeWidth={2.5} />
                        </button>

                        {/* Left Side: Station Profile Avatar + Name & Email */}
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-xs sm:text-sm font-bold text-white shadow-sm ring-2 ring-emerald-100 select-none">
                            {selectedStation.name ? selectedStation.name.trim().charAt(0).toUpperCase() : <Printer size={14} className="text-white" />}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs sm:text-sm font-bold text-slate-900">
                              {selectedStation.name}
                            </p>
                            {selectedStation.owner_email && (
                              <p className="truncate text-2xs text-slate-500 font-medium flex items-center gap-1 mt-0.5">
                                <Mail size={11} className="shrink-0 text-slate-400" />
                                <span className="truncate">{selectedStation.owner_email}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Right Side: Save Station */}
                        <div className="shrink-0">
                          <button
                            type="button"
                            onClick={(e) => toggleSaveStation(selectedStation.id, e)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-2xs font-bold transition shadow-2xs ${savedStationIds.includes(selectedStation.id)
                              ? "bg-amber-100 text-amber-800 border border-amber-200"
                              : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
                              }`}
                            title={savedStationIds.includes(selectedStation.id) ? "Remove from saved" : "Save this station"}
                          >
                            <Bookmark
                              size={12}
                              fill={savedStationIds.includes(selectedStation.id) ? "currentColor" : "none"}
                              className={savedStationIds.includes(selectedStation.id) ? "text-amber-600" : "text-slate-400"}
                            />
                            <span>{savedStationIds.includes(selectedStation.id) ? "Saved" : "Save"}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* Attach Documents */}
                <div id="file-selection-section">
                  <div className="flex items-center justify-between mb-1.5 gap-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700">
                      Attach Documents
                    </label>
                    {files.length > 0 && (
                      <button
                        type="button"
                        onClick={clearAllFiles}
                        className="text-xs font-semibold text-red-600 hover:text-red-700 transition shrink-0"
                      >
                        Clear all
                      </button>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                    onChange={handleFileChange}
                    className="hidden"
                    id="document-upload-input"
                  />

                  {files.length === 0 ? (
                    <label
                      htmlFor="document-upload-input"
                      className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-6 text-center transition hover:border-primary-500 hover:bg-primary-50/20"
                    >
                      <Upload size={28} className="text-slate-400" />
                      <p className="mt-2 text-xs sm:text-sm font-bold text-slate-700">Click to choose document(s)</p>
                      <p className="mt-0.5 text-2xs sm:text-xs text-slate-400">PDF, DOC, DOCX, JPG, PNG (Max 20 MB per file)</p>
                    </label>
                  ) : (
                    <div className="space-y-2">
                      <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                        {files.map((singleFile, index) => (
                          <div
                            key={`${singleFile.name}-${index}`}
                            className="group flex items-center justify-between rounded-xl border border-slate-200 bg-white p-2 sm:p-2.5 transition hover:border-primary-400 hover:bg-slate-50/80 shadow-sm"
                          >
                            <button
                              type="button"
                              onClick={() => handleOpenFilePreview(singleFile)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg p-0.5 focus-visible:ring-2 focus-visible:ring-primary-500"
                            >
                              <FileFormatIcon fileName={singleFile.name} />

                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs sm:text-sm font-semibold text-slate-900 group-hover:text-primary-700 transition-colors">
                                  {singleFile.name}
                                </p>
                                <p className="text-2xs text-slate-500">
                                  {(singleFile.size / 1024 / 1024).toFixed(2)} MB
                                </p>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => removeFile(index)}
                              aria-label={`Remove ${singleFile.name}`}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 transition ml-2 shrink-0"
                              title="Remove this file"
                            >
                              <X size={15} aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Add more files button */}
                      <label
                        htmlFor="document-upload-input"
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-2.5 text-xs font-bold text-primary-700 hover:border-primary-400 hover:bg-primary-50/30 transition"
                      >
                        <Upload size={14} />
                        <span>+ Add more files</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Print Preferences (3 columns side by side on mobile and desktop) */}
                <div className="grid grid-cols-3 gap-2 sm:gap-3 text-xs">
                  <div className="min-w-0">
                    <label
                      htmlFor="job-copies-input"
                      className="block text-2xs font-bold uppercase tracking-wider text-slate-600 mb-1 truncate"
                      title="Copies"
                    >
                      Copies
                    </label>
                    {customCopies ? (
                      <div className="flex items-center gap-1">
                        <input
                          id="job-copies-input"
                          type="number"
                          min={1}
                          max={1000}
                          value={copies}
                          onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value) || 1))}
                          className="w-full rounded-xl border border-primary-500 bg-white px-2 sm:px-3 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-primary-200"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => setCustomCopies(false)}
                          className="shrink-0 rounded-lg border border-slate-200 px-2 py-2 text-2xs text-slate-600 hover:bg-slate-100"
                          title="Back to list"
                        >
                          List
                        </button>
                      </div>
                    ) : (
                      <select
                        id="job-copies-input"
                        value={copies <= 10 ? String(copies) : "custom"}
                        onChange={(e) => {
                          if (e.target.value === "custom") {
                            setCustomCopies(true);
                          } else {
                            setCopies(parseInt(e.target.value, 10));
                          }
                        }}
                        className="w-full rounded-xl border border-slate-300 bg-white px-1.5 sm:px-3 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
                      >
                        {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                          <option key={n} value={String(n)}>
                            {n}
                          </option>
                        ))}
                        <option value="custom">Custom</option>
                      </select>
                    )}
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="job-color-select"
                      className="block text-2xs font-bold uppercase tracking-wider text-slate-600 mb-1 truncate"
                      title="Color"
                    >
                      Color
                    </label>
                    <select
                      id="job-color-select"
                      value={colorMode}
                      onChange={(e) => setColorMode(e.target.value as ColorMode)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-1.5 sm:px-3 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
                    >
                      <option value="BLACK_WHITE">B&amp;W</option>
                      <option value="COLOR">Color</option>
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label
                      htmlFor="job-paper-select"
                      className="block text-2xs font-bold uppercase tracking-wider text-slate-600 mb-1 truncate"
                      title="Paper Size"
                    >
                      Paper Size
                    </label>
                    <select
                      id="job-paper-select"
                      value={paperSize}
                      onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-1.5 sm:px-3 py-2 sm:py-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
                    >
                      <option value="A4">A4</option>
                      <option value="A3">A3</option>
                      <option value="A5">A5</option>
                      <option value="LETTER">Letter</option>
                      <option value="LEGAL">Legal</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    aria-pressed={doubleSided}
                    onClick={() => setDoubleSided((v) => !v)}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs sm:text-sm font-medium text-slate-700"
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                        doubleSided ? "border-primary-600" : "border-slate-400"
                      }`}
                    >
                      {doubleSided && <span className="h-2 w-2 rounded-full bg-primary-600" />}
                    </span>
                    <span>Double-sided</span>
                  </button>

                  <button
                    type="button"
                    aria-pressed={isUrgent}
                    onClick={() => setIsUrgent((v) => !v)}
                    className={`flex w-full cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-medium transition ${
                      isUrgent
                        ? "border-red-300 bg-red-50 text-red-700"
                        : "border-slate-200 bg-slate-50 text-slate-700"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                        isUrgent ? "border-red-600" : "border-slate-400"
                      }`}
                    >
                      {isUrgent && <span className="h-2 w-2 rounded-full bg-red-600" />}
                    </span>
                    <span>Urgent</span>
                  </button>
                </div>

                <div>
                  <label
                    htmlFor="job-note-message"
                    className="block text-2xs font-bold uppercase tracking-wider text-slate-600 mb-1"
                  >
                    Message (Optional)
                  </label>
                  <textarea
                    id="job-note-message"
                    rows={3}
                    value={noteMessage}
                    onChange={(e) => setNoteMessage(e.target.value)}
                    placeholder="Add any print instructions..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-800 focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-200"
                  />
                </div>

                {/* Error message */}
                {uploadError && (
                  <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    <AlertCircle size={15} className="shrink-0" />
                    <span>{uploadError}</span>
                  </div>
                )}

                {/* 3. Send Document Button */}
                <button
                  type="submit"
                  disabled={submitting || files.length === 0 || !selectedStation}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-600 px-5 py-3.5 text-sm font-bold text-white shadow-md shadow-primary-200 transition hover:bg-primary-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload size={18} />
                  <span>
                    {submitting
                      ? `Sending ${files.length} document${files.length > 1 ? "s" : ""}...`
                      : files.length > 1
                        ? `Send ${files.length} Documents`
                        : "Send Document"}
                  </span>
                </button>
              </form>
            </section>
          </div>

          {/* Right Side: Saved Stations & My Jobs Quick Access */}
          <div className="lg:col-span-5 space-y-5 lg:space-y-6">
            {/* Saved Stations List Section - Hidden on mobile, shown on desktop (lg:block) */}
            <section id="saved-stations-section" className="hidden lg:block rounded-2xl bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                    <Bookmark size={17} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">My Saved Stations</h3>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                    {savedStations.length} saved
                  </span>
                  <Link
                    to="/customer/saved-stations"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                  >
                    <span>View all</span>
                    <ExternalLink size={12} />
                  </Link>
                </div>
              </div>

              <div className="mt-4">
                {savedStations.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
                    <Bookmark size={24} className="mx-auto text-slate-300" />
                    <p className="mt-2 text-xs font-semibold text-slate-700">No saved stations yet</p>
                    <p className="text-slate-400 text-[11px] mt-0.5">Search and click "Save" on any station to pin it here</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {savedStations.map((st) => {
                      const isSelected = selectedStationId === st.id;
                      return (
                        <div
                          key={st.id}
                          onClick={() => {
                            setSelectedStationId(st.id);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className={`group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-3.5 transition ${isSelected
                            ? "border-primary-500 bg-primary-50/50 ring-2 ring-primary-500/20 shadow-sm"
                            : "border-slate-200 bg-white hover:border-primary-200 hover:bg-slate-50"
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
                              <User size={15} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className={`truncate text-xs sm:text-sm font-bold ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                                {st.name}
                              </p>
                              {st.owner_email && (
                                <p className="truncate text-2xs text-primary-600 font-medium flex items-center gap-1 mt-0.5 min-w-0">
                                  <Mail size={12} className="shrink-0 text-primary-500" />
                                  <span className="truncate">{st.owner_email}</span>
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isSelected ? (
                              <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary-600 text-white">
                                <Check size={12} />
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={(e) => toggleSaveStation(st.id, e)}
                                className="text-slate-300 hover:text-red-500 p-1"
                                title="Remove from saved stations"
                              >
                                <X size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>

            {/* My Print Jobs Quick Card */}
            <section className="rounded-2xl bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                    <FileText size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">My Print Jobs</h3>
                    <p className="text-xs text-slate-500">View all documents</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate("/customer/jobs")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-primary-700 transition"
                >
                  <span>Open</span>
                  <ExternalLink size={13} />
                </button>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 text-center text-xs text-slate-500 sm:flex-row sm:px-6 sm:text-left lg:px-8">
          <div className="flex items-center gap-2 font-bold text-slate-800">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-primary-600 text-white">
              <Printer size={13} />
            </span>
            <span className="text-sm">PrintQ</span>
          </div>

          <p>© {new Date().getFullYear()} PrintQ. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}
