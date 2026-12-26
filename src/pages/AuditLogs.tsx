// src/pages/AuditLogs.tsx
// Activity log written for people, not databases: every entry reads as a sentence,
// changes show as "before → after", reasons are shown next to the change.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { usePermissions } from "@/hooks/usePermissions";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  RefreshCw, ScrollText, MessageSquareText, Package, FileText, Users, Truck, Wallet, UserCog,
  Settings, ArrowLeftRight, AlertTriangle, Plus, Pencil, Trash2, Search, X, ChevronDown, ChevronRight,
  Lock, Clock, Receipt, ShoppingCart, ExternalLink, Activity, SlidersHorizontal, PackagePlus, PackageMinus, FileSpreadsheet, Loader2,
} from "lucide-react";

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────
interface AuditLog {
  id: string;
  created_at: string;
  table_name: string;
  record_id: string | null;
  action: "INSERT" | "UPDATE" | "DELETE";
  actor_id: string | null;
  actor_email: string | null;
  company_owner_id: string | null;
  old_data: Record<string, any> | null;
  new_data: Record<string, any> | null;
  changed_fields: string[] | null;
}

type DefectAction = "to_defect" | "to_normal" | "write_off" | "add";

interface DefectLog {
  id: string;
  created_at: string;
  product_id: string | null;
  product_name: string | null;
  variant_label: string | null;
  location: string;
  action: DefectAction;
  quantity: number;
  reason: string | null;
  created_by: string | null;
}

interface Change {
  label?: string;
  before?: string;
  after?: string;
  text?: string; // a change that is easier to say in words ("Photos changed")
}

type FeedItem =
  | { kind: "audit"; id: string; at: string; log: AuditLog; defects: DefectLog[]; soldVia?: string | null }
  | { kind: "defect"; id: string; at: string; d: DefectLog };

// ─────────────────────────────────────────────────────────────────────────────
// Plain-language dictionary
// ─────────────────────────────────────────────────────────────────────────────
const PAGE_SIZE = 40;

const TABLE_INFO: Record<string, { thing: string; icon: typeof Package; tint: string }> = {
  inventory_products: { thing: "product", icon: Package, tint: "bg-emerald-50 text-emerald-700" },
  inventory_stock_movements: { thing: "stock movement", icon: ArrowLeftRight, tint: "bg-emerald-50 text-emerald-700" },
  invoices: { thing: "invoice", icon: FileText, tint: "bg-sky-50 text-sky-700" },
  saved_invoices: { thing: "saved invoice", icon: FileText, tint: "bg-sky-50 text-sky-700" },
  bulk_invoice_items: { thing: "bulk invoice item", icon: FileText, tint: "bg-sky-50 text-sky-700" },
  purchase_invoices: { thing: "purchase bill", icon: ShoppingCart, tint: "bg-violet-50 text-violet-700" },
  suppliers: { thing: "supplier", icon: Truck, tint: "bg-violet-50 text-violet-700" },
  customers: { thing: "customer", icon: Users, tint: "bg-indigo-50 text-indigo-700" },
  cashbook_entries: { thing: "cashbook entry", icon: Wallet, tint: "bg-amber-50 text-amber-700" },
  employees: { thing: "employee", icon: UserCog, tint: "bg-rose-50 text-rose-700" },
  user_roles: { thing: "team role", icon: UserCog, tint: "bg-rose-50 text-rose-700" },
  signup_requests: { thing: "signup request", icon: UserCog, tint: "bg-rose-50 text-rose-700" },
  profiles: { thing: "profile", icon: UserCog, tint: "bg-rose-50 text-rose-700" },
  business_settings: { thing: "business settings", icon: Settings, tint: "bg-gray-100 text-gray-700" },
};
const tableInfo = (t: string) =>
  TABLE_INFO[t] ?? { thing: t.replace(/_/g, " ").replace(/s$/, ""), icon: Receipt, tint: "bg-gray-100 text-gray-700" };

const AREAS: { key: string; label: string; tables?: string[]; defects?: boolean }[] = [
  { key: "all", label: "Everything", defects: true },
  { key: "products", label: "Products & stock", tables: ["inventory_products", "inventory_stock_movements"], defects: true },
  { key: "sales", label: "Invoices", tables: ["invoices", "saved_invoices", "bulk_invoice_items"] },
  { key: "purchases", label: "Purchases", tables: ["purchase_invoices", "suppliers"] },
  { key: "customers", label: "Customers", tables: ["customers"] },
  { key: "money", label: "Cashbook", tables: ["cashbook_entries"] },
  { key: "team", label: "Team", tables: ["employees", "user_roles", "signup_requests", "profiles"] },
  { key: "settings", label: "Settings", tables: ["business_settings"] },
];

const ACTIONS = [
  { key: "all", label: "All changes" },
  { key: "INSERT", label: "Added" },
  { key: "UPDATE", label: "Edited" },
  { key: "DELETE", label: "Deleted" },
];

const RANGES = [
  { key: "any", label: "Any time" },
  { key: "today", label: "Today" },
  { key: "7", label: "Last 7 days" },
  { key: "30", label: "Last 30 days" },
  { key: "custom", label: "Pick dates" },
];

type StockKind = "any" | "added" | "modified" | "reduced" | "sold" | "defect" | "noreason" | "manual";
const STOCK_KINDS: { key: StockKind; label: string }[] = [
  { key: "any", label: "Any" },
  { key: "added", label: "Stock added" },
  { key: "modified", label: "Stock modified" },
  { key: "reduced", label: "Stock reduced" },
  { key: "sold", label: "Sold on invoice" },
  { key: "defect", label: "Defect" },
  { key: "noreason", label: "⚠ No reason given" },
  { key: "manual", label: "Manual items (not deducted)" },
];

// Invoice lines typed by hand (not linked to inventory) — their stock was never deducted
const manualItemsOf = (l: AuditLog): { items: any[]; reason: string | null } | null => {
  if (l.table_name !== "saved_invoices" || l.action !== "INSERT") return null;
  const raw = l.new_data?.items;
  let items: any[] = [];
  try { items = typeof raw === "string" ? JSON.parse(raw) : Array.isArray(raw) ? raw : []; } catch { items = []; }
  const manual = items.filter((it) => !it?.inventoryProductId && String(it?.description ?? "").trim());
  if (manual.length === 0) return null;
  const reason = l.new_data?.manual_items_reason;
  return { items: manual, reason: typeof reason === "string" && reason.trim() ? reason : null };
};

// The reason saved with a stock change (inventory_products.stock_change_reason)
const SOURCE_LABEL: Record<string, string> = {
  invoice: "Sale", restock: "Stock added", edit: "Edited", defect: "Defect stock",
  create: "New product", import: "CSV import", purchase: "Purchase", unknown: "No reason given",
};
const stockReason = (l: AuditLog): { text: string; source: string } | null => {
  if (l.table_name !== "inventory_products") return null;
  const d = l.new_data;
  if (!d || !d.stock_change_reason) return null;
  if (l.action === "UPDATE" && !(l.changed_fields || []).some((f) => f === "stock_change_at" || f === "stock_change_reason")) return null;
  return { text: String(d.stock_change_reason), source: String(d.stock_change_source || "unknown") };
};
const STOCK_TABLES = ["inventory_products", "inventory_stock_movements"];

// Columns nobody needs to read
const HIDDEN = new Set([
  "id", "user_id", "owner_id", "company_owner_id", "created_at", "updated_at",
  "last_edited_by", "last_edited_at", "last_edit_note", "created_by_user", "search_vector",
  "stock_change_reason", "stock_change_source", "stock_change_at",
]);

const FIELD_LABELS: Record<string, string> = {
  name: "Name", description: "Description", sku: "SKU", unit_price: "Price", cost_price: "Cost price",
  rate: "Internal rate", current_stock: "Total stock", min_stock_level: "Low-stock alert at",
  max_stock_level: "Max stock", unit: "Unit", category: "Category", barcode: "Barcode", hsn_code: "HSN code",
  photo_url: "Photos", variants: "Variants", is_active: "Active", invoice_number: "Invoice no.",
  customer_name: "Customer", supplier_name: "Supplier", status: "Status", payment_status: "Payment status",
  payment_mode: "Paid via", due_date: "Due date", invoice_date: "Invoice date", total_amount: "Total",
  grand_total: "Grand total", subtotal: "Subtotal", tax_amount: "Tax", email: "Email", phone: "Phone",
  address: "Address", gst_number: "GST number", gstin: "GSTIN", role: "Role", full_name: "Name",
  business_name: "Business name", entry_type: "Type", amount: "Amount", entry_date: "Date",
  quantity: "Quantity", movement_type: "Movement", reason: "Reason", notes: "Notes", salary: "Salary",
  stock_quantity: "Stock", online_amount: "GPay amount", cash_amount: "Cash amount",
  number_of_days: "Due in (days)", tax_rate: "Tax rate", discount: "Discount", items: "Items", date: "Date",
  customer_phone: "Customer phone", customer_email: "Customer email", customer_address: "Customer address",
  customer_gstin: "Customer GSTIN", customer_state: "Customer state", shipping_same_as_billing: "Ship to billing address",
  shipping_name: "Ship to", shipping_address: "Shipping address", created_by: "Created by",
};
// Shown as percentages, never as rupees
const PERCENT_FIELDS = new Set(["tax_rate", "discount_percent"]);
// Long, repeated invoice fields that only add noise to a summary
const SUMMARY_SKIP = new Set([
  "business_name", "business_address", "business_phone", "seal_url", "signature_url",
  "payment_instructions", "thank_you_note", "upi_id", "bank_name", "account_number", "ifsc_code",
  "manual_items_reason",
]);
// Which facts to show first when something is added or deleted
const KEY_FIELDS: Record<string, string[]> = {
  saved_invoices: ["invoice_number", "customer_name", "date", "total", "payment_status", "payment_mode", "online_amount", "cash_amount"],
  invoices: ["invoice_number", "customer_name", "date", "total", "payment_status"],
  purchase_invoices: ["invoice_number", "supplier_name", "date", "total", "payment_status"],
  inventory_products: ["name", "category", "unit_price", "cost_price", "current_stock", "unit"],
  customers: ["name", "phone", "email", "state", "gstin"],
  suppliers: ["name", "phone", "email", "state"],
  cashbook_entries: ["entry_type", "amount", "description", "payment_mode", "entry_date"],
};
const fieldLabel = (k: string) => FIELD_LABELS[k] ?? k.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

const MONEY_RE = /(price|amount|total|cost|rate|subtotal|tax|balance|paid|due_amount|salary|discount)/i;
// Fields that name the record, in order of preference
const TITLE_FIELDS = ["name", "product_name", "invoice_number", "customer_name", "supplier_name", "full_name", "business_name", "email", "description", "title", "role"];

const formatValue = (key: string, v: any): string => {
  if (v === null || v === undefined || v === "") return "empty";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (PERCENT_FIELDS.has(key)) return `${Number(v) || 0}%`;
  if ((typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v))) && MONEY_RE.test(key)) {
    return `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  }
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T|$)/.test(v)) {
    const d = new Date(v);
    if (!isNaN(d.getTime())) {
      return v.length > 10
        ? d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })
        : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    }
  }
  if (typeof v === "object") return Array.isArray(v) ? `${v.length} item${v.length === 1 ? "" : "s"}` : "details";
  const s = String(v);
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
};

const parseJSON = (v: any): any => {
  if (typeof v !== "string") return v;
  try { return JSON.parse(v); } catch { return v; }
};

const money = (n: any) => `₹${(Number(n) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const isInvoiceTable = (t: string) => t === "saved_invoices" || t === "invoices" || t === "purchase_invoices";

const recordTitle = (l: AuditLog): string | null => {
  const data = l.new_data || l.old_data || {};
  if (isInvoiceTable(l.table_name) && data.invoice_number) {
    return `#${data.invoice_number}`;
  }
  for (const f of TITLE_FIELDS) {
    const v = data[f];
    if (typeof v === "string" && v.trim()) return v.trim().length > 60 ? `${v.trim().slice(0, 57)}…` : v.trim();
  }
  return null;
};

// ── Variants (stored as JSON) → readable changes ─────────────────────────────
const VARIANT_CORE = new Set(["id", "stock_quantity", "unit_price", "cost_price", "hsn_code", "min_stock_level", "stock_by_location"]);
const variantName = (v: any) =>
  Object.entries(v || {})
    .filter(([k, val]) => !VARIANT_CORE.has(k) && val !== "" && val !== null && val !== undefined && typeof val !== "object")
    .slice(0, 3).map(([, val]) => String(val)).join(" / ") || "Default";

const diffVariants = (oldRaw: any, newRaw: any): Change[] => {
  const oldArr: any[] = Array.isArray(parseJSON(oldRaw)) ? parseJSON(oldRaw) : [];
  const newArr: any[] = Array.isArray(parseJSON(newRaw)) ? parseJSON(newRaw) : [];
  const keyOf = (v: any, i: number) => String(v?.id ?? `#${i}`);
  const oldMap = new Map(oldArr.map((v, i) => [keyOf(v, i), v]));
  const newMap = new Map(newArr.map((v, i) => [keyOf(v, i), v]));
  const many = Math.max(oldArr.length, newArr.length) > 1;
  const out: Change[] = [];

  newMap.forEach((nv, k) => { if (!oldMap.has(k)) out.push({ text: `Added variant “${variantName(nv)}”` }); });
  oldMap.forEach((ov, k) => { if (!newMap.has(k)) out.push({ text: `Removed variant “${variantName(ov)}”` }); });

  newMap.forEach((nv, k) => {
    const ov = oldMap.get(k);
    if (!ov) return;
    const prefix = many ? `${variantName(nv)} · ` : "";

    for (const f of ["unit_price", "cost_price", "min_stock_level", "hsn_code"]) {
      if (String(ov[f] ?? "") !== String(nv[f] ?? "")) {
        out.push({ label: `${prefix}${fieldLabel(f)}`, before: formatValue(f, ov[f]), after: formatValue(f, nv[f]) });
      }
    }

    const oLoc = ov.stock_by_location && typeof ov.stock_by_location === "object" ? ov.stock_by_location : {};
    const nLoc = nv.stock_by_location && typeof nv.stock_by_location === "object" ? nv.stock_by_location : {};
    const locs = Array.from(new Set([...Object.keys(oLoc), ...Object.keys(nLoc)]));
    if (locs.length > 0) {
      locs.forEach((loc) => {
        const a = Number(oLoc[loc] ?? 0) || 0, b = Number(nLoc[loc] ?? 0) || 0;
        if (a !== b) out.push({ label: `${prefix}Stock at ${loc}`, before: String(a), after: String(b) });
      });
    } else if (Number(ov.stock_quantity ?? 0) !== Number(nv.stock_quantity ?? 0)) {
      out.push({ label: `${prefix}Stock`, before: String(ov.stock_quantity ?? 0), after: String(nv.stock_quantity ?? 0) });
    }

    Object.keys({ ...ov, ...nv }).forEach((f) => {
      if (VARIANT_CORE.has(f)) return;
      if (String(ov[f] ?? "") !== String(nv[f] ?? "")) {
        out.push({ label: `${prefix}${fieldLabel(f)}`, before: formatValue(f, ov[f]), after: formatValue(f, nv[f]) });
      }
    });
  });
  return out;
};

// ── Invoice line items (stored as JSON) ──────────────────────────────────────
const parseItems = (raw: any): any[] => {
  const v = parseJSON(raw);
  return Array.isArray(v) ? v : [];
};
const itemName = (it: any) => String(it?.description ?? "Item").split("\n")[0].trim() || "Item";
const itemLine = (it: any) =>
  `${itemName(it)} × ${Number(it?.quantity) || 0} — ${money(it?.amount ?? (Number(it?.quantity) || 0) * (Number(it?.unitPrice) || 0))}`;

const diffItems = (oldRaw: any, newRaw: any): Change[] => {
  const a = parseItems(oldRaw), b = parseItems(newRaw);
  const key = (it: any, i: number) => String(it?.id ?? `#${i}`);
  const am = new Map(a.map((it, i) => [key(it, i), it]));
  const bm = new Map(b.map((it, i) => [key(it, i), it]));
  const out: Change[] = [];
  bm.forEach((it, k) => { if (!am.has(k)) out.push({ text: `Added item: ${itemLine(it)}` }); });
  am.forEach((it, k) => { if (!bm.has(k)) out.push({ text: `Removed item: ${itemLine(it)}` }); });
  bm.forEach((it, k) => {
    const o = am.get(k);
    if (!o) return;
    if (Number(o.quantity) !== Number(it.quantity)) out.push({ label: `${itemName(it)} · Qty`, before: String(o.quantity ?? 0), after: String(it.quantity ?? 0) });
    if (Number(o.unitPrice) !== Number(it.unitPrice)) out.push({ label: `${itemName(it)} · Price`, before: money(o.unitPrice), after: money(it.unitPrice) });
  });
  return out;
};

// ── One audit row → list of readable changes ─────────────────────────────────
const describeChanges = (l: AuditLog): Change[] => {
  if (l.action === "UPDATE") {
    const changed = (l.changed_fields || []).filter((f) => !HIDDEN.has(f));
    const out: Change[] = [];
    changed.forEach((f) => {
      if (f === "variants") { out.push(...diffVariants(l.old_data?.variants, l.new_data?.variants)); return; }
      if (f === "photo_url") { out.push({ text: "Photos changed" }); return; }
      if (f === "items") { out.push(...diffItems(l.old_data?.items, l.new_data?.items)); return; }
      if (f === "current_stock" && changed.includes("variants")) return; // the variant lines already explain it
      out.push({ label: fieldLabel(f), before: formatValue(f, l.old_data?.[f]), after: formatValue(f, l.new_data?.[f]) });
    });
    return out;
  }
  // Added / deleted: show the main facts about the record, most useful first
  const data = (l.action === "INSERT" ? l.new_data : l.old_data) || {};
  const usable = (k: string, v: any) =>
    !HIDDEN.has(k) && !SUMMARY_SKIP.has(k) && k !== "variants" && k !== "photo_url" && k !== "items" &&
    v !== null && v !== undefined && v !== "" && typeof v !== "object" && !(typeof v === "number" && v === 0 && /amount/.test(k));
  const preferred = (KEY_FIELDS[l.table_name] ?? []).filter((k) => usable(k, data[k]));
  const rest = Object.keys(data).filter((k) => !preferred.includes(k) && usable(k, data[k]));
  const facts: Change[] = [...preferred, ...rest].slice(0, 7).map((k) => ({ label: fieldLabel(k), after: formatValue(k, data[k]) }));
  const items = parseItems(data.items);
  if (items.length) {
    facts.push({ text: `${items.length} item${items.length === 1 ? "" : "s"}: ${items.slice(0, 3).map(itemLine).join(" · ")}${items.length > 3 ? ` · +${items.length - 3} more` : ""}` });
  }
  return facts;
};

// ── Before / after snapshot of a record ──────────────────────────────────────
interface CompareRow { label: string; before: string; after: string; changed: boolean; section: string }

const compareRows = (l: AuditLog): CompareRow[] => {
  const oldD = l.old_data || {}, newD = l.new_data || {};
  const changedSet = new Set(l.changed_fields || []);
  const rows: CompareRow[] = [];

  // 1) The record's own fields — key ones first
  const scalar = (k: string) => {
    const v = newD[k] ?? oldD[k];
    return !HIDDEN.has(k) && !SUMMARY_SKIP.has(k) && !["variants", "photo_url", "items"].includes(k) && (v === null || v === undefined || typeof v !== "object");
  };
  const keys = Array.from(new Set([...Object.keys(oldD), ...Object.keys(newD)])).filter(scalar);
  const pref = (KEY_FIELDS[l.table_name] ?? []).filter((k) => keys.includes(k));
  [...pref, ...keys.filter((k) => !pref.includes(k))].forEach((k) => {
    const isStock = k === "current_stock" && l.table_name === "inventory_products";
    const before = isStock ? String(productUnits(oldD)) : formatValue(k, oldD[k]);
    const after = isStock ? String(productUnits(newD)) : formatValue(k, newD[k]);
    rows.push({ label: fieldLabel(k), before, after, changed: isStock ? before !== after : changedSet.has(k), section: "Details" });
  });
  if (changedSet.has("photo_url")) {
    const count = (v: any) => { const p = parseJSON(v); return Array.isArray(p) ? p.length : v ? 1 : 0; };
    rows.push({ label: "Photos", before: `${count(oldD.photo_url)} photo(s)`, after: `${count(newD.photo_url)} photo(s)`, changed: true, section: "Details" });
  }

  // 2) Variants: price + stock at each location
  const oldV: any[] = Array.isArray(parseJSON(oldD.variants)) ? parseJSON(oldD.variants) : [];
  const newV: any[] = Array.isArray(parseJSON(newD.variants)) ? parseJSON(newD.variants) : [];
  if (oldV.length || newV.length) {
    const keyOf = (v: any, i: number) => String(v?.id ?? `#${i}`);
    const om = new Map(oldV.map((v, i) => [keyOf(v, i), v]));
    const nm = new Map(newV.map((v, i) => [keyOf(v, i), v]));
    const order = [...nm.keys(), ...[...om.keys()].filter((k) => !nm.has(k))];
    const many = order.length > 1;
    order.forEach((k) => {
      const ov = om.get(k), nv = nm.get(k);
      const name = variantName(nv ?? ov);
      const section = many ? `Variant · ${name}` : "Stock & pricing";
      if (!ov) rows.push({ label: "Variant", before: "—", after: "Added", changed: true, section });
      if (!nv) rows.push({ label: "Variant", before: "Existed", after: "Removed", changed: true, section });
      const val = (v: any, f: string) => (v ? formatValue(f, v[f]) : "—");
      ["unit_price", "cost_price", "min_stock_level", "hsn_code"].forEach((f) => {
        const b = val(ov, f), a = val(nv, f);
        rows.push({ label: fieldLabel(f), before: b, after: a, changed: b !== a, section });
      });
      const oLoc = ov?.stock_by_location && typeof ov.stock_by_location === "object" ? ov.stock_by_location : {};
      const nLoc = nv?.stock_by_location && typeof nv.stock_by_location === "object" ? nv.stock_by_location : {};
      const locs = Array.from(new Set([...Object.keys(oLoc), ...Object.keys(nLoc)]));
      if (locs.length) {
        locs.forEach((loc) => {
          const b = ov ? String(Number(oLoc[loc] ?? 0) || 0) : "—", a = nv ? String(Number(nLoc[loc] ?? 0) || 0) : "—";
          rows.push({ label: `Stock at ${loc}`, before: b, after: a, changed: b !== a, section });
        });
      } else {
        const b = ov ? String(ov.stock_quantity ?? 0) : "—", a = nv ? String(nv.stock_quantity ?? 0) : "—";
        rows.push({ label: "Stock", before: b, after: a, changed: b !== a, section });
      }
      Object.keys({ ...(ov || {}), ...(nv || {}) }).forEach((f) => {
        if (VARIANT_CORE.has(f)) return;
        const b = val(ov, f), a = val(nv, f);
        rows.push({ label: fieldLabel(f), before: b, after: a, changed: b !== a, section });
      });
    });
  }

  // 3) Invoice line items
  const oldI = parseItems(oldD.items), newI = parseItems(newD.items);
  if (oldI.length || newI.length) {
    const keyOf = (it: any, i: number) => String(it?.id ?? `#${i}`);
    const om = new Map(oldI.map((it, i) => [keyOf(it, i), it]));
    const nm = new Map(newI.map((it, i) => [keyOf(it, i), it]));
    const order = [...nm.keys(), ...[...om.keys()].filter((k) => !nm.has(k))];
    const line = (it: any) => (it ? `${Number(it.quantity) || 0} × ${money(it.unitPrice)} = ${money(it.amount)}` : "—");
    order.forEach((k) => {
      const o = om.get(k), n = nm.get(k);
      const b = line(o), a = line(n);
      rows.push({ label: itemName(n ?? o), before: b, after: a, changed: b !== a, section: "Items" });
    });
  }
  return rows;
};

// Only the payment status (and its mode/split) changed
const isPaymentUpdate = (l: AuditLog) => {
  if (!isInvoiceTable(l.table_name) || l.action !== "UPDATE") return false;
  const changed = (l.changed_fields || []).filter((f) => !HIDDEN.has(f));
  return changed.includes("payment_status") &&
    changed.every((f) => ["payment_status", "payment_mode", "online_amount", "cash_amount"].includes(f));
};

const paymentSummary = (d: Record<string, any> | null) => {
  if (!d) return "";
  const mode = d.payment_mode;
  if (!mode || d.payment_status === "Unpaid") return "";
  if (mode === "Both") return ` (GPay ${money(d.online_amount)} · Cash ${money(d.cash_amount)})`;
  return ` (${mode})`;
};

// Total units in a product row (variants → per-location stock, else stock_quantity; no variants → current_stock)
const productUnits = (d: Record<string, any> | null | undefined): number => {
  if (!d) return 0;
  const vs: any[] = Array.isArray(parseJSON(d.variants)) ? parseJSON(d.variants) : [];
  if (vs.length === 0) return Number(d.current_stock) || 0;
  return vs.reduce((sum, v) => {
    const byLoc = v?.stock_by_location && typeof v.stock_by_location === "object" ? v.stock_by_location : null;
    if (byLoc && Object.keys(byLoc).length > 0) {
      return sum + Object.values(byLoc).reduce((a: number, q: any) => a + (Number(q) || 0), 0);
    }
    return sum + (Number(v?.stock_quantity) || 0);
  }, 0);
};

// How many units this change added (+) or removed (−); 0 when stock didn't move
const stockDelta = (l: AuditLog): number => {
  if (l.table_name === "inventory_products" && l.action === "UPDATE") {
    return productUnits(l.new_data) - productUnits(l.old_data);
  }
  if (l.table_name === "inventory_stock_movements" && l.action === "INSERT") {
    const d = l.new_data || {};
    const qty = Math.abs(Number(d.quantity ?? d.qty ?? 0)) || 0;
    const kind = String(d.movement_type ?? d.type ?? d.direction ?? "").toLowerCase();
    return /out|sale|sold|remove|reduce|deduct|minus|issue/.test(kind) ? -qty : qty;
  }
  return 0;
};

// Saved from the Edit Product form (it always stamps last_edited_at and asks for a reason)
const fromEditForm = (l: AuditLog) =>
  l.table_name === "inventory_products" && l.action === "UPDATE" &&
  (l.changed_fields || []).some((f) => f === "last_edited_at" || f === "last_edit_note");

// Stock changed by Add stock, an invoice or a defect move — not by editing the product
const isStockOnly = (l: AuditLog) => {
  if (l.table_name !== "inventory_products" || l.action !== "UPDATE") return false;
  if (fromEditForm(l)) return false;
  const changed = (l.changed_fields || []).filter((f) => !HIDDEN.has(f));
  return changed.length > 0 && changed.every((f) => f === "current_stock" || f === "variants");
};

// The edit note lives on inventory_products.last_edit_note; only show it when this update set it
const getEditNote = (l: AuditLog): string | null => {
  if (l.table_name !== "inventory_products" || l.action !== "UPDATE") return null;
  if (!(l.changed_fields || []).includes("last_edit_note")) return null;
  const note = l.new_data?.last_edit_note;
  return typeof note === "string" && note.trim() ? note : null;
};

const defectSentence = (d: DefectLog) => {
  const what = `${d.quantity} unit${d.quantity === 1 ? "" : "s"} of “${d.product_name ?? "a product"}${d.variant_label && d.variant_label !== "Default" ? ` · ${d.variant_label}` : ""}”`;
  const where = d.location ? ` at ${d.location}` : "";
  switch (d.action) {
    case "to_defect": return `moved ${what}${where} to defect stock`;
    case "to_normal": return `moved ${what}${where} back to sellable stock`;
    case "write_off": return `wrote off ${what}${where} from defect stock`;
    default: return `added ${what}${where} as received damaged`;
  }
};

// ── Small display helpers ────────────────────────────────────────────────────
const dayKey = (iso: string) => new Date(iso).toDateString();
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
};
const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const whoName = (email: string | null | undefined) => (email ? email.split("@")[0] : null);
const initial = (s: string) => (s.trim().charAt(0) || "?").toUpperCase();

const VERB: Record<AuditLog["action"], string> = { INSERT: "added", UPDATE: "edited", DELETE: "deleted" };
const ACTION_BADGE: Record<AuditLog["action"], { label: string; cls: string; icon: typeof Plus }> = {
  INSERT: { label: "Added", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: Plus },
  UPDATE: { label: "Edited", cls: "bg-sky-50 text-sky-700 ring-sky-200", icon: Pencil },
  DELETE: { label: "Deleted", cls: "bg-red-50 text-red-700 ring-red-200", icon: Trash2 },
};

// ─────────────────────────────────────────────────────────────────────────────
// Page
// ─────────────────────────────────────────────────────────────────────────────
const AuditLogs = () => {
  const navigate = useNavigate();
  const ownerId = useActiveOwnerId();
  const perms = usePermissions();
  const roleLoading = perms.loading;
  const isAdmin = perms.has("activity_log"); // owner, admin, or custom role with Activity log
  const [textSearch, setTextSearch] = useState("");
  const [stockKind, setStockKind] = useState<StockKind>("any");
  const [showFilters, setShowFilters] = useState(false); // mobile: filters collapsed by default

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [defects, setDefects] = useState<DefectLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [newActivity, setNewActivity] = useState(false);

  const [area, setArea] = useState("all");
  const [action, setAction] = useState("all");
  const [range, setRange] = useState("any");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [debouncedUser, setDebouncedUser] = useState("");

  const [selected, setSelected] = useState<FeedItem | null>(null);
  const [showTech, setShowTech] = useState(false);
  const [onlyChanged, setOnlyChanged] = useState(true);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState<null | "shown" | "all">(null);

  useEffect(() => { const t = setTimeout(() => setDebouncedUser(userSearch.trim()), 350); return () => clearTimeout(t); }, [userSearch]);

  const areaDef = AREAS.find((a) => a.key === area) ?? AREAS[0];

  // Date window from the quick range
  const dateWindow = useMemo(() => {
    const start = (daysBack: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - daysBack); return d.toISOString(); };
    if (range === "today") return { from: start(0), to: null as string | null };
    if (range === "7") return { from: start(6), to: null };
    if (range === "30") return { from: start(29), to: null };
    if (range === "custom") {
      return {
        from: from ? new Date(`${from}T00:00:00`).toISOString() : null,
        to: to ? new Date(`${to}T23:59:59`).toISOString() : null,
      };
    }
    return { from: null, to: null };
  }, [range, from, to]);

  // Oldest loaded audit time — the next page starts below it
  const oldestRef = useRef<string | null>(null);

  const fetchPage = useCallback(async (append: boolean) => {
    if (!ownerId) return;
    append ? setLoadingMore(true) : setLoading(true);
    const before = append ? oldestRef.current : null;

    // 1) audit rows
    let q = (supabase as any)
      .from("audit_logs")
      .select("*")
      .eq("company_owner_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE);
    if (stockKind !== "any") {
      q = q.in("table_name", stockKind === "manual" ? ["saved_invoices"] : STOCK_TABLES); // stock filters look only at stock records
    } else {
      if (areaDef.tables) q = q.in("table_name", areaDef.tables);
      if (action !== "all") q = q.eq("action", action);
    }
    if (debouncedUser) q = q.ilike("actor_email", `%${debouncedUser}%`);
    if (dateWindow.from) q = q.gte("created_at", dateWindow.from);
    if (dateWindow.to) q = q.lte("created_at", dateWindow.to);
    if (before) q = q.lt("created_at", before);
    const { data: auditData, error } = await q;
    const rows = (error ? [] : (auditData || [])) as AuditLog[];
    const more = rows.length === PAGE_SIZE;

    // 2) defect movements in the same time window (they carry the reason)
    let defectRows: DefectLog[] = [];
    const wantDefects = stockKind === "defect" || (stockKind === "any" && areaDef.defects && (action === "all" || action === "UPDATE"));
    if (wantDefects) {
      let dq = (supabase as any)
        .from("inventory_defect_logs")
        .select("id, created_at, product_id, product_name, variant_label, location, action, quantity, reason, created_by")
        .eq("owner_id", ownerId)
        .order("created_at", { ascending: false })
        .limit(200);
      const lower = more ? rows[rows.length - 1].created_at : dateWindow.from;
      if (lower) dq = dq.gte("created_at", lower);
      if (before) dq = dq.lt("created_at", before);
      if (dateWindow.to) dq = dq.lte("created_at", dateWindow.to);
      const { data: dData, error: dErr } = await dq;
      if (!dErr) defectRows = (dData || []).map((d: any) => ({ ...d, quantity: Number(d.quantity) || 0 }));
    }

    oldestRef.current = rows.length ? rows[rows.length - 1].created_at : before;
    setHasMore(more);
    if (append) {
      setLogs((prev) => [...prev, ...rows]);
      setDefects((prev) => [...prev, ...defectRows.filter((d) => !prev.some((p) => p.id === d.id))]);
    } else {
      setLogs(rows);
      setDefects(defectRows);
      setNewActivity(false);
    }
    append ? setLoadingMore(false) : setLoading(false);
  }, [ownerId, areaDef, action, debouncedUser, dateWindow, stockKind]);

  useEffect(() => { if (isAdmin) fetchPage(false); }, [fetchPage, isAdmin]);

  // Live: tell the user there's something new instead of jumping the list around
  useEffect(() => {
    if (!ownerId || !isAdmin) return;
    const channel = supabase
      .channel(`audit-${ownerId}`)
      .on("postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_logs", filter: `company_owner_id=eq.${ownerId}` },
        () => setNewActivity(true))
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [ownerId, isAdmin]);

  // Who did it: audit rows have emails; defect rows only have a user id
  const emailById = useMemo(() => {
    const m = new Map<string, string>();
    logs.forEach((l) => { if (l.actor_id && l.actor_email) m.set(l.actor_id, l.actor_email); });
    return m;
  }, [logs]);

  // Build one feed: a defect move is joined to the product update it caused.
  // (A function so the export can build the same feed from a bigger download.)
  function buildFeed(logsArr: AuditLog[], defectsArr: DefectLog[], map: Map<string, string>): FeedItem[] {
    const used = new Set<string>();
    const items: FeedItem[] = logsArr.map((log) => {
      const attached: DefectLog[] = [];
      if (log.table_name === "inventory_products" && log.action === "UPDATE") {
        const t = new Date(log.created_at).getTime();
        defectsArr.forEach((d) => {
          if (used.has(d.id) || d.product_id !== log.record_id) return;
          if (Math.abs(new Date(d.created_at).getTime() - t) <= 10_000) { attached.push(d); used.add(d.id); }
        });
      }
      // Stock that went down because of an invoice → say which invoice sold it
      let soldVia: string | null = null;
      const sr = stockReason(log);
      if (sr?.source === "invoice") soldVia = sr.text.match(/#(\S+)/)?.[1] ?? "";
      if (soldVia === null && attached.length === 0 && isStockOnly(log)) {
        const t = new Date(log.created_at).getTime();
        const inv = logsArr.find((x) =>
          x.table_name === "saved_invoices" && x.action === "INSERT" &&
          Math.abs(new Date(x.created_at).getTime() - t) <= 120_000 &&
          parseItems(x.new_data?.items).some((it) => it?.inventoryProductId === log.record_id));
        if (inv) soldVia = String(inv.new_data?.invoice_number ?? "");
      }
      return { kind: "audit" as const, id: log.id, at: log.created_at, log, defects: attached, soldVia };
    });
    defectsArr.forEach((d) => {
      if (used.has(d.id)) return;
      if (debouncedUser) {
        const em = d.created_by ? map.get(d.created_by) : null;
        if (!em || !em.toLowerCase().includes(debouncedUser.toLowerCase())) return;
      }
      items.push({ kind: "defect", id: `d-${d.id}`, at: d.created_at, d });
    });
    return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  const feed = useMemo<FeedItem[]>(() => buildFeed(logs, defects, emailById),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [logs, defects, debouncedUser, emailById]);

  // Words shown for an item (used by the search box)
  const searchText = (it: FeedItem, map: Map<string, string> = emailById) => {
    const h = headline(it, map);
    const extra = it.kind === "audit" ? describeChanges(it.log).map((c) => `${c.label ?? ""} ${c.before ?? ""} ${c.after ?? ""} ${c.text ?? ""}`).join(" ") : (it.d.reason ?? "");
    const note = it.kind === "audit" ? getEditNote(it.log) ?? "" : "";
    return `${h.who} ${h.email ?? ""} ${h.text} ${extra} ${note}`.toLowerCase();
  };

  // Which kind of stock movement an item is (null = not a stock movement)
  const stockKindOf = (it: FeedItem): StockKind | null => {
    if (it.kind === "defect") return "defect";
    if (it.defects.length > 0) return "defect";
    if (it.soldVia) return "sold";
    const d = stockDelta(it.log);
    if (fromEditForm(it.log)) return d !== 0 ? "modified" : null;
    if (d > 0) return "added";
    if (d < 0) return "reduced";
    return null;
  };

  // Filters that run in the browser (stock movement + search box)
  function passesClientFilters(it: FeedItem, map: Map<string, string>) {
    const q = textSearch.trim().toLowerCase();
    if (stockKind !== "any") {
      const k = stockKindOf(it);
      const ok = stockKind === "manual"
        ? it.kind === "audit" && !!manualItemsOf(it.log)
        : stockKind === "noreason"
        ? it.kind === "audit" && stockReason(it.log)?.source === "unknown"
        : stockKind === "reduced" ? k === "reduced" || k === "sold" : k === stockKind;
      if (!ok) return false;
    }
    return !q || searchText(it, map).includes(q);
  }

  const visibleFeed = useMemo(() => {
    const q = textSearch.trim().toLowerCase();
    return feed.filter((it) => {
      if (stockKind !== "any") {
        const k = stockKindOf(it);
        // "Stock reduced" includes sales and defect moves out of sellable stock
        const ok = stockKind === "manual"
          ? it.kind === "audit" && !!manualItemsOf(it.log)
          : stockKind === "noreason"
          ? it.kind === "audit" && stockReason(it.log)?.source === "unknown"
          : stockKind === "reduced" ? k === "reduced" || k === "sold" : k === stockKind;
        if (!ok) return false;
      }
      return !q || searchText(it).includes(q);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed, textSearch, emailById, stockKind]);

  // Quick numbers for what's loaded on screen
  const stats = useMemo(() => {
    let invoices = 0, invoiceValue = 0, stock = 0, deleted = 0, added = 0, addedUnits = 0, modified = 0;
    const people = new Set<string>();
    visibleFeed.forEach((it) => {
      if (it.kind === "defect") { stock++; if (it.d.created_by) people.add(it.d.created_by); return; }
      const l = it.log;
      if (l.actor_id) people.add(l.actor_id);
      if (l.table_name === "saved_invoices" && l.action === "INSERT") { invoices++; invoiceValue += Number(l.new_data?.total) || 0; }
      if (l.table_name === "inventory_products" && l.action === "UPDATE" && (isStockOnly(l) || it.defects.length > 0)) stock++;
      if (l.action === "DELETE") deleted++;
      const delta = !it.soldVia && it.defects.length === 0 ? stockDelta(l) : 0;
      if (fromEditForm(l)) { if (delta !== 0) modified++; }
      else if (delta > 0) { added++; addedUnits += delta; }
    });
    return { total: visibleFeed.length, invoices, invoiceValue, stock, deleted, added, addedUnits, modified, people: people.size };
  }, [visibleFeed]);

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: FeedItem[] }[] = [];
    visibleFeed.forEach((it) => {
      const k = dayKey(it.at);
      const last = out[out.length - 1];
      if (last && last.key === k) last.items.push(it);
      else out.push({ key: k, label: dayLabel(it.at), items: [it] });
    });
    return out;
  }, [visibleFeed]);

  const filtersActive = area !== "all" || action !== "all" || range !== "any" || !!userSearch || !!textSearch || stockKind !== "any";
  const clearFilters = () => { setArea("all"); setAction("all"); setRange("any"); setFrom(""); setTo(""); setUserSearch(""); setTextSearch(""); setStockKind("any"); };
  const activeFilterCount = [area !== "all", action !== "all", range !== "any", !!userSearch, stockKind !== "any"].filter(Boolean).length;

  // ── Guards ──
  if (roleLoading) return <div className="p-8 text-center text-gray-500">Checking permissions…</div>;
  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center px-4 py-24 text-center">
        <Lock className="mb-3 h-10 w-10 text-gray-300" />
        <p className="text-xl font-semibold text-gray-800">No access</p>
        <p className="mt-1 text-sm text-gray-500">Ask the business owner to give you Activity log access.</p>
      </div>
    );
  }

  // ── Pieces ──
  const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40 ${
        on ? "bg-[#173B2E] text-white" : "bg-white text-[#132A20]/75 ring-1 ring-black/10 hover:bg-black/[0.04]"
      }`}>
      {children}
    </button>
  );

  const ChangeList = ({ changes, limit }: { changes: Change[]; limit?: number }) => {
    const shown = limit ? changes.slice(0, limit) : changes;
    return (
      <ul className="space-y-1">
        {shown.map((c, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-1.5 text-sm">
            {c.text ? (
              <span className="text-[#132A20]/80">• {c.text}</span>
            ) : (
              <>
                <span className="text-[#132A20]/55">{c.label}:</span>
                {c.before !== undefined && (
                  <>
                    <span className="rounded bg-red-50 px-1.5 text-red-700 line-through decoration-red-300">{c.before}</span>
                    <span className="text-[#132A20]/35">→</span>
                  </>
                )}
                <span className={`rounded px-1.5 font-medium ${c.before !== undefined ? "bg-emerald-50 text-emerald-800" : "text-[#132A20]"}`}>{c.after}</span>
              </>
            )}
          </li>
        ))}
        {limit && changes.length > limit && (
          <li className="text-xs font-medium text-[#173B2E]">+ {changes.length - limit} more change{changes.length - limit === 1 ? "" : "s"}</li>
        )}
      </ul>
    );
  };

  // Two-column "Before | After" view. Changed values are highlighted.
  const CompareTable = ({ rows, limit, grouped }: { rows: CompareRow[]; limit?: number; grouped?: boolean }) => {
    const shown = limit ? rows.slice(0, limit) : rows;
    const sections = grouped ? Array.from(new Set(shown.map((r) => r.section))) : [""];
    return (
      <div className="overflow-hidden rounded-xl border border-black/10">
        <table className="w-full table-fixed text-sm">
          <colgroup><col className="w-[34%]" /><col className="w-[33%]" /><col className="w-[33%]" /></colgroup>
          <thead className="bg-[#FAF8F3] text-left text-[11px] uppercase tracking-wide text-[#132A20]/50">
            <tr>
              <th className="px-3 py-2 font-medium">Field</th>
              <th className="px-3 py-2 font-medium">Before</th>
              <th className="px-3 py-2 font-medium">After</th>
            </tr>
          </thead>
          <tbody>
            {sections.map((sec) => (
              <FragmentRows key={sec || "all"} title={grouped && sections.length > 1 ? sec : ""}
                rows={grouped ? shown.filter((r) => r.section === sec) : shown} />
            ))}
          </tbody>
        </table>
        {limit && rows.length > limit && (
          <p className="border-t border-black/5 bg-white px-3 py-1.5 text-xs font-medium text-[#173B2E]">
            + {rows.length - limit} more change{rows.length - limit === 1 ? "" : "s"} — see details
          </p>
        )}
      </div>
    );
  };

  const FragmentRows = ({ title, rows }: { title: string; rows: CompareRow[] }) => (
    <>
      {title && (
        <tr className="border-t border-black/5 bg-[#FAF8F3]/60">
          <td colSpan={3} className="px-3 py-1.5 text-xs font-semibold text-[#132A20]/70">{title}</td>
        </tr>
      )}
      {rows.map((r, i) => (
        <tr key={`${r.section}-${r.label}-${i}`} className={`border-t border-black/5 align-top ${r.changed ? "" : "text-[#132A20]/45"}`}>
          <td className="break-words px-3 py-2 text-[13px] text-[#132A20]/70">
            {r.label}
            {r.changed && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-middle" aria-label="changed" />}
          </td>
          <td className={`break-words px-3 py-2 ${r.changed ? "bg-red-50/70 text-red-800" : ""}`}>{r.before}</td>
          <td className={`break-words px-3 py-2 ${r.changed ? "bg-emerald-50/80 font-medium text-emerald-900" : ""}`}>{r.after}</td>
        </tr>
      ))}
    </>
  );

  const TONES = {
    amber: ["bg-amber-50", "text-amber-800"], sky: ["bg-sky-50", "text-sky-800"],
    emerald: ["bg-emerald-50", "text-emerald-800"], red: ["bg-red-50 ring-1 ring-red-200", "text-red-700"],
  } as const;
  const ReasonBox = ({ title, text, tone = "amber" }: { title: string; text: string; tone?: keyof typeof TONES }) => (
    <div className={`rounded-xl px-3 py-2 ${TONES[tone][0]}`}>
      <p className={`flex items-center gap-1.5 text-xs font-semibold ${TONES[tone][1]}`}>
        <MessageSquareText className="h-3.5 w-3.5" />{title}
      </p>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-[#132A20]">{text}</p>
    </div>
  );

  // Reason saved with a stock change; edits already show their note in "Why it was edited"
  const StockReasonBox = ({ log }: { log: AuditLog }) => {
    const r = stockReason(log);
    if (!r || r.source === "edit") return null;
    if (r.source === "unknown") {
      return <ReasonBox tone="red" title="No reason given for this stock change" text="Stock changed without a reason. Ask who made it, and make sure every screen that changes stock asks for one." />;
    }
    return <ReasonBox tone={r.source === "invoice" ? "sky" : r.source === "defect" ? "amber" : "emerald"}
      title={`Reason for stock change · ${SOURCE_LABEL[r.source] ?? r.source}`} text={r.text} />;
  };

  // Warning for invoices with items not linked to inventory (their stock was not deducted)
  const ManualItemsBox = ({ log, full }: { log: AuditLog; full?: boolean }) => {
    const m = manualItemsOf(log);
    if (!m) return null;
    const shown = full ? m.items : m.items.slice(0, 3);
    return (
      <div className="rounded-xl bg-orange-50 px-3 py-2 ring-1 ring-orange-200">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-800">
          <AlertTriangle className="h-3.5 w-3.5" />
          {m.items.length} item{m.items.length === 1 ? "" : "s"} not linked to inventory — stock was NOT deducted
        </p>
        <ul className="mt-1 space-y-0.5 text-sm text-[#132A20]">
          {shown.map((it, i) => (
            <li key={it?.id ?? i}>• {itemName(it)} × {Number(it?.quantity) || 0}</li>
          ))}
          {!full && m.items.length > 3 && <li className="text-xs text-orange-700">+ {m.items.length - 3} more</li>}
        </ul>
        <p className={`mt-1 text-sm ${m.reason ? "text-[#132A20]" : "font-medium text-red-700"}`}>
          <span className="text-xs font-semibold text-orange-800">Reason: </span>{m.reason ?? "No reason given (saved before reasons were required)"}
        </p>
      </div>
    );
  };

  // Headline for any feed item (function declaration so the memos above can use it)
  function headline(it: FeedItem, map: Map<string, string> = emailById) {
    if (it.kind === "defect") {
      const email = it.d.created_by ? map.get(it.d.created_by) : null;
      return { who: whoName(email) ?? "A team member", email, text: defectSentence(it.d) };
    }
    const l = it.log;
    const who = whoName(l.actor_email) ?? (l.actor_id ? "A team member" : "The system");
    if (it.defects.length > 0) return { who, email: l.actor_email, text: defectSentence(it.defects[0]) };
    const info = tableInfo(l.table_name);
    const title = recordTitle(l);
    if (it.soldVia !== undefined && it.soldVia !== null) {
      const name = l.new_data?.name ?? l.old_data?.name ?? "a product";
      return { who, email: l.actor_email, text: `sold “${name}” on invoice #${it.soldVia} — stock went down` };
    }
    if (isInvoiceTable(l.table_name)) {
      const d = l.new_data || l.old_data || {};
      const party = d.customer_name || d.supplier_name;
      const amount = d.total != null ? ` · ${money(d.total)}` : "";
      if (l.action === "INSERT") return { who, email: l.actor_email, text: `created ${info.thing} ${title ?? ""}${party ? ` for ${party}` : ""}${amount}` };
      if (l.action === "DELETE") return { who, email: l.actor_email, text: `deleted ${info.thing} ${title ?? ""}${party ? ` (${party}${amount})` : ""}` };
      if (isPaymentUpdate(l)) return { who, email: l.actor_email, text: `marked ${info.thing} ${title ?? ""} as ${l.new_data?.payment_status}${paymentSummary(l.new_data)}` };
    }
    const delta = stockDelta(l);
    if (l.table_name === "inventory_products" && isStockOnly(l) && delta !== 0) {
      const name = l.new_data?.name ?? l.old_data?.name ?? "a product";
      return {
        who, email: l.actor_email,
        text: delta > 0
          ? `added ${delta} unit${delta === 1 ? "" : "s"} to “${name}”`
          : `reduced the stock of “${name}” by ${-delta} unit${delta === -1 ? "" : "s"}`,
      };
    }
    if (l.table_name === "inventory_stock_movements" && delta !== 0) {
      const d = l.new_data || {};
      const name = d.product_name ?? d.name ?? "a product";
      return { who, email: l.actor_email, text: delta > 0 ? `added ${delta} unit${delta === 1 ? "" : "s"} of “${name}” to stock` : `took ${-delta} unit${delta === -1 ? "" : "s"} of “${name}” out of stock` };
    }
    // Edit Product form where only the stock numbers changed → say it's a stock correction
    if (fromEditForm(l) && delta !== 0) {
      const changed = (l.changed_fields || []).filter((f) => !HIDDEN.has(f));
      if (changed.every((f) => f === "current_stock" || f === "variants")) {
        const name = l.new_data?.name ?? l.old_data?.name ?? "a product";
        return { who, email: l.actor_email, text: `modified the stock of “${name}” (${productUnits(l.old_data)} → ${productUnits(l.new_data)} units)` };
      }
    }
    const verb = isStockOnly(l) ? "changed the stock of" : VERB[l.action];
    const thing = l.table_name === "business_settings" ? "the business settings" : `${info.thing}${title ? ` “${title}”` : ""}`;
    return { who, email: l.actor_email, text: `${verb} ${thing}` };
  }

  const ItemCard = ({ it }: { it: FeedItem }) => {
    const h = headline(it);
    const isDefect = it.kind === "defect" || (it.kind === "audit" && it.defects.length > 0);
    const info = it.kind === "audit" ? tableInfo(it.log.table_name) : null;
    const Icon = isDefect ? AlertTriangle : info!.icon;
    const tint = isDefect ? "bg-amber-50 text-amber-700" : info!.tint;
    const changes = it.kind === "audit" ? describeChanges(it.log) : [];
    const note = it.kind === "audit" ? getEditNote(it.log) : null;
    const defectReason = it.kind === "defect" ? it.d.reason : it.kind === "audit" ? it.defects[0]?.reason ?? null : null;
    const badge = it.kind === "audit" && !isDefect && !(isStockOnly(it.log) || it.log.table_name === "inventory_stock_movements") ? ACTION_BADGE[it.log.action] : null;

    return (
      <li>
        <button type="button" onClick={() => { setShowTech(false); setOnlyChanged(true); setSelected(it); }}
          className="group flex w-full gap-3 rounded-2xl bg-white p-3.5 text-left ring-1 ring-black/5 transition hover:ring-[#173B2E]/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50 sm:p-4">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1 space-y-2">
            <span className="flex items-start justify-between gap-3">
              <span className="text-[15px] leading-snug text-[#132A20]">
                <b className="font-semibold">{h.who}</b> {h.text}
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-[#132A20]/45"><Clock className="h-3 w-3" />{timeLabel(it.at)}</span>
            </span>

            {(badge || isDefect || (it.kind === "audit" && (it.soldVia || stockDelta(it.log) !== 0 || manualItemsOf(it.log)))) && (
              <span className="flex flex-wrap items-center gap-1.5">
                {badge && (
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${badge.cls}`}>
                    <badge.icon className="h-3 w-3" />{badge.label}
                  </span>
                )}
                {isDefect && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                    <AlertTriangle className="h-3 w-3" />Defect stock
                  </span>
                )}
                {it.kind === "audit" && fromEditForm(it.log) && stockDelta(it.log) !== 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700 ring-1 ring-violet-200">
                    <Pencil className="h-3 w-3" />Stock modified {stockDelta(it.log) > 0 ? "+" : ""}{stockDelta(it.log)} units
                  </span>
                )}
                {it.kind === "audit" && !fromEditForm(it.log) && !it.soldVia && it.defects.length === 0 && stockDelta(it.log) > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200">
                    <PackagePlus className="h-3 w-3" />+{stockDelta(it.log)} units added
                  </span>
                )}
                {it.kind === "audit" && !fromEditForm(it.log) && !it.soldVia && it.defects.length === 0 && stockDelta(it.log) < 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-700 ring-1 ring-orange-200">
                    <PackageMinus className="h-3 w-3" />{stockDelta(it.log)} units
                  </span>
                )}
                {it.kind === "audit" && manualItemsOf(it.log) && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-700 ring-1 ring-orange-200">
                    <AlertTriangle className="h-3 w-3" />Manual items · stock not deducted
                  </span>
                )}
                {it.kind === "audit" && it.soldVia && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-200">
                    <Receipt className="h-3 w-3" />Sold on #{it.soldVia}
                  </span>
                )}
              </span>
            )}

            {note && <ReasonBox title="Why it was edited" text={note} tone="sky" />}
            {defectReason && <ReasonBox title="Reason" text={defectReason} />}
            {it.kind === "audit" && !defectReason && <StockReasonBox log={it.log} />}
            {it.kind === "audit" && <ManualItemsBox log={it.log} />}
            {it.kind === "audit" && it.log.action === "UPDATE"
              ? (() => {
                  const diff = compareRows(it.log).filter((r) => r.changed);
                  return diff.length > 0 ? <CompareTable rows={diff} limit={4} /> : null;
                })()
              : changes.length > 0 && <ChangeList changes={changes} limit={4} />}

            <span className="inline-flex items-center gap-0.5 text-xs font-medium text-[#173B2E] opacity-70 group-hover:opacity-100">
              See details <ChevronRight className="h-3 w-3" />
            </span>
          </span>
        </button>
      </li>
    );
  };

  // ── Details dialog content ──
  const Details = ({ it }: { it: FeedItem }) => {
    const h = headline(it);
    const changes = it.kind === "audit" ? describeChanges(it.log) : [];
    const note = it.kind === "audit" ? getEditNote(it.log) : null;
    const defectList = it.kind === "defect" ? [it.d] : it.defects;
    const log = it.kind === "audit" ? it.log : null;
    const techRows = log
      ? Array.from(new Set([...Object.keys(log.old_data || {}), ...Object.keys(log.new_data || {})])).map((k) => ({
          k, before: log.old_data?.[k], after: log.new_data?.[k], changed: log.action !== "UPDATE" || (log.changed_fields || []).includes(k),
        }))
      : [];

    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl bg-[#FAF8F3] px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#173B2E] text-sm font-semibold text-[#F2C14E]">{initial(h.who)}</span>
          <div className="min-w-0 text-sm">
            <p className="truncate font-medium text-[#132A20]">{h.email ?? h.who}</p>
            <p className="text-[#132A20]/55">
              {new Date(it.at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}
            </p>
          </div>
        </div>

        {note && <ReasonBox title="Why it was edited" text={note} tone="sky" />}
        {log && defectList.length === 0 && <StockReasonBox log={log} />}
        {log && <ManualItemsBox log={log} full />}

        {defectList.map((d) => (
          <div key={d.id} className="space-y-2 rounded-xl border border-amber-200 p-3">
            <p className="text-sm text-[#132A20]"><b className="font-semibold">{h.who}</b> {defectSentence(d)}</p>
            {d.reason && <ReasonBox title="Reason" text={d.reason} />}
          </div>
        ))}

        {log?.action === "UPDATE" && (() => {
          const all = compareRows(log);
          const diff = all.filter((r) => r.changed);
          const rows = onlyChanged ? diff : all;
          if (all.length === 0) return null;
          return (
            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-[#132A20]">
                  Previous details → new details
                  <span className="ml-1.5 font-normal text-[#132A20]/50">· {diff.length} change{diff.length === 1 ? "" : "s"}</span>
                </h4>
                <div role="group" aria-label="Rows to show" className="inline-flex rounded-lg bg-[#FAF8F3] p-0.5 ring-1 ring-black/10">
                  {([[true, "Only changes"], [false, "Everything"]] as const).map(([v, label]) => (
                    <button key={label} type="button" onClick={() => setOnlyChanged(v)} aria-pressed={onlyChanged === v}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium ${onlyChanged === v ? "bg-[#173B2E] text-white" : "text-[#132A20]/65 hover:bg-black/5"}`}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {rows.length > 0
                ? <CompareTable rows={rows} grouped />
                : <p className="rounded-xl border border-dashed border-black/15 px-3 py-4 text-sm text-[#132A20]/55">Only internal bookkeeping fields changed.</p>}
              {!onlyChanged && <p className="mt-1.5 text-[11px] text-[#132A20]/45">Greyed rows didn't change. Highlighted rows did.</p>}
            </div>
          );
        })()}

        {log && log.action !== "UPDATE" && changes.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-[#132A20]">
              {log.action === "INSERT" ? "What was added" : "What was deleted (last known details)"}
            </h4>
            <div className="rounded-xl border border-black/10 p-3"><ChangeList changes={changes} /></div>
          </div>
        )}

        {log && isInvoiceTable(log.table_name) && parseItems((log.new_data || log.old_data)?.items).length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-[#132A20]">Items on this invoice</h4>
            <div className="overflow-x-auto rounded-xl border border-black/10">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF8F3] text-left text-xs text-[#132A20]/55">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                    <th className="px-3 py-2 text-right font-medium">Price</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {parseItems((log.new_data || log.old_data)?.items).map((itm, i) => (
                    <tr key={itm?.id ?? i} className="border-t border-black/5">
                      <td className="px-3 py-2">
                        <p className="font-medium text-[#132A20]">{itemName(itm)}</p>
                        {itm?.variantDetails && <p className="text-xs text-[#132A20]/50">{itm.variantDetails}</p>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{Number(itm?.quantity) || 0}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(itm?.unitPrice)}</td>
                      <td className="px-3 py-2 text-right font-medium tabular-nums">{money(itm?.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                {(log.new_data || log.old_data)?.total != null && (
                  <tfoot>
                    <tr className="border-t border-black/10 bg-[#FAF8F3]">
                      <td colSpan={3} className="px-3 py-2 text-right text-sm font-semibold">Total</td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-[#173B2E]">{money((log.new_data || log.old_data)?.total)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )}

        {log && log.action !== "UPDATE" && changes.length === 0 && defectList.length === 0 && (
          <p className="text-sm text-[#132A20]/55">Only internal bookkeeping fields changed.</p>
        )}

        {(() => {
          const target = it.kind === "defect" || (it.kind === "audit" && (it.log.table_name.startsWith("inventory") || it.soldVia))
            ? { to: "/inventory", label: "Open Inventory" }
            : it.kind === "audit" && isInvoiceTable(it.log.table_name)
              ? { to: it.log.table_name === "purchase_invoices" ? "/purchase-invoices" : "/saved-invoices", label: "Open invoices" }
              : it.kind === "audit" && it.log.table_name === "customers" ? { to: "/customers", label: "Open Customers" }
                : it.kind === "audit" && it.log.table_name === "cashbook_entries" ? { to: "/cashbook", label: "Open Cashbook" }
                  : null;
          return target ? (
            <Button variant="outline" className="h-10 w-full rounded-xl sm:w-auto" onClick={() => { setSelected(null); navigate(target.to); }}>
              <ExternalLink className="mr-1.5 h-4 w-4" />{target.label}
            </Button>
          ) : null;
        })()}

        {log && (
          <div>
            <button type="button" onClick={() => setShowTech((v) => !v)}
              className="flex items-center gap-1 text-xs font-medium text-[#132A20]/55 hover:text-[#132A20]">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showTech ? "" : "-rotate-90"}`} />
              Technical details
            </button>
            {showTech && (
              <div className="mt-2 overflow-x-auto rounded-xl border border-black/10">
                <p className="border-b border-black/5 px-3 py-2 font-mono text-[11px] text-[#132A20]/50">
                  {log.table_name} · {log.action} · {log.record_id}
                </p>
                <table className="w-full text-xs">
                  <thead className="bg-[#FAF8F3] text-left text-[#132A20]/55">
                    <tr><th className="px-3 py-1.5 font-medium">Field</th><th className="px-3 py-1.5 font-medium">Before</th><th className="px-3 py-1.5 font-medium">After</th></tr>
                  </thead>
                  <tbody>
                    {techRows.map((r) => (
                      <tr key={r.k} className={`border-t border-black/5 ${log.action === "UPDATE" && r.changed ? "bg-yellow-50" : ""}`}>
                        <td className="px-3 py-1.5 font-mono">{r.k}</td>
                        <td className="max-w-[220px] break-all px-3 py-1.5">{r.before === undefined ? "—" : typeof r.before === "object" ? JSON.stringify(r.before) : String(r.before)}</td>
                        <td className="max-w-[220px] break-all px-3 py-1.5">{r.after === undefined ? "—" : typeof r.after === "object" ? JSON.stringify(r.after) : String(r.after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  // ── Export ─────────────────────────────────────────────────────────────────
  const MAX_EXPORT = 20000;

  const typeLabel = (it: FeedItem): string => {
    if (it.kind === "defect" || it.defects.length > 0) return "Defect stock";
    if (it.soldVia) return "Sale";
    const k = stockKindOf(it);
    if (k === "added") return "Stock added";
    if (k === "modified") return "Stock modified";
    if (k === "reduced") return "Stock reduced";
    return ACTION_BADGE[it.log.action].label;
  };

  const reasonForExport = (it: FeedItem): string => {
    if (it.kind === "defect") return it.d.reason ?? "";
    const parts: string[] = [];
    const note = getEditNote(it.log);
    if (note) parts.push(`Edit: ${note}`);
    it.defects.forEach((d) => d.reason && parts.push(`Defect: ${d.reason}`));
    const sr = stockReason(it.log);
    if (sr && sr.source !== "edit") parts.push(sr.source === "unknown" ? "No reason given" : sr.text);
    const m = manualItemsOf(it.log);
    if (m) parts.push(`Manual items, stock not deducted (${m.items.map((x) => `${itemName(x)} × ${Number(x?.quantity) || 0}`).join(", ")}): ${m.reason ?? "No reason given"}`);
    return parts.join(" | ");
  };

  const changesForExport = (it: FeedItem): string => {
    if (it.kind === "defect") return "";
    if (it.log.action === "UPDATE") {
      return compareRows(it.log).filter((r) => r.changed)
        .map((r) => `${r.section !== "Details" ? `${r.section} · ` : ""}${r.label}: ${r.before} → ${r.after}`).join("; ");
    }
    return describeChanges(it.log).map((c) => c.text ?? `${c.label}: ${c.after}`).join("; ");
  };

  const defectChange = (d: DefectLog) => (d.action === "to_defect" || d.action === "add" ? d.quantity : -d.quantity);
  const sellableChange = (it: FeedItem): number => {
    if (it.kind === "defect") return it.d.action === "to_defect" ? -it.d.quantity : it.d.action === "to_normal" ? it.d.quantity : 0;
    return stockDelta(it.log);
  };

  const toCsv = (items: FeedItem[], map: Map<string, string>) => {
    const esc = (v: any) => {
      const str = String(v ?? "");
      return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };
    const headers = [
      "Date", "Time", "Who", "Email", "What happened", "Type", "Area", "Record",
      "Changes (before → after)", "Reason", "Sellable stock change", "Defect stock change",
      "Invoice no.", "Record ID",
    ];
    const rows = items.map((it) => {
      const h = headline(it, map);
      const d = new Date(it.at);
      const log = it.kind === "audit" ? it.log : null;
      const defect = it.kind === "defect" ? it.d : it.defects[0];
      const sell = sellableChange(it);
      const invoiceNo = it.kind === "audit"
        ? (it.soldVia || (log && isInvoiceTable(log.table_name) ? (log.new_data || log.old_data)?.invoice_number : "") || "")
        : "";
      return [
        d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
        d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
        h.who, h.email ?? "",
        `${h.who} ${h.text}`,
        typeLabel(it),
        log ? tableInfo(log.table_name).thing : "defect stock",
        log ? (recordTitle(log) ?? "") : (it.kind === "defect" ? it.d.product_name ?? "" : ""),
        changesForExport(it),
        reasonForExport(it),
        sell ? (sell > 0 ? `+${sell}` : String(sell)) : "",
        defect ? (defectChange(defect) > 0 ? `+${defectChange(defect)}` : String(defectChange(defect))) : "",
        invoiceNo,
        log?.record_id ?? (it.kind === "defect" ? it.d.product_id ?? "" : ""),
      ];
    });
    return [headers, ...rows].map((r) => r.map(esc).join(",")).join("\n");
  };

  const downloadCsv = (csv: string, count: number, scope: string) => {
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const range = dateWindow.from || dateWindow.to
      ? `_${(dateWindow.from ?? "").slice(0, 10) || "start"}_to_${(dateWindow.to ?? "").slice(0, 10) || "today"}`
      : "";
    a.href = url;
    a.download = `activity_${scope}${range}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast({ title: "Export ready ✅", description: `${count.toLocaleString("en-IN")} entr${count === 1 ? "y" : "ies"} saved as CSV (opens in Excel).` });
  };

  const exportShown = () => {
    if (visibleFeed.length === 0) {
      toast({ title: "Nothing to export", description: "No activity matches the current filters.", variant: "destructive" });
      return;
    }
    setExporting("shown");
    downloadCsv(toCsv(visibleFeed, emailById), visibleFeed.length, "shown");
    setExporting(null);
    setExportOpen(false);
  };

  // Downloads every entry that matches the filters (not just what's loaded), up to MAX_EXPORT
  const exportAll = async () => {
    if (!ownerId) return;
    setExporting("all");
    try {
      const all: AuditLog[] = [];
      for (let offset = 0; offset < MAX_EXPORT; offset += 1000) {
        let q = (supabase as any)
          .from("audit_logs")
          .select("*")
          .eq("company_owner_id", ownerId)
          .order("created_at", { ascending: false })
          .range(offset, offset + 999);
        if (stockKind !== "any") q = q.in("table_name", stockKind === "manual" ? ["saved_invoices"] : STOCK_TABLES);
        else {
          if (areaDef.tables) q = q.in("table_name", areaDef.tables);
          if (action !== "all") q = q.eq("action", action);
        }
        if (debouncedUser) q = q.ilike("actor_email", `%${debouncedUser}%`);
        if (dateWindow.from) q = q.gte("created_at", dateWindow.from);
        if (dateWindow.to) q = q.lte("created_at", dateWindow.to);
        const { data, error } = await q;
        if (error) throw error;
        all.push(...((data || []) as AuditLog[]));
        if (!data || data.length < 1000) break;
      }

      let defectRows: DefectLog[] = [];
      const wantDefects = stockKind === "defect" || (stockKind === "any" && areaDef.defects && (action === "all" || action === "UPDATE"));
      if (wantDefects) {
        let dq = (supabase as any)
          .from("inventory_defect_logs")
          .select("id, created_at, product_id, product_name, variant_label, location, action, quantity, reason, created_by")
          .eq("owner_id", ownerId)
          .order("created_at", { ascending: false })
          .limit(MAX_EXPORT);
        const lower = all.length >= MAX_EXPORT ? all[all.length - 1].created_at : dateWindow.from;
        if (lower) dq = dq.gte("created_at", lower);
        if (dateWindow.to) dq = dq.lte("created_at", dateWindow.to);
        const { data, error } = await dq;
        if (!error) defectRows = (data || []).map((d: any) => ({ ...d, quantity: Number(d.quantity) || 0 }));
      }

      const map = new Map<string, string>();
      all.forEach((l) => { if (l.actor_id && l.actor_email) map.set(l.actor_id, l.actor_email); });
      const items = buildFeed(all, defectRows, map).filter((it) => passesClientFilters(it, map));
      if (items.length === 0) {
        toast({ title: "Nothing to export", description: "No activity matches the current filters.", variant: "destructive" });
      } else {
        downloadCsv(toCsv(items, map), items.length, "all");
        if (all.length >= MAX_EXPORT) {
          toast({ title: "Export capped", description: `Only the latest ${MAX_EXPORT.toLocaleString("en-IN")} changes were included. Narrow the dates to export older ones.` });
        }
        setExportOpen(false);
      }
    } catch (e: any) {
      toast({ title: "Export failed", description: e?.message ?? "Please try again.", variant: "destructive" });
    }
    setExporting(null);
  };

  // ── Render ──
  const statTiles = [
    { label: "Changes", value: stats.total.toLocaleString("en-IN"), icon: Activity, tint: "text-[#173B2E]", onClick: () => clearFilters() },
    { label: "Invoices created", value: stats.invoices.toLocaleString("en-IN"), sub: stats.invoiceValue > 0 ? money(stats.invoiceValue) : undefined, icon: FileText, tint: "text-sky-700", onClick: () => { setArea("sales"); setAction("INSERT"); } },
    { label: "Stock added", value: stats.added.toLocaleString("en-IN"), sub: stats.addedUnits > 0 ? `+${stats.addedUnits.toLocaleString("en-IN")} units` : undefined, icon: PackagePlus, tint: "text-emerald-700", onClick: () => setStockKind("added") },
    { label: "Stock modified", value: stats.modified.toLocaleString("en-IN"), icon: Pencil, tint: "text-violet-700", onClick: () => setStockKind("modified") },
    { label: "Deleted", value: stats.deleted.toLocaleString("en-IN"), icon: Trash2, tint: "text-red-600", onClick: () => { setArea("all"); setAction("DELETE"); } },
    { label: "People", value: stats.people.toLocaleString("en-IN"), icon: Users, tint: "text-gray-700" },
  ];

  const FiltersPanel = (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 text-xs font-medium text-[#132A20]/50">Show</p>
        <div className="flex flex-wrap gap-1.5">
          {AREAS.map((a) => <Chip key={a.key} on={area === a.key} onClick={() => setArea(a.key)}>{a.label}</Chip>)}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-[#132A20]/50">Stock movement</p>
        <div className="flex flex-wrap gap-1.5">
          {STOCK_KINDS.map((k) => <Chip key={k.key} on={stockKind === k.key} onClick={() => setStockKind(k.key)}>{k.label}</Chip>)}
        </div>
        {stockKind !== "any" && (
          <p className="mt-1.5 text-[11px] text-[#132A20]/45">Showing only products & stock. "Show" and "Type of change" are paused.</p>
        )}
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-[#132A20]/50">Type of change</p>
        <div className="flex flex-wrap gap-1.5">
          {ACTIONS.map((a) => <Chip key={a.key} on={action === a.key} onClick={() => setAction(a.key)}>{a.label}</Chip>)}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-[#132A20]/50">When</p>
        <div className="flex flex-wrap gap-1.5">
          {RANGES.map((r) => <Chip key={r.key} on={range === r.key} onClick={() => setRange(r.key)}>{r.label}</Chip>)}
        </div>
        {range === "custom" && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="text-xs text-[#132A20]/55">From
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 h-10 rounded-xl" />
            </label>
            <label className="text-xs text-[#132A20]/55">To
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 h-10 rounded-xl" />
            </label>
          </div>
        )}
      </div>
      <div>
        <p className="mb-1.5 text-xs font-medium text-[#132A20]/50">Who</p>
        <div className="relative">
          <Users className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/35" />
          <Input value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Name or email"
            className="h-10 rounded-xl pl-9 pr-9 text-base sm:text-sm" />
          {userSearch && (
            <button type="button" onClick={() => setUserSearch("")} aria-label="Clear"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#132A20]/40 hover:text-[#132A20]">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {filtersActive && (
        <Button variant="ghost" onClick={clearFilters} className="h-9 w-full rounded-xl text-[#173B2E]">Clear all filters</Button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F3]">
      <div className="w-full px-3 py-5 sm:px-6 sm:py-8 lg:px-10">
        {/* Header */}
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#132A20] sm:text-3xl">
              <ScrollText className="h-6 w-6 text-[#173B2E]" /> Activity
            </h1>
            <p className="mt-1 text-sm text-[#132A20]/60">Who changed what in your business, and why.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => setShowFilters((v) => !v)} className="relative h-10 rounded-xl bg-white lg:hidden">
              <SlidersHorizontal className="mr-1.5 h-4 w-4" />Filters
              {activeFilterCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 min-w-[20px] rounded-full bg-[#173B2E] px-1.5 text-center text-[11px] font-bold leading-5 text-white">{activeFilterCount}</span>
              )}
            </Button>
            <Button variant="outline" onClick={() => setExportOpen(true)} className="h-10 rounded-xl bg-white">
              <FileSpreadsheet className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Export</span>
            </Button>
            <Button variant="outline" onClick={() => fetchPage(false)} disabled={loading} className="h-10 rounded-xl bg-white">
              <RefreshCw className={`h-4 w-4 sm:mr-1.5 ${loading ? "animate-spin" : ""}`} /><span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </header>

        {/* Stat tiles (tap to filter) */}
        <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          {statTiles.map((t, i) => {
            const cls = `flex items-center gap-3 rounded-2xl border border-black/10 bg-white px-3.5 py-3 text-left transition-colors ${i === 0 ? "col-span-2 sm:col-span-1" : ""}`;
            const body = (
              <>
                <t.icon className={`h-5 w-5 shrink-0 ${t.tint}`} />
                <span className="min-w-0">
                  <span className={`block text-xl font-bold leading-none ${t.tint}`}>{t.value}</span>
                  <span className="mt-1 block truncate text-xs text-[#132A20]/55">
                    {t.label}{t.sub ? <> · <span className="font-medium text-[#132A20]/75">{t.sub}</span></> : null}
                  </span>
                </span>
              </>
            );
            return t.onClick ? (
              <button key={t.label} type="button" onClick={t.onClick}
                className={`${cls} hover:border-black/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50`}>{body}</button>
            ) : (
              <div key={t.label} className={cls}>{body}</div>
            );
          })}
        </div>

        <div className="lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start lg:gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* Filters: sidebar on wide screens, collapsible on phones */}
          <aside className={`${showFilters ? "block" : "hidden"} mb-5 rounded-2xl bg-white p-4 ring-1 ring-black/5 lg:sticky lg:top-20 lg:mb-0 lg:block`}>
            {FiltersPanel}
          </aside>

          <main className="min-w-0">
            {/* Search in loaded activity */}
            <div className="relative mb-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/35" />
              <Input value={textSearch} onChange={(e) => setTextSearch(e.target.value)}
                placeholder="Search activity — product, invoice no., customer, reason…"
                className="h-11 rounded-xl border-black/10 bg-white pl-9 pr-9 text-base sm:text-sm" />
              {textSearch && (
                <button type="button" onClick={() => setTextSearch("")} aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#132A20]/40 hover:text-[#132A20]">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {newActivity && (
              <button type="button" onClick={() => fetchPage(false)}
                className="sticky top-2 z-10 mx-auto mb-4 flex items-center gap-2 rounded-full bg-[#173B2E] px-4 py-2 text-sm font-medium text-white shadow-lg">
                <RefreshCw className="h-4 w-4" /> New activity — show it
              </button>
            )}

            {/* Feed */}
            {loading ? (
              <ul className="space-y-2" aria-busy="true">
                {[0, 1, 2, 3, 4].map((i) => (
                  <li key={i} className="flex gap-3 rounded-2xl bg-white p-4 ring-1 ring-black/5">
                    <div className="h-10 w-10 animate-pulse rounded-xl bg-black/[0.06]" />
                    <div className="flex-1 space-y-2"><div className="h-3.5 w-2/3 animate-pulse rounded bg-black/[0.06]" /><div className="h-3 w-1/3 animate-pulse rounded bg-black/[0.04]" /></div>
                  </li>
                ))}
              </ul>
            ) : groups.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-dashed border-black/15 bg-white px-6 py-16 text-center">
                <ScrollText className="h-10 w-10 text-[#173B2E]/20" />
                <p className="mt-3 font-semibold text-[#132A20]">Nothing here yet</p>
                <p className="mt-1 max-w-sm text-sm text-[#132A20]/55">
                  {filtersActive ? "No activity matches these filters." : "Changes made by you and your team will show up here."}
                </p>
                {filtersActive && <Button variant="outline" className="mt-4" onClick={clearFilters}>Clear filters</Button>}
              </div>
            ) : (
              <div className="space-y-6">
                {groups.map((g) => (
                  <section key={g.key}>
                    <h2 className="sticky top-0 z-[1] mb-2 flex items-center gap-2 bg-[#FAF8F3]/95 py-1.5 text-sm font-semibold text-[#132A20]/70 backdrop-blur">
                      {g.label} <span className="rounded-full bg-black/[0.06] px-2 text-xs font-medium text-[#132A20]/55">{g.items.length}</span>
                      <span className="h-px flex-1 bg-black/[0.06]" />
                    </h2>
                    <ul className="grid gap-2 2xl:grid-cols-2">{g.items.map((it) => <ItemCard key={it.id} it={it} />)}</ul>
                  </section>
                ))}
                {hasMore && (
                  <div className="flex justify-center pt-2">
                    <Button variant="outline" onClick={() => fetchPage(true)} disabled={loadingMore} className="h-11 rounded-xl bg-white px-6">
                      {loadingMore ? "Loading…" : "Show older activity"}
                    </Button>
                  </div>
                )}
                {!hasMore && feed.length > 0 && (
                  <p className="py-2 text-center text-xs text-[#132A20]/40">That's everything{filtersActive ? " for these filters" : ""}.</p>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Export */}
      <Dialog open={exportOpen} onOpenChange={(o) => { if (!exporting) setExportOpen(o); }}>
        <DialogContent className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#132A20]"><FileSpreadsheet className="h-5 w-5 text-[#173B2E]" /> Export activity</DialogTitle>
            <DialogDescription>
              Saves a CSV file that opens in Excel or Google Sheets, with who, when, what changed (before → after) and the reason.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <button type="button" onClick={exportShown} disabled={!!exporting}
              className="flex w-full items-start gap-3 rounded-xl border border-black/10 p-3 text-left hover:bg-[#FAF8F3] disabled:opacity-60">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F3] text-[#173B2E]">
                {exporting === "shown" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScrollText className="h-4 w-4" />}
              </span>
              <span>
                <span className="block text-sm font-semibold text-[#132A20]">What's on screen</span>
                <span className="block text-xs text-[#132A20]/55">{visibleFeed.length.toLocaleString("en-IN")} entries currently loaded with your filters.</span>
              </span>
            </button>
            <button type="button" onClick={exportAll} disabled={!!exporting}
              className="flex w-full items-start gap-3 rounded-xl border border-[#173B2E]/30 bg-[#173B2E]/[0.03] p-3 text-left hover:bg-[#173B2E]/[0.06] disabled:opacity-60">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#173B2E] text-[#F2C14E]">
                {exporting === "all" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
              </span>
              <span>
                <span className="block text-sm font-semibold text-[#132A20]">Everything matching the filters</span>
                <span className="block text-xs text-[#132A20]/55">
                  Includes older activity not loaded yet{range !== "any" ? ` · ${RANGES.find((r) => r.key === range)?.label}` : " · all time"}. Up to {MAX_EXPORT.toLocaleString("en-IN")} changes.
                </span>
              </span>
            </button>
          </div>
          {filtersActive && (
            <p className="text-xs text-[#132A20]/50">Your current filters (area, type, dates, person, stock movement, search) are applied to the export.</p>
          )}
        </DialogContent>
      </Dialog>

      {/* Details */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-2xl">
          {selected && (() => {
            const h = headline(selected);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="pr-6 text-lg leading-snug text-[#132A20]">
                    <span className="font-semibold">{h.who}</span> <span className="font-normal">{h.text}</span>
                  </DialogTitle>
                  <DialogDescription className="sr-only">Details of this change</DialogDescription>
                </DialogHeader>
                <Details it={selected} />
              </>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AuditLogs;