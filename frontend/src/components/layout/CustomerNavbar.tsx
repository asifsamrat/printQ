import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Printer,
  UploadCloud,
  FileText,
  Bookmark,
  LogOut,
  ArrowRightLeft,
  ChevronDown,
  Menu,
  X,
  Mail,
  Settings,
  User as UserIcon,
  Check,
  Loader2,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

interface Props {
  onSendClick?: () => void;
}

export default function CustomerNavbar({ onSendClick }: Props) {
  const { user, logout, updateProfile } = useAuth();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);

  // Settings Modal State
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState<"CUSTOMER" | "OPERATOR">("CUSTOMER");
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [settingsError, setSettingsError] = useState("");

  const handleOpenSettings = () => {
    if (user) {
      setEditName(user.name);
      setEditRole(user.role === "OPERATOR" ? "OPERATOR" : "CUSTOMER");
      setSettingsSuccess(false);
      setSettingsError("");
    }
    setDropdownOpen(false);
    setMobileMenuOpen(false);
    setSettingsModalOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      setSettingsError("Name cannot be empty");
      return;
    }
    try {
      setSavingSettings(true);
      setSettingsError("");
      await updateProfile({
        name: editName.trim(),
        role: editRole,
      });
      setSettingsSuccess(true);
      setTimeout(() => {
        setSettingsModalOpen(false);
        setSettingsSuccess(false);
        // If switched to operator role from settings, redirect to operator
        if (editRole === "OPERATOR" && user?.role !== "OPERATOR") {
          navigate("/operator");
        }
      }, 700);
    } catch (err: any) {
      console.error("Failed to update profile settings:", err);
      setSettingsError(err?.response?.data?.error || "Failed to update profile");
    } finally {
      setSavingSettings(false);
    }
  };

  // Close desktop dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
      if (
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(event.target as Node)
      ) {
        setMobileMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  async function handleSwitchToStation() {
    try {
      setSwitching(true);
      navigate("/operator");
    } finally {
      setSwitching(false);
      setDropdownOpen(false);
      setMobileMenuOpen(false);
    }
  }

  // Generate avatar initial or image fallback
  const initial = user?.name ? user.name.charAt(0).toUpperCase() : "U";

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm relative">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Brand / Logo */}
        <Link
          to="/customer"
          className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-primary-700"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-600 text-white shadow-sm shadow-primary-200">
            <Printer size={22} />
          </div>
          <span>PrintQ</span>
        </Link>

        {/* Right Nav Action Bar */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Always visible: Send File Button (stays outside burger menu) */}
          {onSendClick ? (
            <button
              onClick={onSendClick}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-1"
            >
              <UploadCloud size={16} />
              <span>Send File</span>
            </button>
          ) : (
            <Link
              to="/customer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary-600 px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500 focus:ring-offset-1"
            >
              <UploadCloud size={16} />
              <span>Send File</span>
            </Link>
          )}

          {/* If NOT logged in: Show Sign-Up Button */}
          {!user ? (
            <div className="flex items-center gap-1 sm:gap-2">
              <Link
                to="/register"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:px-3.5 sm:py-2 text-xs sm:text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
              >
                Sign Up
              </Link>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 text-xs sm:text-sm font-medium text-slate-600 transition hover:text-primary-700"
              >
                Log In
              </Link>
            </div>
          ) : (
            /* When LOGGED IN */
            <>
              {/* DESKTOP (sm+): My Jobs Button & Profile Avatar */}
              <div className="hidden sm:flex sm:items-center sm:gap-3">
                <Link
                  to="/customer/jobs"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <FileText size={16} className="text-slate-500" />
                  <span>My Jobs</span>
                </Link>

                {/* Avatar Icon with Dropdown Menu */}
                <div className="relative" ref={dropdownRef}>
                  <button
                    type="button"
                    onClick={() => setDropdownOpen((prev) => !prev)}
                    className="flex items-center gap-1.5 rounded-full p-1 transition hover:ring-2 hover:ring-primary-500/20 focus:outline-none"
                    aria-expanded={dropdownOpen}
                    aria-label="User profile menu"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-tr from-primary-700 to-emerald-500 font-bold text-white shadow-sm">
                      {initial}
                    </div>
                    <ChevronDown size={14} className="text-slate-500" />
                  </button>

                  {/* Desktop Dropdown popup */}
                  {dropdownOpen && (
                    <div className="absolute right-0 mt-2 w-64 origin-top-right rounded-2xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-100 z-50">
                      {/* Profile + Name & Mail below */}
                      <div className="flex items-center gap-2.5 border-b border-slate-100 px-3 py-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-primary-700 to-emerald-500 text-sm font-bold text-white shadow-sm">
                          {initial}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-slate-900 truncate">
                            {user.name}
                          </p>
                          <p className="flex items-center gap-1 text-xs text-slate-500 truncate mt-0.5">
                            <Mail size={12} className="shrink-0 text-slate-400" />
                            <span className="truncate">{user.email}</span>
                          </p>
                        </div>
                      </div>

                      <div className="py-1">
                        {/* 1. My Jobs */}
                        <Link
                          to="/customer/jobs"
                          onClick={() => setDropdownOpen(false)}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition"
                        >
                          <FileText size={16} className="text-slate-400" />
                          <span>My Jobs</span>
                        </Link>

                        {/* 2. Saved Stations */}
                        <Link
                          to="/customer/saved-stations"
                          onClick={() => setDropdownOpen(false)}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition"
                        >
                          <Bookmark size={16} className="text-amber-500" />
                          <span>Saved Stations</span>
                        </Link>

                        {/* 3. Switching mode */}
                        <button
                          onClick={handleSwitchToStation}
                          disabled={switching}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50 transition"
                        >
                          <ArrowRightLeft size={16} className="text-emerald-600 shrink-0" />
                          <span>{switching ? "Switching..." : "Switch to Station"}</span>
                        </button>

                        {/* 4. Settings */}
                        <button
                          type="button"
                          onClick={handleOpenSettings}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition"
                        >
                          <Settings size={16} className="text-slate-400" />
                          <span>Settings</span>
                        </button>
                      </div>

                      {/* 5. Logout */}
                      <div className="border-t border-slate-100 pt-1">
                        <button
                          onClick={() => {
                            setDropdownOpen(false);
                            logout();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-red-600 hover:bg-red-50 transition"
                        >
                          <LogOut size={16} />
                          <span>Sign Out</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* MOBILE ONLY (sm:hidden): Right side Burger Menu button */}
              <div className="relative sm:hidden" ref={mobileMenuRef}>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen((prev) => !prev)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 focus:outline-none"
                  aria-expanded={mobileMenuOpen}
                  aria-label="Toggle mobile navigation menu"
                >
                  {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
                </button>

                {/* Mobile Dropdown Menu Drawer: opens flush right under navbar bottom border */}
                {mobileMenuOpen && (
                  <div className="absolute top-full right-0 w-72 rounded-bl-2xl border-b border-l border-slate-200/90 bg-white p-3 shadow-2xl animate-in fade-in slide-in-from-top-1 duration-150 z-50">
                    {/* User Profile Info Header: Profile + Name & Mail below (Customer text removed) */}
                    <div className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-primary-700 to-emerald-500 text-sm font-bold text-white shadow-sm">
                        {initial}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {user.name}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-slate-500 truncate mt-0.5">
                          <Mail size={12} className="shrink-0 text-slate-400" />
                          <span className="truncate">{user.email}</span>
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1 py-2">
                      {/* 1. My Jobs */}
                      <Link
                        to="/customer/jobs"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 shrink-0">
                          <FileText size={16} />
                        </div>
                        <span className="font-semibold text-slate-900">My Jobs</span>
                      </Link>

                      {/* 2. Saved Stations */}
                      <Link
                        to="/customer/saved-stations"
                        onClick={() => setMobileMenuOpen(false)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 transition"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600 shrink-0">
                          <Bookmark size={16} />
                        </div>
                        <span className="font-semibold text-slate-900">Saved Stations</span>
                      </Link>

                      {/* 3. Switching mode */}
                      <button
                        onClick={handleSwitchToStation}
                        disabled={switching}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50 transition"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
                          <ArrowRightLeft size={16} />
                        </div>
                        <span className="font-semibold">{switching ? "Switching..." : "Switch to Station"}</span>
                      </button>

                      {/* 4. Settings */}
                      <button
                        type="button"
                        onClick={handleOpenSettings}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-600 shrink-0">
                          <Settings size={16} />
                        </div>
                        <span className="font-semibold text-slate-900">Settings</span>
                      </button>
                    </div>

                    {/* 5. Logout */}
                    <div className="border-t border-slate-100 pt-1.5">
                      <button
                        onClick={() => {
                          setMobileMenuOpen(false);
                          logout();
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-600 hover:bg-red-50 transition"
                      >
                        <LogOut size={16} />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      </header>

      {/* Settings Modal - Rendered outside header at screen center */}
      {settingsModalOpen && user && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200">
            {/* Modal Header */}
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary-50 text-primary-600">
                  <Settings size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Profile Settings</h3>
                  <p className="text-xs text-slate-500">Manage your profile and account mode</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSettingsModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
              {/* Profile Overview (Non-editable Email) */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1">
                  Email Address
                </label>
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  <Mail size={14} className="text-slate-400" />
                  <span className="font-medium truncate">{user.email || "No email linked"}</span>
                </div>
              </div>

              {/* Editable Name */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <UserIcon size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-10 pr-3.5 text-sm font-medium text-slate-800 shadow-sm focus:border-primary-500 focus:outline-none focus:ring-2 focus:ring-primary-100"
                  />
                </div>
              </div>

              {/* Select Option: User or Station (Default User) */}
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1">
                  Account Mode
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label
                    className={`flex cursor-pointer flex-col rounded-xl border p-3 transition ${
                      editRole === "CUSTOMER"
                        ? "border-primary-500 bg-primary-50/50 ring-2 ring-primary-500/20"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="accountMode"
                      value="CUSTOMER"
                      checked={editRole === "CUSTOMER"}
                      onChange={() => setEditRole("CUSTOMER")}
                      className="sr-only"
                    />
                    <span className="text-xs font-bold text-slate-900">User</span>
                    <span className="text-[11px] text-slate-500 mt-0.5">Default customer mode</span>
                  </label>

                  <label
                    className={`flex cursor-pointer flex-col rounded-xl border p-3 transition ${
                      editRole === "OPERATOR"
                        ? "border-emerald-500 bg-emerald-50/50 ring-2 ring-emerald-500/20"
                        : "border-slate-200 bg-white hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="accountMode"
                      value="OPERATOR"
                      checked={editRole === "OPERATOR"}
                      onChange={() => setEditRole("OPERATOR")}
                      className="sr-only"
                    />
                    <span className="text-xs font-bold text-slate-900">Station</span>
                    <span className="text-[11px] text-slate-500 mt-0.5">Operator print station</span>
                  </label>
                </div>
              </div>

              {settingsError && (
                <div className="rounded-xl bg-red-50 p-2.5 text-xs font-medium text-red-600 border border-red-200">
                  {settingsError}
                </div>
              )}

              {settingsSuccess && (
                <div className="rounded-xl bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-700 border border-emerald-200 flex items-center gap-1.5">
                  <Check size={14} />
                  <span>Profile settings saved successfully!</span>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSettingsModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary-600 px-5 py-2 text-xs font-bold text-white shadow-md shadow-primary-200 hover:bg-primary-700 transition disabled:opacity-50"
                >
                  {savingSettings ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <span>Save Changes</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
