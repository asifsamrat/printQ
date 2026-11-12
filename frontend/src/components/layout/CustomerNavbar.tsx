import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Printer,
  UploadCloud,
  FileText,
  LogOut,
  ArrowRightLeft,
  ChevronDown,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";

interface Props {
  onSendClick?: () => void;
}

export default function CustomerNavbar({ onSendClick }: Props) {
  const { user, logout, switchRole } = useAuth();
  const navigate = useNavigate();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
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
      await switchRole("OPERATOR");
      navigate("/operator");
    } catch (err) {
      console.error("Failed to switch to operator mode:", err);
      navigate("/operator");
    } finally {
      setSwitching(false);
      setDropdownOpen(false);
    }
  }

  // Generate avatar initial or image fallback
  const initial = user?.name ? user.name.charAt(0).toUpperCase() : "U";

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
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
        <div className="flex items-center gap-1.5 sm:gap-3">
          {/* Always visible: Send Button */}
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
            /* When LOGGED IN: Show My Jobs, Saved Station, and Avatar icon */
            <>
              {/* My Jobs Button */}
              <Link
                to="/customer/jobs"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
              >
                <FileText size={16} className="text-slate-500" />
                <span className="hidden sm:inline">My Jobs</span>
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
                  <ChevronDown size={14} className="text-slate-500 hidden sm:block" />
                </button>

                {/* Dropdown popup */}
                {dropdownOpen && (
                  <div className="absolute right-0 mt-2 w-64 origin-top-right rounded-2xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-black/5 animate-in fade-in zoom-in-95 duration-100 z-50">
                    <div className="border-b border-slate-100 px-3 py-2.5">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {user.name}
                      </p>
                      <p className="text-xs text-slate-500 truncate">{user.email}</p>
                      <span className="mt-1.5 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-600">
                        {user.role}
                      </span>
                    </div>

                    <div className="py-1">
                      {/* Switch to Station item */}
                      <button
                        onClick={handleSwitchToStation}
                        disabled={switching}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50 transition"
                      >
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700">
                          <ArrowRightLeft size={16} />
                        </div>
                        <div>
                          <p>{switching ? "Switching..." : "Switch to Station"}</p>
                          <p className="text-[11px] font-normal text-emerald-600">
                            Manage printing queues & tickets
                          </p>
                        </div>
                      </button>

                      {/* Customer Jobs link */}
                      <Link
                        to="/customer/jobs"
                        onClick={() => setDropdownOpen(false)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition"
                      >
                        <FileText size={16} className="text-slate-400" />
                        <span>My Print Jobs</span>
                      </Link>
                    </div>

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
            </>
          )}
        </div>
      </div>
    </header>
  );
}
