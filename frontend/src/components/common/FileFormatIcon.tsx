import { File, FileText, Image as ImageIcon } from "lucide-react";

export function FileFormatIcon({ fileName }: { fileName?: string }) {
  if (!fileName || !fileName.includes(".")) {
    return (
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500">
        <File size={16} />
      </span>
    );
  }

  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();

  if (ext === ".pdf") {
    return (
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-red-200 bg-red-50 text-red-600 shadow-sm">
        <FileText size={16} />
        <span className="absolute -bottom-1 -right-1 rounded bg-red-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
          pdf
        </span>
      </span>
    );
  }

  if (ext === ".doc" || ext === ".docx") {
    return (
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-blue-200 bg-blue-50 text-blue-600 shadow-sm">
        <FileText size={16} />
        <span className="absolute -bottom-1 -right-1 rounded bg-blue-600 px-0.5 text-[8px] font-black uppercase text-white leading-none">
          doc
        </span>
      </span>
    );
  }

  if (ext === ".jpg" || ext === ".jpeg" || ext === ".png" || ext === ".webp") {
    return (
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-600 shadow-sm">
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
