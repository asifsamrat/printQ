import { useEffect, useMemo, useState, useRef, type ChangeEvent, type FormEvent } from "react";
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
  File,
  Image as ImageIcon,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { getStations } from "../../api/stationApi";
import { createPrintJob } from "../../api/printJobApi";
import CustomerNavbar from "../../components/layout/CustomerNavbar";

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
  const [highlightSearch, setHighlightSearch] = useState(false);

  // Stations & Search
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [stationSearch, setStationSearch] = useState("");
  const [selectedStationId, setSelectedStationId] = useState<string>(() => {
    return searchParams.get("selectedStation") || "";
  });
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(true);

  // Embedded File Selection & Options (Supports Multiple Files)
  const [files, setFiles] = useState<File[]>([]);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("BLACK_WHITE");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [doubleSided, setDoubleSided] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // Saved Stations List
  const [savedStationIds, setSavedStationIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem("saved_station_ids");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  const toggleSaveStation = (stationId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSavedStationIds((prev) => {
      let updated: string[];
      if (prev.includes(stationId)) {
        updated = prev.filter((id) => id !== stationId);
      } else {
        updated = [...prev, stationId];
      }
      localStorage.setItem("saved_station_ids", JSON.stringify(updated));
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

  useEffect(() => {
    async function loadStations() {
      try {
        setLoading(true);
        const data = await getStations();
        setStations(data);
      } catch (err) {
        console.error("Failed to load stations:", err);
      } finally {
        setLoading(false);
      }
    }

    loadStations();
  }, []);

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
  }

  // File extension icon helper
  function getFileIcon(fileName: string) {
    const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
    if (ext === ".pdf") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-red-200 bg-red-50 text-red-600 shadow-xs">
          <FileText size={16} />
          <span className="absolute -bottom-1 -right-1 rounded bg-red-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            pdf
          </span>
        </span>
      );
    }
    if (ext === ".doc" || ext === ".docx") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-600 shadow-xs">
          <FileText size={16} />
          <span className="absolute -bottom-1 -right-1 rounded bg-blue-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            doc
          </span>
        </span>
      );
    }
    if (ext === ".jpg" || ext === ".jpeg" || ext === ".png") {
      return (
        <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-xs">
          <ImageIcon size={15} />
          <span className="absolute -bottom-1 -right-1 rounded bg-emerald-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
            img
          </span>
        </span>
      );
    }
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500">
        <File size={16} />
      </span>
    );
  }

  // Handle sending the documents
  async function handleSendDocument(e: FormEvent) {
    e.preventDefault();
    setUploadError("");

    if (!selectedStation) {
      setUploadError("Please select a print station first.");
      return;
    }

    if (!selectedStation.is_open) {
      setUploadError("Selected station is currently closed.");
      return;
    }

    if (files.length === 0) {
      setUploadError("Please select at least one document to send.");
      return;
    }

    try {
      setSubmitting(true);

      // Send all files under a single print job in one queue
      const job = await createPrintJob({
        station_id: selectedStation.id,
        copies,
        color_mode: colorMode,
        paper_size: paperSize,
        double_sided: doubleSided,
        files: files,
      });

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
    <div className="min-h-screen flex flex-col bg-slate-50">
      <CustomerNavbar onSendClick={handleSendClick} />

      <main className="flex-1 mx-auto max-w-7xl px-3 py-4 sm:px-6 sm:py-8 lg:px-8 w-full">
        <div className="grid gap-5 lg:gap-6 lg:grid-cols-12">
          {/* Left Side: Search Station & Select -> Select Document -> Send */}
          <div className="lg:col-span-7 space-y-5 lg:space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                  <Printer size={24} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Send Document to Station</h2>
                  <p className="text-xs text-slate-500">Search, select and send</p>
                </div>
              </div>

              <form onSubmit={handleSendDocument} className="mt-5 space-y-5">
                {/* 1. Search & Select Station */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    1. Search & Select Station
                  </label>

                  {/* Search input with dynamic popup suggestions and right-side Saved shortcut */}
                  <div className="relative mb-2 flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Search size={16} className={`absolute left-3.5 top-1/2 -translate-y-1/2 transition-colors ${highlightSearch ? "text-primary-600" : "text-slate-400"}`} />
                      <input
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
                        placeholder="Search station..."
                        className={`w-full rounded-xl border py-2.5 pl-10 pr-8 text-xs font-medium text-slate-800 shadow-sm outline-none transition-all duration-300 ${highlightSearch
                          ? "border-primary-500 bg-primary-50/30 ring-4 ring-primary-400/50 scale-[1.01]"
                          : "border-slate-300 bg-white focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
                          }`}
                      />
                      {stationSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setStationSearch("");
                            setShowSuggestions(false);
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {/* Small Saved button at the right of search bar */}
                    <Link
                      to="/customer/saved-stations"
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-2.5 text-xs font-bold text-amber-800 shadow-sm transition hover:bg-amber-100 active:scale-95"
                      title="View My Saved Stations"
                    >
                      <Bookmark size={14} className="fill-amber-600 text-amber-700" />
                      <span>Saves</span>
                      {savedStations.length > 0 && (
                        <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-600 px-1 text-[10px] font-bold text-white">
                          {savedStations.length}
                        </span>
                      )}
                    </Link>

                    {/* Autocomplete suggestion popup - only shows when typing and hides immediately upon select */}
                    {showSuggestions && stationSearch.trim().length > 0 && (
                      <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5 space-y-1">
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
                                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
                                    <User size={15} />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <p className={`font-bold truncate ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                                      {st.name}
                                    </p>
                                    {st.owner_email && (
                                      <p className="truncate text-[11px] text-primary-600 font-medium flex items-center gap-1 mt-0.5">
                                        <Mail size={12} className="shrink-0 text-primary-500" />
                                        <span>{st.owner_email}</span>
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0 ml-3">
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
                  <div className="rounded-xl border border-primary-100 bg-primary-50/40 p-3.5 text-xs text-slate-700">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-primary-800">Target Station:</span>
                      <button
                        type="button"
                        onClick={(e) => toggleSaveStation(selectedStation.id, e)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${savedStationIds.includes(selectedStation.id)
                          ? "bg-amber-100 text-amber-800"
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
                    <div className="mt-2 flex items-center gap-2">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary-100 text-primary-700">
                        <User size={15} />
                      </div>
                      <p className="font-bold text-slate-900 truncate">{selectedStation.name}</p>
                    </div>
                    {selectedStation.owner_email && (
                      <p className="mt-1 flex items-center gap-1.5 pl-9 text-[11px] font-medium text-primary-700">
                        <Mail size={12} className="shrink-0 text-primary-600" />
                        <span>{selectedStation.owner_email}</span>
                      </p>
                    )}
                  </div>
                )}

                {/* 2. Select Document(s) */}
                <div id="file-selection-section">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      2. Select Document(s) to Send {files.length > 0 && `(${files.length} selected)`}
                    </label>
                    {files.length > 0 && (
                      <button
                        type="button"
                        onClick={clearAllFiles}
                        className="text-[11px] font-semibold text-red-600 hover:text-red-700 transition"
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
                      <p className="mt-2 text-xs font-bold text-slate-700">Click to choose document(s)</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">PDF, DOC, DOCX, JPG, PNG (Select multiple files at once)</p>
                    </label>
                  ) : (
                    <div className="space-y-2">
                      <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                        {files.map((singleFile, index) => (
                          <div
                            key={`${singleFile.name}-${index}`}
                            onClick={() => handleOpenFilePreview(singleFile)}
                            className="group flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3 transition hover:border-primary-400 hover:bg-slate-50/80 shadow-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {/* File format icon */}
                              {getFileIcon(singleFile.name)}

                              <div className="min-w-0 flex-1">
                                <p className="truncate text-xs font-semibold text-slate-900 group-hover:text-primary-700 transition-colors">
                                  {singleFile.name}
                                </p>
                                <p className="text-[10px] text-slate-400">
                                  {(singleFile.size / 1024 / 1024).toFixed(2)} MB
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeFile(index);
                              }}
                              className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 transition ml-2 shrink-0"
                              title="Remove this file"
                            >
                              <X size={15} />
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Add more files button */}
                      <label
                        htmlFor="document-upload-input"
                        className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-white py-2 text-xs font-semibold text-primary-700 hover:border-primary-400 hover:bg-primary-50/30 transition"
                      >
                        <Upload size={14} />
                        <span>+ Add more files</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Print Preferences (Copies, Color, Double Sided) */}
                <div className="grid grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Copies</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-full rounded-lg border border-slate-300 p-2 font-medium text-slate-800 outline-none focus:border-primary-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Color Mode</label>
                    <select
                      value={colorMode}
                      onChange={(e) => setColorMode(e.target.value as ColorMode)}
                      className="w-full rounded-lg border border-slate-300 p-2 font-medium text-slate-800 outline-none focus:border-primary-500"
                    >
                      <option value="BLACK_WHITE">B&W</option>
                      <option value="COLOR">Color</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Paper Size</label>
                    <select
                      value={paperSize}
                      onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                      className="w-full rounded-lg border border-slate-300 p-2 font-medium text-slate-800 outline-none focus:border-primary-500"
                    >
                      <option value="A4">A4</option>
                      <option value="A3">A3</option>
                      <option value="LETTER">Letter</option>
                      <option value="LEGAL">Legal</option>
                    </select>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={doubleSided}
                    onChange={(e) => setDoubleSided(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>Double-sided printing (duplex)</span>
                </label>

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
            <section id="saved-stations-section" className="hidden lg:block rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                    <Bookmark size={17} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">My Saved Stations</h3>
                    <p className="text-xs text-slate-500">Click to automatically select and send</p>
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
                              <p className={`truncate text-xs font-bold ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                                {st.name}
                              </p>
                              {st.owner_email && (
                                <p className="truncate text-[11px] text-primary-600 font-medium flex items-center gap-1 mt-0.5">
                                  <Mail size={12} className="shrink-0 text-primary-500" />
                                  <span>{st.owner_email}</span>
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
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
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
