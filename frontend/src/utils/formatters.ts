import type { PrintJobStatus } from "../types/printJob";

export function formatColorMode(mode?: string): string {
  if (mode === "BLACK_WHITE") return "B&W";
  if (mode === "COLOR") return "Color";
  return mode || "B&W";
}

export function formatTimeOnly(dateString?: string): string {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Formats job timestamps contextually:
 * - Within 24h: time only ("07:04 PM")
 * - Same calendar year (>24h): day + month ("22 Nov")
 * - Prior year: day + month + year ("22 Nov 2025")
 */
export function formatJobTimestamp(dateString?: string): string {
  if (!dateString) return "";
  const createdDate = new Date(dateString);
  if (Number.isNaN(createdDate.getTime())) return "";

  const now = new Date();
  const diffHours = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60);

  if (diffHours >= 0 && diffHours < 24) {
    return formatTimeOnly(dateString);
  }

  const day = createdDate.getDate();
  const month = createdDate.toLocaleDateString("en-US", { month: "short" });
  if (createdDate.getFullYear() !== now.getFullYear()) {
    return `${day} ${month} ${createdDate.getFullYear()}`;
  }
  return `${day} ${month}`;
}

export function getJobStatusBadge(status: PrintJobStatus | string): {
  label: string;
  className: string;
} {
  switch (status) {
    case "PRINTING":
      return {
        label: "Printing",
        className: "bg-emerald-100 text-emerald-800 border-emerald-200",
      };
    case "CALLED":
      return {
        label: "Called",
        className: "bg-blue-100 text-blue-800 border-blue-200",
      };
    case "OWNER_ABSENT":
      return {
        label: "On Hold",
        className: "bg-amber-100 text-amber-800 border-amber-200",
      };
    case "COMPLETED":
      return {
        label: "Completed",
        className: "bg-emerald-50 text-emerald-700 border-emerald-200",
      };
    case "CANCELLED":
    case "FAILED":
      return {
        label: status === "CANCELLED" ? "Cancelled" : "Failed",
        className: "bg-rose-50 text-rose-700 border-rose-200",
      };
    case "QUEUED":
    default:
      return {
        label: "Queued",
        className: "bg-slate-100 text-slate-700 border-slate-200",
      };
  }
}
