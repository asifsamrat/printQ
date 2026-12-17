import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Printer,
  LogOut,
  ArrowRightLeft,
  User as UserIcon,
  ListOrdered,
  Clock,
  BarChart3,
  Settings,
  Menu,
  X,
  Search,
  AlertTriangle,
} from "lucide-react";

import type { User } from "../../types/auth";
import type { OperatorStation } from "../../types/operator";

export type OperatorNavTab =
  | "queue"
  | "waiting"
  | "emergency"
  | "pricing"
  | "summary"
  | "settings"
  | "profile";

interface OperatorNavbarProps {
  user: User | null;
  station: OperatorStation | null;
  activeTab: OperatorNavTab;
  setActiveTab: (tab: OperatorNavTab) => void;
  queueCount: number;
  waitingCount: number;
  emergencyCount?: number;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSwitchToCustomer: () => void;
  onLogout: () => void;
}

export function OperatorNavbar({
  user,
  station,
  activeTab,
  setActiveTab,
  queueCount,
  waitingCount,
  emergencyCount = 0,
  searchQuery,
  onSearchChange,
  onSwitchToCustomer,
  onLogout,
}: OperatorNavbarProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : "S";

  return (
    <header className="sticky top-0 z-30 bg-slate-100">
      <div className="flex w-full items-center justify-between gap-3 px-3 pt-2.5 pb-1.5 sm:px-5 lg:grid lg:grid-cols-12 lg:gap-5 lg:pl-3 lg:pr-6">
        {/* Brand Logo & Station Tag */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0 lg:col-span-2">
          <Link
            to="/operator"
            className="flex items-center gap-2 sm:gap-2.5 text-xl sm:text-2xl font-bold tracking-tight text-primary-700"
          >
            <div className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl bg-primary-600 text-white shadow-sm shadow-primary-200">
              <Printer size={20} className="sm:hidden" />
              <Printer size={22} className="hidden sm:block" />
            </div>
            <span>PrintQ</span>
          </Link>
        </div>

        {/* Navbar Search Bar aligned to Middle UI right corner */}
        <div className="flex flex-1 justify-end lg:col-span-7">
          {(activeTab === "queue" || activeTab === "emergency" || activeTab === "waiting") && (
            <div className="relative w-full max-w-xs sm:w-72 md:w-80">
              <Search
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={
                  activeTab === "waiting"
                    ? "Search #ID, W-number, name, email, file..."
                    : "Search #ID, name, email, file..."
                }
                className="h-11 w-full rounded-full border border-slate-200 bg-white pl-10 pr-9 py-2.5 text-sm text-slate-800 shadow-sm outline-none transition focus:border-primary-500 focus:ring-2 focus:ring-primary-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={15} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Right Header Controls: Urgent List + Profile Menu / Mobile Burger */}
        <div className="flex items-center justify-end gap-2 sm:gap-3 shrink-0 lg:col-span-3">
          <button
            type="button"
            onClick={() =>
              setActiveTab(activeTab === "emergency" ? "queue" : "emergency")
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
              activeTab === "emergency"
                ? "bg-red-700 text-white shadow-sm"
                : "border border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
            }`}
          >
            <AlertTriangle size={14} />
            <span className="hidden sm:inline">Urgent List</span>
            {emergencyCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  activeTab === "emergency"
                    ? "bg-red-800 text-white"
                    : "bg-red-600 text-white"
                }`}
              >
                {emergencyCount}
              </span>
            )}
          </button>
          {/* Desktop Profile Avatar & Dropdown */}
          <div className="relative hidden md:block">
              <button
              type="button"
              onClick={() => setDropdownOpen((prev) => !prev)}
              aria-label="Operator profile menu"
              aria-expanded={dropdownOpen}
              title={user?.name || "Profile"}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-orange-600 text-sm font-bold text-white ring-4 ring-slate-200/80 transition hover:ring-slate-300 focus-visible:ring-2 focus-visible:ring-primary-500"
            >
              {userInitial}
            </button>

            {dropdownOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setDropdownOpen(false)}
                />
                <div className="absolute right-0 top-full z-50 mt-1.5 w-60 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl ring-1 ring-black/5">
                  <div className="border-b border-slate-100 px-3 py-2">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {user?.name}
                    </p>
                    <p className="truncate text-2xs text-slate-500">
                      {user?.email}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("profile");
                      setDropdownOpen(false);
                    }}
                    className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <UserIcon size={14} className="text-slate-500" />
                    <span>Profile</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("settings");
                      setDropdownOpen(false);
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <Settings size={14} className="text-slate-500" />
                    <span>Settings</span>
                  </button>

                  <div className="my-1 border-t border-slate-100" />

                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onSwitchToCustomer();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-primary-700 transition hover:bg-primary-50"
                  >
                    <ArrowRightLeft size={14} className="text-primary-600" />
                    <span>Switch to Customer</span>
                  </button>

                  <div className="my-1 border-t border-slate-100" />

                  <button
                    type="button"
                    onClick={onLogout}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50"
                  >
                    <LogOut size={14} />
                    <span>Log Out</span>
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Mobile Burger Menu */}
          <div className="relative md:hidden">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-primary-500"
              aria-expanded={mobileMenuOpen}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>

            {mobileMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-sm"
                  onClick={() => setMobileMenuOpen(false)}
                />
                <div className="absolute top-full right-0 z-50 mt-2.5 w-72 max-w-[calc(100vw-1rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl">
                  <div className="flex items-center gap-3 border-b border-slate-100 px-2 py-2.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-700 text-sm font-bold text-white shadow-sm">
                      {userInitial}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {user?.name || "Station"}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {user?.email || station?.name}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1 py-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("queue");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${activeTab === "queue"
                        ? "bg-primary-50 text-primary-700"
                        : "text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <ListOrdered size={16} className="text-primary-600" />
                        <span>Current Queue</span>
                      </div>
                      <span className="rounded-full bg-primary-100 px-2 py-0.5 text-2xs font-bold text-primary-800 tabular-nums">
                        {queueCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("waiting");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${activeTab === "waiting"
                        ? "bg-primary-50 text-primary-700"
                        : "text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Clock size={16} className="text-amber-600" />
                        <span>Waiting Queue</span>
                      </div>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-bold text-amber-800 tabular-nums">
                        {waitingCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("summary");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${activeTab === "summary"
                        ? "bg-primary-50 text-primary-700"
                        : "text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      <BarChart3 size={16} className="text-primary-600" />
                      <span>Reports</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("settings");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${activeTab === "settings"
                        ? "bg-primary-50 text-primary-700"
                        : "text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      <Settings size={16} className="text-slate-600" />
                      <span>Settings</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("profile");
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold transition ${activeTab === "profile"
                        ? "bg-primary-50 text-primary-700"
                        : "text-slate-700 hover:bg-slate-50"
                        }`}
                    >
                      <UserIcon size={16} className="text-slate-600" />
                      <span>Profile</span>
                    </button>

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSwitchToCustomer();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-primary-700 hover:bg-primary-50 transition"
                    >
                      <ArrowRightLeft size={16} className="text-primary-600" />
                      <span>Switch to Customer</span>
                    </button>

                    <div className="my-1 border-t border-slate-100" />

                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-semibold text-rose-600 hover:bg-rose-50 transition"
                    >
                      <LogOut size={16} />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
