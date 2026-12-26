// src/components/inventory/InventoryChangesPanel.tsx
// "Stock history" tab on the Inventory page: every change to a product —
// who did it, when, why, and exactly what changed (before → after).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  History, Pencil, PackagePlus, PackageMinus, Receipt, Trash2, Plus, AlertTriangle, Upload,
  Search, X, MapPin, ChevronDown, ChevronUp, Activity, RefreshCw, Quote, HelpCircle,
  ChevronLeft, ChevronRight, CalendarDays, Tag, SlidersHorizontal, User, Package, ArrowRight,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────
type Kind = "created" | "edited" | "stock" | "deleted";
type FV = { old: any; new: any };

interface VariantChange {
  id: string;
  status: "added" | "removed" | "changed";
  v?: Record<string, any>;
  fields?: Record<string, FV>;
  stock?: Record<string, FV | number>;
  prices?: Record<string, Record<string, FV>>; // per-location prices: { Imphal: { unit_price: {old,new} } }
}

interface HistoryRow {
  id: string;
  product_id: string | null;
  product_name: string | null;
  category?: string | null;
  locations?: string[] | null;
  kind: Kind;
  source: string | null;
  reason: string | null;
  changes: {
    fields?: Record<string, FV>;
    variants?: VariantChange[];
    rate_changed?: boolean;
    photos_changed?: boolean;
    legacy?: Record<string, FV | { changed: true }>;
    defect?: { action: string; qty: number; location?: string; variant_label?: string };
  };
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  created_at: string;
}

export interface InventoryChangesPanelProps {
  currentUserId?: string;
  products: { id: string; name: string }[];
  variantFields: { key: string; label: string }[];
  getVariantLabel: (v: any) => string;
  onOpenProduct: (id: string) => void;
  productId: string;                       // "all" or a product id
  onProductIdChange: (id: string) => void;
  canSeeActivityLog?: boolean;
  refreshKey?: number;
  categories?: string[];
  locations?: string[];                    // locations this person can see
  locationRestricted?: boolean;            // staff limited to some locations
}

type Line = { label: string; where?: string; from?: string; to?: string; delta?: number | null; note?: string };

// ─────────────────────────────────────────────────────────────
// Constants & helpers
// ─────────────────────────────────────────────────────────────
const PAGE_SIZES = [20, 50, 100];
const SHOW_LINES = 3;

const PERIODS = [
  { key: "today", label: "Today", days: 0 },
  { key: "7d", label: "7 days", days: 7 },
  { key: "30d", label: "30 days", days: 30 },
  { key: "all", label: "All time", days: null as number | null },
  { key: "custom", label: "Custom", days: null as number | null },
];

const KIND_TILES: { key: Kind; label: string; icon: typeof Pencil; on: string; num: string }[] = [
  { key: "stock", label: "Stock changes", icon: Package, on: "border-sky-600 bg-sky-600", num: "text-sky-700" },
  { key: "edited", label: "Edits", icon: Pencil, on: "border-[#173B2E] bg-[#173B2E]", num: "text-[#173B2E]" },
  { key: "created", label: "Added", icon: Plus, on: "border-emerald-600 bg-emerald-600", num: "text-emerald-700" },
  { key: "deleted", label: "Deleted", icon: Trash2, on: "border-red-600 bg-red-600", num: "text-red-700" },
];

const FIELD_LABELS: Record<string, string> = {
  name: "Name", description: "Description", sku: "SKU", unit_price: "Selling price", cost_price: "Cost price",
  current_stock: "Total stock", stock_quantity: "Stock", min_stock_level: "Low-stock alert at",
  max_stock_level: "Max stock", unit: "Unit", category: "Category", barcode: "Barcode", hsn_code: "HSN code",
  is_active: "Active",
};
const MONEY = new Set(["unit_price", "cost_price"]);

const SOURCE: Record<string, { label: string; icon: typeof Pencil; dot: string; chip: string }> = {
  invoice: { label: "Sold on invoice", icon: Receipt, dot: "bg-sky-500", chip: "bg-sky-50 text-sky-700" },
  restock: { label: "Stock added", icon: PackagePlus, dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" },
  defect: { label: "Defect stock", icon: AlertTriangle, dot: "bg-amber-500", chip: "bg-amber-50 text-amber-800" },
  import: { label: "CSV import", icon: Upload, dot: "bg-violet-500", chip: "bg-violet-50 text-violet-700" },
  create: { label: "New product", icon: Plus, dot: "bg-emerald-500", chip: "bg-emerald-50 text-emerald-700" },
  edit: { label: "Edited", icon: Pencil, dot: "bg-[#173B2E]", chip: "bg-[#173B2E]/[0.07] text-[#173B2E]" },
  legacy: { label: "Edited", icon: Pencil, dot: "bg-[#173B2E]", chip: "bg-[#173B2E]/[0.07] text-[#173B2E]" },
  delete: { label: "Deleted", icon: Trash2, dot: "bg-red-500", chip: "bg-red-50 text-red-700" },
  unknown: { label: "No reason given", icon: HelpCircle, dot: "bg-red-500", chip: "bg-red-50 text-red-700" },
};
const FALLBACK_SOURCE = { label: "Changed", icon: Pencil, dot: "bg-[#132A20]/40", chip: "bg-black/[0.04] text-[#132A20]/70" };
const sourceKey = (r: HistoryRow) =>
  r.kind === "deleted" ? "delete" : r.kind === "created" ? (r.source === "import" ? "import" : "create") : r.source || "edit";
const sourceOf = (r: HistoryRow) => SOURCE[sourceKey(r)] ?? FALLBACK_SOURCE;

const AVATAR = ["bg-[#173B2E] text-[#F2C14E]", "bg-sky-600 text-white", "bg-violet-600 text-white", "bg-amber-500 text-white", "bg-rose-600 text-white", "bg-emerald-600 text-white"];
const avatarCls = (id: string | null) => {
  if (!id) return "bg-[#132A20]/10 text-[#132A20]/60";
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR[h % AVATAR.length];
};
const initials = (s: string) => s.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("") || "?";

const fmt = (field: string, v: any): string => {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (MONEY.has(field) && !isNaN(Number(v))) return `₹${Number(v).toLocaleString("en-IN")}`;
  const s = typeof v === "object" ? JSON.stringify(v) : String(v);
  return s.length > 48 ? `${s.slice(0, 45)}…` : s;
};
const num = (v: any) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

const dayLabel = (iso: string) => {
  const d = new Date(iso); const t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", year: d.getFullYear() === t.getFullYear() ? undefined : "numeric" });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────
export function InventoryChangesPanel({
  currentUserId, products, variantFields, getVariantLabel, onOpenProduct,
  productId, onProductIdChange, canSeeActivityLog, refreshKey = 0,
  categories = [], locations = [], locationRestricted = false,
}: InventoryChangesPanelProps) {
  const navigate = useNavigate();

  // ── Filters ──
  const [period, setPeriod] = useState("7d");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [type, setType] = useState<"all" | Kind>("all");
  const [person, setPerson] = useState("all");
  const [category, setCategory] = useState("all");
  const [location, setLocation] = useState("all");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [showFilters, setShowFilters] = useState(false); // phones: filters folded away

  // ── Data ──
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [kindCounts, setKindCounts] = useState<Record<Kind, number | null>>({ stock: null, edited: null, created: null, deleted: null });
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const topRef = useRef<HTMLElement>(null);

  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [period, fromDate, toDate, type, person, category, location, debounced, productId, pageSize]);

  const fieldLabel = useMemo(() => {
    const m: Record<string, string> = { ...FIELD_LABELS };
    variantFields.forEach((f) => { m[f.key] = f.label; });
    return m;
  }, [variantFields]);

  // Date window [start, end)
  const range = useMemo(() => {
    const startOf = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
    if (period === "custom") {
      const s = fromDate ? startOf(new Date(`${fromDate}T00:00:00`)) : null;
      const e = toDate ? startOf(new Date(`${toDate}T00:00:00`)) : null;
      if (e) e.setDate(e.getDate() + 1);
      return { start: s?.toISOString() ?? null, end: e?.toISOString() ?? null };
    }
    const p = PERIODS.find((x) => x.key === period);
    if (!p || p.days === null) return { start: null, end: null };
    const d = startOf(new Date()); d.setDate(d.getDate() - p.days);
    return { start: d.toISOString(), end: null };
  }, [period, fromDate, toDate]);

  // Every filter except "type" (the tiles count each type with the rest applied)
  const applyFilters = useCallback((q: any) => {
    if (range.start) q = q.gte("created_at", range.start);
    if (range.end) q = q.lt("created_at", range.end);
    if (person !== "all") q = q.eq("actor_id", person);
    if (productId !== "all") q = q.eq("product_id", productId);
    if (category !== "all") q = q.eq("category", category);
    if (location !== "all") q = q.contains("locations", [location]);
    else if (locationRestricted && locations.length > 0) {
      const arr = `{${locations.map((l) => `"${l.replace(/["\\]/g, "")}"`).join(",")}}`;
      q = q.or(`locations.ov.${arr},locations.is.null`);
    }
    if (debounced) {
      const t = debounced.replace(/[,()%*\\]/g, " ").trim();
      if (t) q = q.or(`product_name.ilike.%${t}%,reason.ilike.%${t}%,actor_name.ilike.%${t}%,actor_email.ilike.%${t}%`);
    }
    return q;
  }, [range, person, productId, category, location, locationRestricted, locations, debounced]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    const from = (page - 1) * pageSize;
    let q = applyFilters((supabase as any).from("inventory_history").select("*", { count: "exact" }))
      .order("created_at", { ascending: false }).range(from, from + pageSize - 1);
    if (type !== "all") q = q.eq("kind", type);
    const { data, error, count } = await q;
    if (error) { setError(error.message); setRows([]); setTotal(0); }
    else { setRows(data as HistoryRow[]); setTotal(count ?? 0); }
    setLoading(false);
  }, [page, pageSize, type, applyFilters]);

  const loadCounts = useCallback(async () => {
    const kinds: Kind[] = ["stock", "edited", "created", "deleted"];
    const res = await Promise.all(kinds.map((k) =>
      applyFilters((supabase as any).from("inventory_history").select("id", { count: "exact", head: true })).eq("kind", k)));
    const next = { stock: null, edited: null, created: null, deleted: null } as Record<Kind, number | null>;
    kinds.forEach((k, i) => { next[k] = res[i].error ? null : res[i].count ?? 0; });
    setKindCounts(next);
  }, [applyFilters]);

  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => { loadCounts(); }, [loadCounts, refreshKey]);

  useEffect(() => {
    (async () => {
      const { data } = await (supabase as any).from("inventory_history")
        .select("actor_id, actor_name, actor_email")
        .not("actor_id", "is", null).order("created_at", { ascending: false }).limit(1000);
      const m = new Map<string, string>();
      ((data || []) as any[]).forEach((r) => { if (!m.has(r.actor_id)) m.set(r.actor_id, r.actor_name || r.actor_email || "Someone"); });
      setPeople([...m.entries()].map(([id, name]) => ({ id, name })));
    })();
  }, [refreshKey]);

  // ── Pages ──
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const goPage = (n: number) => {
    setPage(Math.min(Math.max(1, n), pages));
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const pageList = useMemo(() => {
    const out: (number | "…")[] = [1];
    for (let n = Math.max(2, page - 1); n <= Math.min(pages - 1, page + 1); n++) {
      if (n - (out[out.length - 1] as number) > 1) out.push("…");
      out.push(n);
    }
    if (pages > 1) { if (pages - (out[out.length - 1] as number) > 1) out.push("…"); out.push(pages); }
    return out;
  }, [page, pages]);

  // ── Wording ──
  const who = (r: HistoryRow) =>
    r.actor_id && r.actor_id === currentUserId ? "You" : r.actor_name || r.actor_email?.split("@")[0] || (r.source === "invoice" ? "Invoice" : "System");

  const linesFor = (r: HistoryRow): Line[] => {
    const c = r.changes || {};
    const out: Line[] = [];
    const varLabel = (vc: VariantChange) => {
      const l = vc.v ? getVariantLabel(vc.v) : "";
      return l && l !== "Default" ? l : vc.id.startsWith("idx:") ? `Variant ${Number(vc.id.slice(4)) + 1}` : "Variant";
    };
    Object.entries(c.fields || {}).forEach(([k, v]) => {
      if (k === "current_stock") return;
      out.push({ label: fieldLabel[k] ?? k, from: fmt(k, v.old), to: fmt(k, v.new) });
    });
    if (c.rate_changed) out.push({ label: "Internal rate", note: "Changed · value hidden" });
    if (c.photos_changed) out.push({ label: "Photos", note: "Updated" });
    (c.variants || []).forEach((vc) => {
      const name = varLabel(vc);
      if (vc.status === "added") {
        const st = Object.entries(vc.stock || {}).map(([l, q]) => `${num(q) ?? 0}${l ? ` at ${l}` : ""}`).join(", ");
        out.push({ label: name, note: `New variant${st ? ` · ${st}` : ""}` });
      } else if (vc.status === "removed") {
        out.push({ label: name, note: "Variant removed" });
      } else {
        Object.entries(vc.fields || {}).forEach(([k, v]) =>
          out.push({ label: `${name} · ${fieldLabel[k] ?? k}`, from: fmt(k, v.old), to: fmt(k, v.new) }));
        Object.entries(vc.prices || {}).forEach(([l, fields]) => {
          Object.entries(fields || {}).forEach(([k, v]) => {
            const label = k === "unit_price" ? "Selling price" : k === "cost_price" ? "Cost price" : fieldLabel[k] ?? k;
            out.push({
              label: `${name} · ${label}`, where: l,
              from: v.old === null || v.old === undefined ? "Normal" : fmt(k, v.old),
              to: v.new === null || v.new === undefined ? "Normal" : fmt(k, v.new),
            });
          });
        });
        Object.entries(vc.stock || {}).forEach(([l, v]) => {
          const fv = v as FV; const a = num(fv.old) ?? 0; const b = num(fv.new) ?? 0;
          out.push({ label: `${name} · Stock`, where: l || undefined, from: String(a), to: String(b), delta: b - a });
        });
      }
    });
    if (c.defect) {
      const what: Record<string, string> = {
        to_defect: "Moved to defect", to_normal: "Moved back to sellable", write_off: "Written off", add: "Received damaged",
      };
      const v = c.defect.variant_label && c.defect.variant_label !== "Default" ? ` · ${c.defect.variant_label}` : "";
      out.push({ label: `Defect stock${v}`, where: c.defect.location || undefined, note: `${what[c.defect.action] ?? "Changed"}: ${c.defect.qty} unit(s)` });
    }
    Object.entries(c.legacy || {}).forEach(([k, v]) => {
      if ("changed" in (v as any)) out.push({ label: fieldLabel[k] ?? k, note: "Changed" });
      else out.push({ label: fieldLabel[k] ?? k, from: fmt(k, (v as FV).old), to: fmt(k, (v as FV).new) });
    });
    return out;
  };

  const totalOf = (r: HistoryRow) => {
    const t = r.changes?.fields?.current_stock;
    if (!t) return null;
    return { a: num(t.old), b: num(t.new), d: num(t.old) !== null && num(t.new) !== null ? (num(t.new)! - num(t.old)!) : null };
  };

  // One plain sentence for the change
  const headline = (r: HistoryRow) => {
    const t = totalOf(r); const n = t?.d !== null && t?.d !== undefined ? Math.abs(t.d) : null;
    const units = n !== null ? `${n} unit${n === 1 ? "" : "s"}` : "stock";
    switch (sourceKey(r)) {
      case "invoice": return { verb: "sold", qty: units, of: "of" };
      case "restock": return { verb: "added", qty: units, of: "to" };
      case "defect": return { verb: "moved", qty: units, of: "of" };
      case "import": return { verb: r.kind === "created" ? "imported" : "imported stock for", qty: "", of: "" };
      case "create": return { verb: "added", qty: "", of: "new product" };
      case "delete": return { verb: "deleted", qty: "", of: "" };
      case "unknown": return { verb: "changed", qty: units, of: "of" };
      default:
        if (r.kind === "stock" && t?.d) return { verb: t.d > 0 ? "added" : "removed", qty: units, of: t.d > 0 ? "to" : "from" };
        return { verb: "edited", qty: "", of: "" };
    }
  };

  // ── Grouping by day ──
  const groups = useMemo(() => {
    const g: { day: string; items: HistoryRow[] }[] = [];
    rows.forEach((r) => {
      const d = dayLabel(r.created_at);
      if (!g.length || g[g.length - 1].day !== d) g.push({ day: d, items: [] });
      g[g.length - 1].items.push(r);
    });
    return g;
  }, [rows]);

  // ── Active filter chips ──
  const productName = products.find((p) => p.id === productId)?.name;
  const personName = people.find((p) => p.id === person);
  const chips: { label: string; clear: () => void }[] = [
    ...(period === "custom" && (fromDate || toDate) ? [{ label: `${fromDate || "…"} → ${toDate || "…"}`, clear: () => { setFromDate(""); setToDate(""); setPeriod("7d"); } }] : []),
    ...(type !== "all" ? [{ label: KIND_TILES.find((k) => k.key === type)!.label, clear: () => setType("all") }] : []),
    ...(productId !== "all" ? [{ label: productName ?? "Product", clear: () => onProductIdChange("all") }] : []),
    ...(category !== "all" ? [{ label: category, clear: () => setCategory("all") }] : []),
    ...(location !== "all" ? [{ label: location, clear: () => setLocation("all") }] : []),
    ...(person !== "all" ? [{ label: personName?.id === currentUserId ? "You" : personName?.name ?? "Person", clear: () => setPerson("all") }] : []),
    ...(debounced ? [{ label: `“${debounced}”`, clear: () => setSearch("") }] : []),
  ];
  const clearAll = () => {
    setType("all"); setPerson("all"); setCategory("all"); setLocation("all"); setSearch("");
    setFromDate(""); setToDate(""); if (period === "custom") setPeriod("7d"); onProductIdChange("all");
  };
  const advancedCount = [productId !== "all", category !== "all", location !== "all", person !== "all"].filter(Boolean).length;
  const productExists = (id: string | null) => !!id && products.some((p) => p.id === id);

  const selectCls = "h-10 rounded-xl border-black/10 bg-white text-sm";

  // ─────────────────────────────────────────────────────────────
  return (
    <section aria-label="Stock history" ref={topRef} className="scroll-mt-20 space-y-4">

      {/* ── Type tiles (also a filter) ── */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" role="group" aria-label="Filter by type of change">
        {KIND_TILES.map(({ key, label, icon: Icon, on, num: numCls }) => {
          const active = type === key;
          const c = kindCounts[key];
          return (
            <button key={key} type="button" aria-pressed={active} onClick={() => setType(active ? "all" : key)}
              className={`group flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40 ${
                active ? `${on} text-white shadow-sm` : "border-black/10 bg-white hover:border-black/25"}`}>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${active ? "bg-white/15" : "bg-[#FAF8F3]"}`}>
                <Icon className={`h-4 w-4 ${active ? "text-white" : numCls}`} />
              </span>
              <span className="min-w-0">
                {c === null ? <span className="block h-5 w-8 animate-pulse rounded bg-black/[0.06]" />
                  : <span className={`block text-xl font-bold leading-none ${active ? "text-white" : "text-[#132A20]"}`}>{c.toLocaleString("en-IN")}</span>}
                <span className={`mt-1 block truncate text-xs ${active ? "text-white/80" : "text-[#132A20]/55"}`}>{label}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Filter bar ── */}
      <div className="rounded-2xl border border-black/10 bg-white shadow-sm">
        <div className="flex flex-col gap-2 p-3 sm:p-4 lg:flex-row lg:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#173B2E]/40" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search product, reason or person…"
              aria-label="Search history" className="h-11 rounded-xl border-black/10 bg-[#FAF8F3]/60 pl-9 pr-9 text-base focus-visible:bg-white sm:h-10 sm:text-sm" />
            {search && (
              <button type="button" onClick={() => setSearch("")} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#173B2E]/40 hover:text-[#173B2E]"><X className="h-4 w-4" /></button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Date presets */}
            <div role="group" aria-label="Time period" className="flex flex-1 overflow-x-auto rounded-xl bg-[#FAF8F3] p-1 ring-1 ring-black/[0.06] lg:flex-none">
              {PERIODS.map((p) => (
                <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    period === p.key ? "bg-white text-[#132A20] shadow-sm ring-1 ring-black/[0.06]" : "text-[#132A20]/60 hover:text-[#132A20]"}`}>
                  {p.key === "custom" ? <CalendarDays className="h-4 w-4" aria-label="Custom dates" /> : p.label}
                </button>
              ))}
            </div>
            <Button type="button" variant="outline" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}
              className="relative h-10 shrink-0 rounded-xl lg:hidden">
              <SlidersHorizontal className="h-4 w-4" />
              {advancedCount > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#F2C14E] px-1 text-[11px] font-bold text-[#132A20]">{advancedCount}</span>}
            </Button>
          </div>
        </div>

        {period === "custom" && (
          <div className="flex flex-wrap items-end gap-3 border-t border-black/[0.06] px-3 py-3 sm:px-4">
            <label className="grid gap-1 text-xs font-medium text-[#132A20]/60">From
              <Input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} className="h-10 w-[160px] rounded-xl" />
            </label>
            <ArrowRight className="mb-3 h-4 w-4 text-[#132A20]/30" />
            <label className="grid gap-1 text-xs font-medium text-[#132A20]/60">To
              <Input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} className="h-10 w-[160px] rounded-xl" />
            </label>
          </div>
        )}

        {/* More filters: always shown on desktop, folded on phones */}
        <div className={`${showFilters ? "grid" : "hidden"} gap-2 border-t border-black/[0.06] px-3 py-3 sm:grid-cols-2 sm:px-4 lg:grid lg:grid-cols-4`}>
          <Select value={productId} onValueChange={onProductIdChange}>
            <SelectTrigger className={selectCls} aria-label="Product">
              <span className="flex min-w-0 items-center gap-2"><Package className="h-4 w-4 shrink-0 text-[#173B2E]/50" /><SelectValue /></span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All products</SelectItem>
              {products.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className={selectCls} aria-label="Category">
              <span className="flex min-w-0 items-center gap-2"><Tag className="h-4 w-4 shrink-0 text-[#173B2E]/50" /><SelectValue /></span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={location} onValueChange={setLocation} disabled={locations.length === 0}>
            <SelectTrigger className={selectCls} aria-label="Location">
              <span className="flex min-w-0 items-center gap-2"><MapPin className="h-4 w-4 shrink-0 text-[#173B2E]/50" /><SelectValue /></span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{locationRestricted ? "All my locations" : "All locations"}</SelectItem>
              {locations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className={selectCls} aria-label="Changed by">
              <span className="flex min-w-0 items-center gap-2"><User className="h-4 w-4 shrink-0 text-[#173B2E]/50" /><SelectValue /></span>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Anyone</SelectItem>
              {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.id === currentUserId ? "You" : p.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* Summary + active filters */}
        <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] px-3 py-2.5 sm:px-4">
          <span className="text-sm text-[#132A20]/60">
            {loading ? "Loading…" : <><b className="font-semibold text-[#132A20]">{total.toLocaleString("en-IN")}</b> change{total === 1 ? "" : "s"}</>}
          </span>
          {chips.map((c) => (
            <span key={c.label} className="inline-flex items-center gap-1 rounded-full bg-[#173B2E]/[0.07] py-1 pl-2.5 pr-1 text-xs font-medium text-[#173B2E]">
              {c.label}
              <button type="button" onClick={c.clear} aria-label={`Remove ${c.label}`} className="rounded-full p-0.5 hover:bg-[#173B2E]/10"><X className="h-3 w-3" /></button>
            </span>
          ))}
          {chips.length > 1 && <button type="button" onClick={clearAll} className="text-xs font-medium text-[#132A20]/55 hover:text-[#173B2E] hover:underline">Clear all</button>}
          <span className="ml-auto flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => { load(); loadCounts(); }} className="h-8 rounded-lg px-2 text-[#173B2E]">
              <RefreshCw className={`h-3.5 w-3.5 sm:mr-1 ${loading ? "animate-spin" : ""}`} /><span className="hidden sm:inline">Refresh</span>
            </Button>
            {canSeeActivityLog && (
              <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/activity-log")} className="h-8 rounded-lg px-2 text-[#173B2E]">
                <Activity className="h-3.5 w-3.5 sm:mr-1" /><span className="hidden sm:inline">Activity log</span>
              </Button>
            )}
          </span>
        </div>
      </div>

      {/* ── Timeline ── */}
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3 rounded-2xl border border-black/[0.06] bg-white p-4">
              <div className="h-10 w-10 animate-pulse rounded-full bg-black/[0.06]" />
              <div className="flex-1 space-y-2"><div className="h-4 w-2/3 animate-pulse rounded bg-black/[0.06]" /><div className="h-3 w-1/3 animate-pulse rounded bg-black/[0.05]" /><div className="h-14 animate-pulse rounded-xl bg-black/[0.04]" /></div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-8 text-center text-sm text-red-700">
          <p className="font-semibold">Couldn't load the history</p>
          <p className="mt-1 text-red-600/80">{error.includes("does not exist") ? "Run the stock history SQL in Supabase first." : error}</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-black/15 bg-white px-6 py-16 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF8F3]"><History className="h-6 w-6 text-[#173B2E]/50" /></span>
          <p className="mt-4 font-semibold text-[#132A20]">{chips.length ? "Nothing matches these filters" : period === "today" ? "No changes yet today" : "No changes in this period"}</p>
          <p className="mt-1 max-w-sm text-sm text-[#132A20]/55">Edits, stock added, sales and defect moves show up here with who did it and why.</p>
          {chips.length > 0 && <Button variant="outline" onClick={clearAll} className="mt-4 h-10 rounded-xl">Clear filters</Button>}
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.day}>
              <div className="sticky top-16 z-10 -mx-1 mb-2 bg-[#FAF8F3]/95 px-1 py-1.5 backdrop-blur">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#132A20]/50">{g.day} <span className="font-normal normal-case tracking-normal text-[#132A20]/35">· {g.items.length}</span></p>
              </div>

              <ol className="relative space-y-3 before:absolute before:bottom-4 before:left-5 before:top-4 before:w-px before:bg-black/[0.08] sm:before:left-6">
                {g.items.map((r) => {
                  const src = sourceOf(r); const SrcIcon = src.icon;
                  const name = who(r);
                  const h = headline(r);
                  const lines = linesFor(r);
                  const t = totalOf(r);
                  const expanded = !!open[r.id];
                  const visible = expanded ? lines : lines.slice(0, SHOW_LINES);
                  return (
                    <li key={r.id} className="relative flex gap-3 sm:gap-4">
                      {/* Avatar on the timeline */}
                      <span className="relative z-[1] shrink-0">
                        <span className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold ring-4 ring-[#FAF8F3] sm:h-12 sm:w-12 ${avatarCls(r.actor_id)}`}>
                          {r.actor_id ? initials(r.actor_name || r.actor_email || "?") : <SrcIcon className="h-4 w-4" />}
                        </span>
                        <span className={`absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-white ${src.dot}`}>
                          <SrcIcon className="h-2.5 w-2.5 text-white" />
                        </span>
                      </span>

                      <article className="min-w-0 flex-1 rounded-2xl border border-black/[0.07] bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-black/15 sm:p-4">
                        {/* Headline */}
                        <div className="flex items-start gap-3">
                          <p className="min-w-0 flex-1 text-[15px] leading-snug text-[#132A20]/75">
                            <span className="font-semibold text-[#132A20]">{name}</span>{" "}
                            {h.verb}{h.qty ? <> <span className="font-semibold text-[#132A20]">{h.qty}</span></> : null}{h.of ? ` ${h.of}` : ""}{" "}
                            {productExists(r.product_id) ? (
                              <button type="button" onClick={() => onOpenProduct(r.product_id!)}
                                className="font-semibold text-[#173B2E] underline decoration-[#173B2E]/25 underline-offset-2 hover:decoration-[#173B2E]">
                                {r.product_name || "a product"}
                              </button>
                            ) : (
                              <span className="font-semibold text-[#132A20]">{r.product_name || "a product"}</span>
                            )}
                          </p>
                          <time dateTime={r.created_at} className="shrink-0 pt-0.5 text-xs text-[#132A20]/45">{timeLabel(r.created_at)}</time>
                        </div>

                        {/* Meta chips */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${src.chip}`}>
                            <SrcIcon className="h-3 w-3" />{src.label}
                          </span>
                          {t && t.d !== null && t.d !== 0 && r.kind !== "created" && r.kind !== "deleted" && (
                            <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${t.d > 0 ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>
                              {t.d > 0 ? <PackagePlus className="h-3 w-3" /> : <PackageMinus className="h-3 w-3" />}
                              {t.d > 0 ? "+" : "−"}{Math.abs(t.d)} · now {t.b}
                            </span>
                          )}
                          {r.kind === "created" && t?.b !== null && t?.b !== undefined && (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">Opening stock {t.b}</span>
                          )}
                          {r.category && <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF8F3] px-2 py-0.5 text-[11px] text-[#132A20]/65 ring-1 ring-black/[0.05]"><Tag className="h-3 w-3" />{r.category}</span>}
                          {(r.locations ?? []).map((l) => (
                            <span key={l} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ring-1 ${l === location ? "bg-[#F2C14E]/30 text-[#132A20] ring-[#F2C14E]" : "bg-[#FAF8F3] text-[#132A20]/65 ring-black/[0.05]"}`}>
                              <MapPin className="h-3 w-3" />{l}
                            </span>
                          ))}
                        </div>

                        {/* Why */}
                        {r.reason && (
                          <blockquote className={`mt-3 flex gap-2 rounded-xl border-l-[3px] px-3 py-2 text-sm ${
                            r.source === "unknown" ? "border-red-400 bg-red-50 text-red-800" : "border-[#F2C14E] bg-[#FAF8F3] text-[#132A20]/80"}`}>
                            <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#132A20]/30" />
                            <span className="min-w-0 break-words">{r.reason}</span>
                          </blockquote>
                        )}

                        {/* What changed: before → after */}
                        {lines.length > 0 && (
                          <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-black/[0.06]">
                            <div className="hidden grid-cols-[1fr_auto_auto_auto] gap-x-3 bg-[#FAF8F3] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#132A20]/40 sm:grid">
                              <span>Change</span><span className="w-20 text-right">Before</span><span className="w-4" /><span className="w-24">After</span>
                            </div>
                            <ul className="divide-y divide-black/[0.05]">
                              {visible.map((l, i) => (
                                <li key={i} className="grid grid-cols-1 gap-x-3 gap-y-0.5 px-3 py-2 text-sm sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
                                  <span className="min-w-0 text-[#132A20]/70">
                                    {l.label}
                                    {l.where && <span className="ml-1.5 inline-flex items-center gap-0.5 rounded bg-[#FAF8F3] px-1.5 text-[11px] text-[#132A20]/55"><MapPin className="h-2.5 w-2.5" />{l.where}</span>}
                                  </span>
                                  {l.note ? (
                                    <span className="text-[#132A20]/60 sm:col-span-3 sm:text-right">{l.note}</span>
                                  ) : (
                                    <>
                                      <span className="hidden w-20 truncate text-right text-[#132A20]/40 line-through decoration-[#132A20]/20 sm:block">{l.from ?? "—"}</span>
                                      <ArrowRight className="hidden h-3.5 w-4 text-[#132A20]/25 sm:block" />
                                      <span className="flex items-center gap-1.5 sm:w-24">
                                        <span className="text-[#132A20]/40 line-through decoration-[#132A20]/20 sm:hidden">{l.from}</span>
                                        <ArrowRight className="h-3 w-3 text-[#132A20]/25 sm:hidden" />
                                        <span className="truncate font-semibold text-[#132A20]">{l.to}</span>
                                        {typeof l.delta === "number" && l.delta !== 0 && (
                                          <span className={`text-xs font-bold ${l.delta > 0 ? "text-emerald-600" : "text-red-600"}`}>{l.delta > 0 ? "+" : "−"}{Math.abs(l.delta)}</span>
                                        )}
                                      </span>
                                    </>
                                  )}
                                </li>
                              ))}
                            </ul>
                            {lines.length > SHOW_LINES && (
                              <button type="button" onClick={() => setOpen((o) => ({ ...o, [r.id]: !expanded }))}
                                className="flex w-full items-center justify-center gap-1 border-t border-black/[0.05] bg-[#FAF8F3]/60 py-1.5 text-xs font-medium text-[#173B2E] hover:bg-[#FAF8F3]">
                                {expanded ? <>Show less <ChevronUp className="h-3.5 w-3.5" /></> : <>Show {lines.length - SHOW_LINES} more <ChevronDown className="h-3.5 w-3.5" /></>}
                              </button>
                            )}
                          </div>
                        )}

                        {r.actor_email && r.actor_id !== currentUserId && (
                          <p className="mt-2 truncate text-[11px] text-[#132A20]/40">{r.actor_email}</p>
                        )}
                      </article>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}

          {/* ── Pages ── */}
          <nav aria-label="Pages" className="flex flex-col items-center gap-3 rounded-2xl border border-black/[0.08] bg-white px-3 py-3 sm:flex-row sm:justify-between">
            <p className="text-sm text-[#132A20]/55">
              <b className="font-semibold text-[#132A20]">{((page - 1) * pageSize + 1).toLocaleString("en-IN")}–{Math.min(page * pageSize, total).toLocaleString("en-IN")}</b> of {total.toLocaleString("en-IN")}
            </p>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg" disabled={page <= 1} onClick={() => goPage(page - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
              {pageList.map((n, i) => n === "…" ? (
                <span key={`e${i}`} className="w-6 text-center text-sm text-[#132A20]/35">…</span>
              ) : (
                <button key={n} type="button" onClick={() => goPage(n)} aria-current={n === page ? "page" : undefined}
                  className={`h-9 min-w-[36px] rounded-lg px-2 text-sm font-medium transition-colors ${n === page ? "bg-[#173B2E] text-white" : "text-[#132A20]/70 hover:bg-black/[0.05]"}`}>
                  {n}
                </button>
              ))}
              <Button variant="outline" size="icon" className="h-9 w-9 rounded-lg" disabled={page >= pages} onClick={() => goPage(page + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
            </div>
            <label className="flex items-center gap-2 text-sm text-[#132A20]/55">
              Per page
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="h-9 w-[76px] rounded-lg"><SelectValue /></SelectTrigger>
                <SelectContent>{PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </label>
          </nav>
        </div>
      )}
    </section>
  );
}