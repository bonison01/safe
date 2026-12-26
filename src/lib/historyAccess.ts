// 📁 invoicenov2/src/lib/historyAccess.ts
// How far back a team member can see invoices. Same rules as public.invoice_history_window() in the database.
export type HistoryAccess =
  | { mode: "all" }
  | { mode: "months"; months: number }
  | { mode: "range"; from?: string | null; to?: string | null };

/** What managers and custom members get when nothing has been chosen */
export const DEFAULT_HISTORY: HistoryAccess = { mode: "months", months: 3 };
export const MONTH_CHOICES = [1, 3, 6, 12];

const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const parseHistory = (raw: unknown): HistoryAccess | null => {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as any;
  if (r.mode === "all") return { mode: "all" };
  if (r.mode === "range") return { mode: "range", from: r.from || null, to: r.to || null };
  if (r.mode === "months") return { mode: "months", months: Math.min(120, Math.max(1, Number(r.months) || 3)) };
  return null;
};

/** The dates someone may see (YYYY-MM-DD; null = no limit on that side) */
export const historyWindow = (role: string, access: HistoryAccess | null): { from: string | null; to: string | null } => {
  if (role === "owner" || role === "admin") return { from: null, to: null };
  const a = access ?? DEFAULT_HISTORY;
  if (a.mode === "all") return { from: null, to: null };
  if (a.mode === "range") return { from: a.from || null, to: a.to || null };
  const d = new Date();
  d.setMonth(d.getMonth() - a.months);
  return { from: ymd(d), to: null };
};

const nice = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** "Last 3 months", "All time", "1 Jan 2026 – 31 Mar 2026", "From 1 Jan 2026" */
export const historyLabel = (access: HistoryAccess | null): string => {
  const a = access ?? DEFAULT_HISTORY;
  if (a.mode === "all") return "All time";
  if (a.mode === "months") return a.months === 1 ? "Last 1 month" : `Last ${a.months} months`;
  if (a.from && a.to) return `${nice(a.from)} – ${nice(a.to)}`;
  if (a.from) return `From ${nice(a.from)}`;
  if (a.to) return `Up to ${nice(a.to)}`;
  return "All time";
};

export const windowLabel = (w: { from: string | null; to: string | null }) =>
  w.from && w.to ? `${nice(w.from)} to ${nice(w.to)}` : w.from ? `${nice(w.from)} onwards` : w.to ? `up to ${nice(w.to)}` : "all dates";