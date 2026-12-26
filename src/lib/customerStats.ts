// 📁 safesight/src/lib/customerStats.ts
// Customer fields (B2B / B2C, GST, credit terms) and each customer's invoice history:
// totals, dues, overdue, ageing and products bought. An invoice belongs to the customer it was
// made for (customer_id); an older invoice with no customer is matched by email or name.
import { supabase } from "@/integrations/supabase/client";
import { loadInvoices } from "@/lib/invoiceData";

// ── Customer record ─────────────────────────────────────────────────────────
export type CustomerType = "b2c" | "b2b";

export interface CustomerRecord {
  id: string;
  name: string;
  email: string | null;
  phone?: string | null;
  address?: string | null;
  created_at?: string;
  customer_type?: CustomerType | null;
  category?: string | null;
  company_name?: string | null;
  contact_person?: string | null;
  gstin?: string | null;
  pan?: string | null;
  state?: string | null;
  city?: string | null;
  pincode?: string | null;
  credit_limit?: number | null;
  payment_terms?: number | null;
  notes?: string | null;
}

/** A customers table row → CustomerRecord (the table calls the B2B / B2C field "kind") */
export const toCustomerRecord = (r: any): CustomerRecord => ({
  ...r,
  email: r.email ?? null,
  customer_type: r.kind === "b2b" ? "b2b" : "b2c",
  credit_limit: r.credit_limit === null || r.credit_limit === undefined ? null : Number(r.credit_limit),
});

/** CustomerRecord fields → a customers table row */
export const toCustomerRow = (c: Partial<CustomerRecord>) => {
  const { customer_type, id: _id, created_at: _c, ...rest } = c as any;
  delete rest.kind; delete rest.updated_at; delete rest.created_by; delete rest.user_id;
  return { ...rest, ...(customer_type ? { kind: customer_type } : {}) };
};

/** Every customer (or one, by id), by name */
export async function loadCustomers(id?: string): Promise<CustomerRecord[]> {
  const rows = await fetchPaged<any>((from, to) => {
    let q = supabase.from("customers").select("*");
    if (id) q = q.eq("id", id);
    return q.order("name").order("id").range(from, to);
  });
  return rows.map(toCustomerRecord);
}

export const CUSTOMER_TYPES: { value: CustomerType; label: string; hint: string }[] = [
  { value: "b2c", label: "B2C", hint: "Individual / walk-in customer" },
  { value: "b2b", label: "B2B", hint: "Registered business (GST)" },
];

export const CATEGORIES = [
  { value: "retail", label: "Retail" },
  { value: "wholesale", label: "Wholesale" },
  { value: "dealer", label: "Dealer / Reseller" },
  { value: "distributor", label: "Distributor" },
  { value: "corporate", label: "Corporate" },
  { value: "government", label: "Government" },
  { value: "institution", label: "School / Institution" },
  { value: "export", label: "Export" },
  { value: "other", label: "Other" },
];
export const categoryLabel = (v?: string | null) => CATEGORIES.find((c) => c.value === v)?.label ?? "";

// ── GST helpers ─────────────────────────────────────────────────────────────
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const isValidGstin = (g: string) => GSTIN_RE.test(g.trim().toUpperCase());
export const isValidPan = (p: string) => PAN_RE.test(p.trim().toUpperCase());

/** GST state codes → state names (used to fill "Place of supply" from a GSTIN) */
const GST_STATE: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh",
};
export const stateFromGstin = (g: string): string | null => GST_STATE[g.trim().slice(0, 2)] ?? null;
/** PAN is characters 3–12 of a GSTIN */
export const panFromGstin = (g: string): string | null => (isValidGstin(g) ? g.trim().toUpperCase().slice(2, 12) : null);

// ── Invoices ────────────────────────────────────────────────────────────────
export interface InvoiceLite {
  id: string;
  customer_id?: string | null;
  /** Money received so far (cash + online) */
  amount_paid?: number | null;
  invoice_number: string;
  date: string;
  created_at: string;
  customer_name: string;
  customer_email: string | null;
  total: number;
  payment_status: "Paid" | "Unpaid" | "Partial" | null;
  payment_mode: string | null;
  online_amount: number | null;
  cash_amount: number | null;
  number_of_days: number | null;
  items?: any;
  subtotal?: number | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
  discount?: number | null;
}

/**
 * Runs a Supabase query page by page (the API returns at most 1000 rows per request)
 * so large companies never get a silently cut-off list.
 */
export async function fetchPaged<T>(build: (from: number, to: number) => any, max = 100_000): Promise<T[]> {
  const out: T[] = [];
  const page = 1000;
  for (let from = 0; from < max; from += page) {
    const { data, error } = await build(from, from + page - 1);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < page) break;
  }
  return out;
}

/** Per-customer totals from the database (v_customer_balances). null if they can't be read. */
export async function fetchCustomerSummaries(): Promise<Map<string, CustomerStats> | null> {
  try {
    const rows = await fetchPaged<any>((from, to) =>
      supabase.from("v_customer_balances").select("*").order("customer_id").range(from, to));
    const m = new Map<string, CustomerStats>();
    for (const r of rows) {
      m.set(r.customer_id, {
        ...emptyStats(),
        count: Number(r.invoice_count) || 0,
        billed: Number(r.billed) || 0,
        paid: Number(r.paid) || 0,
        due: Number(r.due) || 0,
        partialCount: Number(r.partial_count) || 0,
        overdue: Number(r.overdue) || 0,
        overdueCount: Number(r.overdue_count) || 0,
        lastDate: r.last_invoice_date ?? null,
      });
    }
    return m;
  } catch (err) {
    console.warn("[customers] v_customer_balances unavailable, falling back to loading invoices:", err);
    return null;
  }
}

/** Every invoice you're allowed to see */
export async function fetchAllInvoices(): Promise<InvoiceLite[]> {
  return (await loadInvoices({ locations: [] })) as unknown as InvoiceLite[];
}

const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();
/**
 * Only a real email address can link invoices to a customer. Placeholders like "NA", "-", "none"
 * or "na@na.com" are shared by many customers and would merge their invoices together.
 */
const PLACEHOLDER = /^(na|n\/a|nil|none|no|null|test|abc|xyz|example|noemail|no-?mail)$/;
export const realEmail = (s?: string | null): string => {
  const e = norm(s);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return "";
  const [user, domain] = e.split("@");
  if (PLACEHOLDER.test(user) || PLACEHOLDER.test(domain.split(".")[0])) return "";
  return e;
};

/** Looks invoices up by customer: their own invoices, plus older ones with no customer that match by email or name */
export function indexInvoices(invoices: InvoiceLite[]) {
  const byId = new Map<string, InvoiceLite[]>();
  const byEmail = new Map<string, InvoiceLite[]>();
  const byName = new Map<string, InvoiceLite[]>();
  for (const inv of invoices) {
    if (inv.customer_id) { (byId.get(inv.customer_id) ?? byId.set(inv.customer_id, []).get(inv.customer_id)!).push(inv); continue; }
    const e = realEmail(inv.customer_email);
    if (e) (byEmail.get(e) ?? byEmail.set(e, []).get(e)!).push(inv);
    const n = norm(inv.customer_name);
    if (n) (byName.get(n) ?? byName.set(n, []).get(n)!).push(inv);
  }
  return (c: Pick<CustomerRecord, "name" | "email"> & { id?: string }): InvoiceLite[] => {
    const seen = new Set<string>();
    const res: InvoiceLite[] = [];
    for (const inv of [
      ...(c.id ? byId.get(c.id) ?? [] : []),
      ...(realEmail(c.email) ? byEmail.get(realEmail(c.email)) ?? [] : []),
      ...(byName.get(norm(c.name)) ?? []),
    ]) {
      if (!seen.has(inv.id)) { seen.add(inv.id); res.push(inv); }
    }
    return res.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  };
}

// ── Money ───────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const dateMs = (s: string) => new Date(`${s}T00:00:00`).getTime();

export const isOpen = (i: InvoiceLite) => i.payment_status !== "Paid";
export const dueDateOf = (i: InvoiceLite, terms?: number | null) => {
  const days = i.number_of_days || terms || 0;
  return days ? dateMs(i.date) + days * DAY : null;
};
export const isOverdue = (i: InvoiceLite, terms?: number | null) => {
  const d = dueDateOf(i, terms);
  return isOpen(i) && d !== null && !isNaN(d) && d < today0();
};
/** Money received so far, split by mode */
const received = (i: InvoiceLite) => ({ online: Number(i.online_amount) || 0, cash: Number(i.cash_amount) || 0 });
/** What has been paid on an invoice */
const paidOf = (i: InvoiceLite) =>
  i.amount_paid !== undefined && i.amount_paid !== null ? Number(i.amount_paid) || 0 : i.payment_status === "Paid" ? Number(i.total) || 0 : 0;

export interface CustomerStats {
  count: number;
  billed: number;
  paid: number;
  due: number;            // what is still owed on Unpaid + Partial invoices
  partialCount: number;
  overdue: number;
  overdueCount: number;
  firstDate: string | null;
  lastDate: string | null;
  avgInvoice: number;
  online: number;
  cash: number;
  overLimit: boolean;
  /** Open amounts by days since the invoice date */
  ageing: { label: string; amount: number }[];
}

export const emptyStats = (): CustomerStats => ({
  count: 0, billed: 0, paid: 0, due: 0, partialCount: 0, overdue: 0, overdueCount: 0,
  firstDate: null, lastDate: null, avgInvoice: 0, online: 0, cash: 0, overLimit: false,
  ageing: [{ label: "0–30 days", amount: 0 }, { label: "31–60 days", amount: 0 }, { label: "61–90 days", amount: 0 }, { label: "90+ days", amount: 0 }],
});

export function statsFor(invoices: InvoiceLite[], c?: Pick<CustomerRecord, "credit_limit" | "payment_terms">): CustomerStats {
  const terms = c?.payment_terms ?? null;
  let billed = 0, paid = 0, due = 0, overdue = 0, overdueCount = 0, partialCount = 0, online = 0, cash = 0;
  const ageing = [
    { label: "0–30 days", amount: 0 }, { label: "31–60 days", amount: 0 },
    { label: "61–90 days", amount: 0 }, { label: "90+ days", amount: 0 },
  ];
  const now = today0();
  for (const i of invoices) {
    const t = Number(i.total) || 0;
    const p = Math.min(paidOf(i), t);
    billed += t;
    paid += p;
    const r = received(i); online += r.online; cash += r.cash;
    if (i.payment_status !== "Paid") {
      const left = t - p;
      due += left;
      if (i.payment_status === "Partial") partialCount++;
      if (isOverdue(i, terms)) { overdue += left; overdueCount++; }
      const age = Math.floor((now - dateMs(i.date)) / DAY);
      ageing[age > 90 ? 3 : age > 60 ? 2 : age > 30 ? 1 : 0].amount += left;
    }
  }
  const dates = invoices.map((i) => i.date).filter(Boolean).sort();
  return {
    count: invoices.length, billed, paid, due, partialCount, overdue, overdueCount,
    firstDate: dates[0] ?? null, lastDate: dates[dates.length - 1] ?? null,
    avgInvoice: invoices.length ? billed / invoices.length : 0,
    online, cash,
    overLimit: !!c?.credit_limit && due > c.credit_limit,
    ageing,
  };
}

// ── Products bought ─────────────────────────────────────────────────────────
export interface ProductLine { name: string; qty: number; amount: number; times: number; lastDate: string }

const itemsOf = (i: InvoiceLite): any[] => {
  if (Array.isArray(i.items)) return i.items;
  if (typeof i.items === "string") { try { const v = JSON.parse(i.items); return Array.isArray(v) ? v : []; } catch { return []; } }
  return [];
};

export function productsBought(invoices: InvoiceLite[]): ProductLine[] {
  const map = new Map<string, ProductLine>();
  for (const inv of invoices) {
    for (const it of itemsOf(inv)) {
      const name = String(it?.description ?? "").trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const qty = Number(it?.quantity) || 0;
      const amount = Number(it?.amount ?? qty * (Number(it?.unitPrice) || 0)) || 0;
      const p = map.get(key) ?? { name, qty: 0, amount: 0, times: 0, lastDate: inv.date };
      p.qty += qty; p.amount += amount; p.times += 1;
      if (inv.date > p.lastDate) p.lastDate = inv.date;
      map.set(key, p);
    }
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount);
}

/** Billed per month for the last `n` months, oldest first */
export function monthly(invoices: InvoiceLite[], n = 12): { key: string; label: string; amount: number }[] {
  const out: { key: string; label: string; amount: number }[] = [];
  const d = new Date(); d.setDate(1);
  for (let k = n - 1; k >= 0; k--) {
    const m = new Date(d.getFullYear(), d.getMonth() - k, 1);
    const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, "0")}`;
    out.push({ key, label: m.toLocaleDateString("en-IN", { month: "short" }), amount: 0 });
  }
  const idx = new Map(out.map((o, i) => [o.key, i]));
  for (const i of invoices) {
    const j = idx.get((i.date ?? "").slice(0, 7));
    if (j !== undefined) out[j].amount += Number(i.total) || 0;
  }
  return out;
}

export const inr = (n: number) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`;
export const niceDate = (s?: string | null) =>
  s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";