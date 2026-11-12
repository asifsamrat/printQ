import { useEffect, useMemo, useState, useCallback, useRef, type ChangeEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  Printer,
  FileText,
  Upload,
  Search,
  MapPin,
  Check,
  X,
  AlertCircle,
  Bookmark,
  MoreVertical,
  RotateCw,
  Trash2,
  ExternalLink,
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import { getStations } from "../../api/stationApi";
import { getMyPrintJobs, getPrintJob, createPrintJob, deletePrintJob } from "../../api/printJobApi";
import CustomerNavbar from "../../components/layout/CustomerNavbar";

import type { PrintStation } from "../../types/station";
import type { PrintJobTracking } from "../../types/printJobTracking";
import type { ColorMode, PaperSize } from "../../types/printJob";
import { usePrintQWebSocket, type WebSocketEvent } from "../../hooks/usePrintQWebSocket";

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const ALLOWED_EXTENSIONS = [".pdf", ".doc", ".docx", ".jpg", ".jpeg", ".png"];

export default function CustomerDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [highlightSearch, setHighlightSearch] = useState(false);

  // Stations & Search
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [stationSearch, setStationSearch] = useState("");
  const [selectedStationId, setSelectedStationId] = useState<string>("");
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [loading, setLoading] = useState(true);

  // Embedded File Selection & Options
  const [file, setFile] = useState<File | null>(null);
  const [copies, setCopies] = useState(1);
  const [colorMode, setColorMode] = useState<ColorMode>("BLACK_WHITE");
  const [paperSize, setPaperSize] = useState<PaperSize>("A4");
  const [doubleSided, setDoubleSided] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState("");

  // Sent Jobs List for the right panel
  const [userJobs, setUserJobs] = useState<PrintJobTracking[]>([]);
  const [openMenuJobId, setOpenMenuJobId] = useState<string | null>(null);
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null);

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

  // Filter stations based on search query
  const filteredStations = useMemo(() => {
    if (!stationSearch.trim()) return stations;
    const term = stationSearch.toLowerCase();
    return stations.filter(
      (st) =>
        st.name.toLowerCase().includes(term) ||
        st.address.toLowerCase().includes(term) ||
        (st.description && st.description.toLowerCase().includes(term))
    );
  }, [stations, stationSearch]);

  // Selected station object
  const selectedStation = useMemo(() => {
    return stations.find((s) => s.id === selectedStationId) || null;
  }, [stations, selectedStationId]);

  // Automatically select first open station if available
  useEffect(() => {
    if (stations.length > 0 && !selectedStationId) {
      const openStation = stations.find((s) => s.is_open);
      setSelectedStationId(openStation ? openStation.id : stations[0].id);
    }
  }, [stations, selectedStationId]);

  // Load user or guest submitted jobs
  const loadActiveJob = useCallback(async () => {
    try {
      if (user) {
        const res = await getMyPrintJobs(15, 0);
        const jobs = res.jobs || [];
        setUserJobs(jobs);
      } else {
        const stored = localStorage.getItem("guest_job_ids");
        if (stored) {
          const ids = JSON.parse(stored) as string[];
          if (Array.isArray(ids) && ids.length > 0) {
            const fetchedList: PrintJobTracking[] = [];
            for (const id of ids.slice(-5).reverse()) {
              try {
                const data = await getPrintJob(id);
                fetchedList.push(data);
              } catch (e) {
                console.error("Failed to load guest job:", e);
              }
            }
            setUserJobs(fetchedList);
          }
        }
      }
    } catch (err) {
      console.error("Failed to load active job data:", err);
    }
  }, [user]);

  // Load Stations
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
    loadActiveJob();
  }, [loadActiveJob]);

  // WebSocket Live Updates
  const handleWebSocketEvent = useCallback(
    (event: WebSocketEvent) => {
      if (
        event.type === "JOB_CALLED" ||
        event.type === "JOB_PRINTING" ||
        event.type === "JOB_COMPLETED" ||
        event.type === "CUSTOMER_ABSENT" ||
        event.type === "WAITING_CALLED" ||
        event.type === "QUEUE_UPDATED"
      ) {
        loadActiveJob();
      }
    },
    [loadActiveJob]
  );

  usePrintQWebSocket({
    onEvent: handleWebSocketEvent,
    enabled: !!user,
  });

  // Handle file choosing
  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0];
    if (!selectedFile) return;

    setUploadError("");
    const extension = selectedFile.name
      .slice(selectedFile.name.lastIndexOf("."))
      .toLowerCase();

    if (!ALLOWED_EXTENSIONS.includes(extension)) {
      setUploadError("Unsupported file type. Select PDF, DOC, DOCX, JPG, or PNG.");
      event.target.value = "";
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setUploadError("File size must not exceed 20 MB.");
      event.target.value = "";
      return;
    }

    setFile(selectedFile);
  }

  function removeFile() {
    setFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  // Handle sending the document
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

    if (!file) {
      setUploadError("Please select a document to send.");
      return;
    }

    try {
      setSubmitting(true);
      const job = await createPrintJob({
        station_id: selectedStation.id,
        copies,
        color_mode: colorMode,
        paper_size: paperSize,
        double_sided: doubleSided,
        file,
      });

      // Save guest job if unauthenticated
      if (!user && job?.id) {
        try {
          const stored = localStorage.getItem("guest_job_ids");
          const ids = stored ? JSON.parse(stored) : [];
          if (!ids.includes(job.id)) {
            ids.push(job.id);
            localStorage.setItem("guest_job_ids", JSON.stringify(ids));
          }
        } catch (err) {
          console.error("Failed to store guest job id:", err);
        }
      }

      // Reset file and reload sent documents list
      removeFile();
      await loadActiveJob();

      // Navigate to tracking ticket details
      navigate(`/customer/jobs/${job.id}`);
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

  const handleResendJob = (job: PrintJobTracking) => {
    setSelectedStationId(job.station_id);
    setCopies(job.copies || 1);
    setColorMode(job.color_mode || "BLACK_WHITE");
    setPaperSize(job.paper_size || "A4");
    setDoubleSided(Boolean(job.double_sided));
    setOpenMenuJobId(null);

    // Scroll to send form and focus
    handleSendClick();
  };

  const handleDeleteJob = async (jobId: string) => {
    try {
      setDeletingJobId(jobId);
      await deletePrintJob(jobId);

      // Clean up local guest storage if unauthenticated
      if (!user) {
        try {
          const stored = localStorage.getItem("guest_job_ids");
          if (stored) {
            const ids = (JSON.parse(stored) as string[]).filter((id) => id !== jobId);
            localStorage.setItem("guest_job_ids", JSON.stringify(ids));
          }
        } catch (e) {
          console.error("Failed to update guest storage after delete:", e);
        }
      }

      // Update UI state
      setUserJobs((prev) => prev.filter((j) => j.id !== jobId));
      setOpenMenuJobId(null);
    } catch (err) {
      console.error("Failed to delete print job:", err);
      // Fallback optimistic removal for guest session if 404 or cleared
      setUserJobs((prev) => prev.filter((j) => j.id !== jobId));
      setOpenMenuJobId(null);
    } finally {
      setDeletingJobId(null);
    }
  };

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
          <div className="lg:col-span-6 space-y-5 lg:space-y-6">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                  <Printer size={24} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Send Document to Station</h2>
                  <p className="text-xs text-slate-500">Search & select a station, attach your document, and print</p>
                </div>
              </div>

              <form onSubmit={handleSendDocument} className="mt-5 space-y-5">
                {/* 1. Search & Select Station */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    1. Search & Select Station
                  </label>

                  {/* Search input with dynamic popup suggestions */}
                  <div className="relative mb-2">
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
                      placeholder="Type to search and select station..."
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
                                <div className="min-w-0 flex-1">
                                  <p className={`font-bold truncate ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                                    {st.name}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                    <MapPin size={11} className="shrink-0 text-slate-400" />
                                    <span>{st.address}</span>
                                  </p>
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
                    <p className="mt-1 font-bold text-slate-900">{selectedStation.name}</p>
                    <p className="text-slate-500 text-[11px]">{selectedStation.address}</p>
                  </div>
                )}

                {/* 2. Select Document */}
                <div>
                  <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    2. Select Document to Send
                  </label>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                    onChange={handleFileChange}
                    className="hidden"
                    id="document-upload-input"
                  />

                  {!file ? (
                    <label
                      htmlFor="document-upload-input"
                      className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/60 p-6 text-center transition hover:border-primary-500 hover:bg-primary-50/20"
                    >
                      <Upload size={28} className="text-slate-400" />
                      <p className="mt-2 text-xs font-bold text-slate-700">Click to choose document</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">PDF, DOC, DOCX, JPG, PNG (Max 20 MB)</p>
                    </label>
                  ) : (
                    <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                          <FileText size={18} />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{file.name}</p>
                          <p className="text-[11px] text-slate-500">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={removeFile}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-100 hover:text-slate-700"
                        title="Remove file"
                      >
                        <X size={16} />
                      </button>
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
                  disabled={submitting || !file || !selectedStation}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary-600 px-5 py-3.5 text-sm font-bold text-white shadow-md shadow-primary-200 transition hover:bg-primary-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Upload size={18} />
                  <span>{submitting ? "Sending document..." : "Send Document & Get Queue"}</span>
                </button>
              </form>
            </section>
          </div>

          {/* Right Side: Sends File Queue Number + Currently in Process */}
          <div className="lg:col-span-6 space-y-4">
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Sent Files & Queue</h2>
                  <p className="text-xs text-slate-500">Live queue numbers & processing status</p>
                </div>
              </div>

              {/* List of Sent Files */}
              <div className="mt-5 space-y-3.5">
                {userJobs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center">
                    <FileText size={40} className="mx-auto text-slate-300" />
                    <p className="mt-3 text-sm font-semibold text-slate-700">No documents sent yet</p>
                  </div>
                ) : (
                  userJobs.map((job, idx) => {
                    const isQueueActive =
                      job.status === "QUEUED" ||
                      job.status === "CALLED" ||
                      job.status === "PRINTING" ||
                      job.status === "OWNER_ABSENT";

                    const fileName = job.file_name || `Document #${idx + 1}`;

                    return (
                      <div
                        key={job.id}
                        onClick={() => navigate(`/customer/jobs/${job.id}`)}
                        className={`group cursor-pointer rounded-xl border p-3.5 sm:p-4 transition hover:border-primary-400 hover:shadow-md ${isQueueActive
                          ? "border-blue-200 bg-blue-50/40 shadow-sm"
                          : "border-slate-100 bg-white hover:bg-slate-50"
                          }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                          {/* File info and station receiver */}
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary-100 text-xs font-black text-primary-800">
                                {idx + 1}
                              </span>
                              <p className="truncate text-base font-bold text-slate-900 group-hover:text-primary-700 transition-colors" title={fileName}>
                                {fileName}
                              </p>
                            </div>

                            {/* Station received under the document name */}
                            <p className="mt-1 text-sm text-slate-700 flex items-center gap-1 font-semibold">
                              <span className="truncate text-primary-700 font-bold">{job.station_name}</span>
                            </p>

                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-slate-600">
                              <span>{job.copies} copy</span>
                              <span>•</span>
                              <span>{job.color_mode}</span>
                              <span>•</span>
                              <span>{job.paper_size}</span>
                            </div>
                          </div>

                          {/* Queue and Processed Status + Three-dots Action Menu */}
                          <div className="flex items-center justify-between sm:justify-end gap-2.5 sm:gap-3.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                            {/* Queue number */}
                            <div>
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Queue Number
                              </div>
                              <div className="text-xl font-bold text-slate-900">
                                {job.waiting_number ? (
                                  <span className="text-amber-600">W#{job.waiting_number}</span>
                                ) : job.serial_number ? (
                                  <span className="text-primary-600">#{job.serial_number}</span>
                                ) : (
                                  "—"
                                )}
                              </div>
                            </div>

                            {/* Process Queue / Finished Until */}
                            <div className="border-l border-slate-200 pl-2.5 text-left">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Finished Until
                              </div>
                              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1 mt-0.5">
                                {job.last_finished_serial && job.last_finished_serial > 0 ? (
                                  <span className="text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 font-semibold">
                                    Serial #{job.last_finished_serial}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs font-normal">None yet</span>
                                )}
                              </div>
                            </div>

                            {/* Three dots menu for Resend or Delete */}
                            <div className="relative border-l border-slate-200 pl-2">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuJobId(openMenuJobId === job.id ? null : job.id);
                                }}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                                title="More actions"
                              >
                                <MoreVertical size={16} />
                              </button>

                              {openMenuJobId === job.id && (
                                <>
                                  <div
                                    className="fixed inset-0 z-30"
                                    onClick={() => setOpenMenuJobId(null)}
                                  />
                                  <div className="absolute right-0 top-full z-40 mt-1 w-36 rounded-xl border border-slate-200 bg-white p-1 shadow-lg ring-1 ring-black/5 text-left">
                                    <button
                                      type="button"
                                      onClick={() => handleResendJob(job)}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                                    >
                                      <RotateCw size={13} className="text-primary-600" />
                                      <span>Resend</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => navigate(`/customer/jobs/${job.id}`)}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition"
                                    >
                                      <ExternalLink size={13} className="text-blue-600" />
                                      <span>Details</span>
                                    </button>

                                    <div className="my-1 border-t border-slate-100" />

                                    <button
                                      type="button"
                                      disabled={deletingJobId === job.id}
                                      onClick={() => handleDeleteJob(job.id)}
                                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 transition disabled:opacity-50"
                                    >
                                      <Trash2 size={13} />
                                      <span>{deletingJobId === job.id ? "Deleting..." : "Delete"}</span>
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Saved Stations List Section: Added below Sent files and queue */}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                    <Bookmark size={17} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Your Saved Stations</h3>
                    <p className="text-xs text-slate-500">Click to automatically select and send</p>
                  </div>
                </div>

                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">
                  {savedStations.length} saved
                </span>
              </div>

              <div className="mt-4">
                {savedStations.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
                    <Bookmark size={24} className="mx-auto text-slate-300" />
                    <p className="mt-2 text-xs font-semibold text-slate-700">No saved stations yet</p>
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {savedStations.map((st) => {
                      const isSelected = selectedStationId === st.id;
                      return (
                        <div
                          key={st.id}
                          onClick={() => {
                            setSelectedStationId(st.id);
                            // Smooth scroll into view of the send form on mobile
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                          className={`group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border p-3 transition ${isSelected
                            ? "border-primary-500 bg-primary-50/50 ring-2 ring-primary-500/20 shadow-sm"
                            : "border-slate-200 bg-white hover:border-primary-200 hover:bg-slate-50"
                            }`}
                        >
                          <div className="min-w-0 flex-1">
                            <p className={`truncate text-xs font-bold ${isSelected ? "text-primary-700" : "text-slate-900"}`}>
                              {st.name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <MapPin size={11} className="shrink-0 text-slate-400" />
                              <span>{st.address}</span>
                            </p>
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
                                className="text-slate-300 hover:text-red-500 p-0.5"
                                title="Remove from saved stations"
                              >
                                <X size={13} />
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
