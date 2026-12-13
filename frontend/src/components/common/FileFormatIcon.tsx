import { File } from "lucide-react";

export function FileFormatIcon({ fileName }: { fileName?: string }) {
  const ext =
    fileName && fileName.includes(".")
      ? fileName.slice(fileName.lastIndexOf(".")).toLowerCase()
      : "";

  if (ext === ".pdf") {
    return (
      <svg
        viewBox="0 0 28 28"
        className="h-6 w-6 shrink-0"
        aria-label="PDF file"
      >
        <path
          d="M6 2h10l6 6v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
          fill="#ffffff"
          stroke="#cbd5e1"
          strokeWidth="1.4"
        />
        <path d="M16 2v6h6" fill="#e2e8f0" stroke="#cbd5e1" strokeWidth="1.2" strokeLinejoin="round" />
        <rect x="2" y="13" width="24" height="9" rx="1.5" fill="#dc2626" />
        <text
          x="14"
          y="19.5"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="6.5"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          PDF
        </text>
      </svg>
    );
  }

  if (ext === ".doc" || ext === ".docx") {
    return (
      <svg
        viewBox="0 0 28 28"
        className="h-6 w-6 shrink-0"
        aria-label="Word document"
      >
        <path
          d="M8 2h10l6 6v15a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z"
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth="1.4"
        />
        <rect x="11" y="7" width="9" height="3.2" rx="0.8" fill="#38bdf8" />
        <rect x="11" y="11" width="9" height="3.2" rx="0.8" fill="#2563eb" />
        <rect x="11" y="15" width="9" height="3.2" rx="0.8" fill="#1d4ed8" />
        <rect x="2" y="12" width="12" height="12" rx="2.5" fill="#1e40af" />
        <text
          x="8"
          y="20.6"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="8"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          W
        </text>
      </svg>
    );
  }

  if (ext === ".xls" || ext === ".xlsx" || ext === ".csv") {
    return (
      <svg
        viewBox="0 0 28 28"
        className="h-6 w-6 shrink-0"
        aria-label="Excel spreadsheet"
      >
        <path
          d="M8 3h10l6 5v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"
          fill="#f8fafc"
          stroke="#cbd5e1"
          strokeWidth="1.4"
        />
        <rect x="11" y="7" width="4.5" height="4.5" rx="0.6" fill="#4ade80" />
        <rect x="16" y="7" width="4.5" height="4.5" rx="0.6" fill="#22c55e" />
        <rect x="11" y="12" width="4.5" height="4.5" rx="0.6" fill="#16a34a" />
        <rect x="16" y="12" width="4.5" height="4.5" rx="0.6" fill="#15803d" />
        <rect x="2" y="12" width="12" height="12" rx="2.5" fill="#166534" />
        <text
          x="8"
          y="20.6"
          textAnchor="middle"
          fill="#ffffff"
          fontSize="8"
          fontWeight="800"
          fontFamily="sans-serif"
        >
          X
        </text>
      </svg>
    );
  }

  if (
    ext === ".jpg" ||
    ext === ".jpeg" ||
    ext === ".png" ||
    ext === ".webp" ||
    ext === ".gif" ||
    ext === ".bmp" ||
    ext === ".svg"
  ) {
    return (
      <svg
        viewBox="0 0 28 28"
        className="h-6 w-6 shrink-0"
        aria-label={`${ext.slice(1).toUpperCase()} image`}
      >
        <rect
          x="2"
          y="3"
          width="24"
          height="22"
          rx="3.5"
          fill="#ffffff"
          stroke="#cbd5e1"
          strokeWidth="1.4"
        />
        <rect x="4.2" y="5.2" width="19.6" height="17.6" rx="2" fill="#bae6fd" />
        <circle cx="9.5" cy="10" r="2.3" fill="#facc15" />
        <path
          d="M4.2 19.5l5.5-5.5 4.2 4.2 3.3-3.1 6.6 5.4v2.3H4.2z"
          fill="#16a34a"
        />
        <path
          d="M11.5 22.8l4.8-4.8 4.2 3.4 3.3-2.6v4z"
          fill="#15803d"
        />
      </svg>
    );
  }

  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500">
      <File size={14} />
    </span>
  );
}
