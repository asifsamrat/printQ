// One search rule for the operator's queue, urgent and waiting lists and the right-side
// "current customer" panel, so the list and the panel always agree.
//
// - A number ("7" or "#7") finds that exact serial ID, "W-7" / "w7" that exact waiting number;
//   "1" does not also match #10, #11 or #21. Only when no customer has that number is it
//   searched as text (e.g. a file named "invoice 2024").
// - Text matches the customer's name, email and file names. Every word must match, in any
//   order ("rahim report" finds Rahim's report.pdf). Case and extra spaces are ignored.

export interface SearchableCustomer {
  serial?: number | null;
  waitingNumber?: number | null;
  name?: string | null;
  email?: string | null;
  fileNames?: (string | null | undefined)[];
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** The number a query asks for ("#12", "w-12", "W12", "12"), or null when it is not a number. */
function queryNumber(query: string): { value: number; waitingOnly: boolean } | null {
  const match = /^(#|w-?|w\s*#?)?\s*(\d+)$/i.exec(query);
  if (!match) return null;
  return { value: Number(match[2]), waitingOnly: Boolean(match[1] && /w/i.test(match[1])) };
}

function matchesNumber(item: SearchableCustomer, num: { value: number; waitingOnly: boolean }) {
  return num.waitingOnly ? item.waitingNumber === num.value : item.serial === num.value;
}

function matchesText(item: SearchableCustomer, words: string[]) {
  const haystack = normalize(
    [item.name || "guest customer", item.email || "", ...(item.fileNames || [])]
      .filter(Boolean)
      .join(" ")
  );
  return words.every((word) => haystack.includes(word));
}

/** The items matching the query, in their original order. An empty query returns them all. */
export function searchCustomers<T>(
  items: T[],
  query: string,
  toSearchable: (item: T) => SearchableCustomer
): T[] {
  const q = normalize(query);
  if (!q || q === "#") return items;

  const num = queryNumber(q);
  if (num) {
    const exact = items.filter((item) => matchesNumber(toSearchable(item), num));
    if (exact.length > 0) return exact;
  }

  const words = q.replace(/^#/, "").split(" ").filter(Boolean);
  return items.filter((item) => matchesText(toSearchable(item), words));
}

export const jobSearchFields = (job: {
  serial_number?: number | null;
  user_name?: string | null;
  user_email?: string | null;
  file_name?: string | null;
  file_names?: string[] | null;
  files?: { original_filename?: string | null }[] | null;
}): SearchableCustomer => ({
  serial: job.serial_number ?? null,
  name: job.user_name,
  email: job.user_email,
  fileNames: [
    job.file_name,
    ...(job.file_names || []),
    ...(job.files || []).map((f) => f.original_filename),
  ],
});

export const waitingSearchFields = (entry: {
  serial_number?: number | null;
  waiting_number?: number | null;
  user_name?: string | null;
  user_email?: string | null;
  file_name?: string | null;
  file_names?: string[] | null;
  files?: { original_filename?: string | null }[] | null;
}): SearchableCustomer => ({
  ...jobSearchFields(entry),
  waitingNumber: entry.waiting_number ?? null,
});
