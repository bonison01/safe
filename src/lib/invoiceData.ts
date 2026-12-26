// 📁 safesight/src/lib/invoiceData.ts
// Reads invoices from the database tables and shapes them the way the invoice screens use them,
// and saves invoices through the database functions in supabase/schema/20_invoices.sql.
//
//   invoices → invoice_items (the lines)
//            → cash_transactions (money received: cash or UPI/GPay; amount_paid follows automatically)
//
// Saving an invoice takes the stock out on the server, in the same step, so two people selling
// the last item at the same time can't both succeed.
import { supabase } from "@/integrations/supabase/client";
import type { Invoice, InvoiceItem, PaymentMode } from "@/pages/Invoices";
import type { BusinessSettings } from "@/lib/invoiceTemplates";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/** Supabase returns at most 1000 rows per request; this reads every page. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

// ── Saved invoice (the shape the Saved invoices, Customers and statement screens use) ──
export interface SavedInvoice {
  id: string;
  invoice_number: string;
  date: string;
  due_date: string | null;
  customer_id: string | null;
  customer_name: string;
  customer_email: string;
  customer_address: string;
  customer_phone?: string;
  customer_gstin?: string;
  customer_state?: string;
  shipping_same_as_billing?: boolean;
  shipping_name?: string;
  shipping_phone?: string;
  shipping_email?: string;
  shipping_address?: string;
  shipping_gstin?: string;
  shipping_state?: string;
  total: number;
  business_name: string;
  items: InvoiceItem[];
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  discount: number;
  discount_type: "fixed" | "percentage";
  discount_value: number;
  inclusive_tax: boolean;
  payment_instructions: string;
  thank_you_note: string;
  created_at: string;
  business_address?: string;
  business_phone?: string;
  seal_url?: string;
  signature_url?: string;
  number_of_days?: number;
  payment_status?: "Paid" | "Unpaid" | "Partial";
  /** Money received so far (cash + online) */
  amount_paid: number;
  created_by?: string | null;
  payment_mode?: PaymentMode;
  online_amount?: number;
  cash_amount?: number;
  /** The invoice's location, and every location its stock came from */
  location?: string | null;
  locations?: string[] | null;
  manual_items_reason?: string | null;
  /** Reference doctor. The name stays even if the doctor is deleted later. */
  doctor_id?: string | null;
  doctor_name?: string | null;
}

const dayDiff = (from: string, to: string | null) =>
  to ? Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86_400_000) : 0;

/** Cash / GPay / Both from what was received */
export const modeOf = (online: number, cash: number): PaymentMode | undefined =>
  online > 0 && cash > 0 ? "Both" : online > 0 ? "GPay" : cash > 0 ? "Cash" : undefined;

function toSaved(r: any, locName: Map<string, string>): SavedInvoice {
  const seller = (r.seller && typeof r.seller === "object" ? r.seller : {}) as Record<string, any>;
  const ship = (r.shipping && typeof r.shipping === "object" ? r.shipping : null) as Record<string, any> | null;
  const pays: any[] = Array.isArray(r.cash_transactions) ? r.cash_transactions : [];
  const online = r2(pays.filter((p) => p.method !== "cash").reduce((s, p) => s + num(p.amount), 0));
  const cash = r2(pays.filter((p) => p.method === "cash").reduce((s, p) => s + num(p.amount), 0));
  const lines: any[] = (Array.isArray(r.invoice_items) ? r.invoice_items : []).sort((a: any, b: any) => a.line_no - b.line_no);
  const own = r.location_id ? locName.get(r.location_id) ?? null : null;
  const itemLocs = [...(Array.isArray(r.stock_location_ids) ? r.stock_location_ids : []), ...lines.map((l) => l.location_id)]
    .map((id) => (id ? locName.get(id) : undefined)).filter(Boolean) as string[];
  return {
    id: r.id,
    invoice_number: r.invoice_number,
    date: r.invoice_date,
    due_date: r.due_date,
    customer_id: r.customer_id,
    customer_name: r.customer_name ?? "",
    customer_email: r.customer_email ?? "",
    customer_address: r.customer_address ?? "",
    customer_phone: r.customer_phone ?? "",
    customer_gstin: r.customer_gstin ?? "",
    customer_state: r.customer_state ?? "",
    shipping_same_as_billing: !ship,
    shipping_name: ship?.name ?? "",
    shipping_phone: ship?.phone ?? "",
    shipping_email: ship?.email ?? "",
    shipping_address: ship?.address ?? "",
    shipping_gstin: ship?.gstin ?? "",
    shipping_state: ship?.state ?? "",
    total: num(r.total),
    business_name: seller.name ?? "",
    business_address: seller.address ?? "",
    business_phone: seller.phone ?? "",
    seal_url: seller.seal_url ?? "",
    signature_url: seller.signature_url ?? "",
    items: lines.map((l) => ({
      id: l.id,
      date: r.invoice_date,
      orderId: l.order_ref ?? "",
      description: l.description,
      quantity: num(l.quantity),
      unitPrice: num(l.unit_price),
      amount: num(l.amount),
      hsnCode: l.hsn_code ?? "",
      itemTaxRate: num(l.tax_rate),
      itemDiscountType: l.discount_type === "percentage" ? "percentage" : "flat",
      itemDiscountValue: num(l.discount_value),
      itemDiscountAmount: num(l.discount_amount),
      itemTaxAmount: num(l.tax_amount),
      variantId: l.variant_id ?? undefined,
      variantDetails: l.variant_label ?? undefined,
    })),
    subtotal: num(r.subtotal),
    tax_rate: num(r.tax_rate),
    tax_amount: num(r.tax_amount),
    discount: num(r.discount_amount),
    discount_type: r.discount_type === "percentage" ? "percentage" : "fixed",
    discount_value: num(r.discount_value),
    inclusive_tax: !!r.prices_include_tax,
    payment_instructions: r.payment_instructions ?? "",
    thank_you_note: r.thank_you_note ?? "",
    created_at: r.created_at,
    number_of_days: dayDiff(r.invoice_date, r.due_date),
    payment_status: r.payment_status,
    amount_paid: num(r.amount_paid),
    created_by: r.created_by_name ?? null,
    payment_mode: modeOf(online, cash),
    online_amount: online,
    cash_amount: cash,
    location: own,
    locations: [...new Set([own, ...itemLocs].filter(Boolean) as string[])],
    manual_items_reason: r.manual_items_reason ?? null,
    doctor_id: r.doctor_id ?? null,
    doctor_name: r.doctor_name ?? null,
  };
}

const INVOICE_SELECT = "*, invoice_items(*), cash_transactions(method, amount)";

/**
 * Invoices between two dates (either may be null), newest first. Cancelled invoices are left out.
 * `locations` turns location ids into names.
 */
export async function loadInvoices(opts: {
  from?: string | null; to?: string | null; locations: { id: string; name: string }[];
  customerId?: string | null;
}): Promise<SavedInvoice[]> {
  const locName = new Map(opts.locations.map((l) => [l.id, l.name]));
  const rows = await fetchAll<any>((a, b) => {
    let q = supabase.from("invoices").select(INVOICE_SELECT).eq("status", "final");
    if (opts.from) q = q.gte("invoice_date", opts.from);
    if (opts.to) q = q.lte("invoice_date", opts.to);
    if (opts.customerId) q = q.eq("customer_id", opts.customerId);
    return q.order("invoice_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b);
  });
  return rows.map((r) => toSaved(r, locName));
}

/** Given invoices (any status you can see), oldest first */
export async function loadInvoicesByIds(ids: string[], locations: { id: string; name: string }[] = []): Promise<SavedInvoice[]> {
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const out: SavedInvoice[] = [];
  for (let k = 0; k < ids.length; k += 200) {
    const chunk = ids.slice(k, k + 200);
    const rows = await fetchAll<any>((a, b) => supabase.from("invoices").select(INVOICE_SELECT).in("id", chunk)
      .order("invoice_date").order("id").range(a, b));
    out.push(...rows.map((r) => toSaved(r, locName)));
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * A customer's invoices, newest first: the ones made for them, plus older ones with no customer
 * that carry their name (or their real email).
 */
export async function loadCustomerInvoices(c: { id: string; name: string; email?: string | null }): Promise<SavedInvoice[]> {
  const exact = (v: string) => v.replace(/[\\%_]/g, (x) => `\\${x}`);
  const unlinked = (col: "customer_name" | "customer_email", val: string) => fetchAll<any>((a, b) =>
    supabase.from("invoices").select(INVOICE_SELECT).eq("status", "final").is("customer_id", null)
      .ilike(col, exact(val)).order("invoice_date", { ascending: false }).order("id").range(a, b));
  const email = (c.email ?? "").trim();
  const [own, byName, byEmail] = await Promise.all([
    fetchAll<any>((a, b) => supabase.from("invoices").select(INVOICE_SELECT).eq("status", "final").eq("customer_id", c.id)
      .order("invoice_date", { ascending: false }).order("id").range(a, b)),
    unlinked("customer_name", c.name.trim()),
    /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? unlinked("customer_email", email) : Promise.resolve([] as any[]),
  ]);
  const seen = new Set<string>();
  return [...own, ...byEmail, ...byName]
    .filter((r) => !seen.has(r.id) && !!seen.add(r.id))
    .map((r) => toSaved(r, new Map()))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Turns a saved invoice back into the form shape the preview and PDF use. */
export function savedToInvoice(saved: SavedInvoice): Invoice {
  return {
    id: saved.id,
    invoiceNumber: saved.invoice_number,
    date: saved.date,
    customer: {
      id: saved.customer_id ?? "",
      name: saved.customer_name,
      email: saved.customer_email,
      address: saved.customer_address,
      phone: saved.customer_phone,
      gstin: saved.customer_gstin,
      state: saved.customer_state,
    },
    items: saved.items,
    subtotal: saved.subtotal,
    taxRate: saved.tax_rate,
    taxAmount: saved.tax_amount,
    inclusiveTax: saved.inclusive_tax,
    discountType: saved.discount_type,
    discountValue: saved.discount_value,
    discountAmount: saved.discount,
    total: saved.total,
    paymentInstructions: saved.payment_instructions || "",
    thankYouNote: saved.thank_you_note || "",
    numberOfDays: saved.number_of_days || 0,
    paymentStatus: saved.payment_status || "Unpaid",
    shippingSameAsBilling: saved.shipping_same_as_billing ?? true,
    shippingDetails: {
      name: saved.shipping_name || "",
      phone: saved.shipping_phone || "",
      email: saved.shipping_email || "",
      address: saved.shipping_address || "",
      gstin: saved.shipping_gstin || "",
      state: saved.shipping_state || "",
    },
    paymentMode: saved.payment_mode,
    onlineAmount: saved.online_amount,
    paidAmount: saved.amount_paid,
    created_by: saved.created_by ?? null,
    doctorId: saved.doctor_id ?? null,
    doctorName: saved.doctor_name ?? null,
  };
}

// ── Payments ──
export interface Payment { method: "cash" | "upi"; amount: number }

/** What was received, split into cash and online (GPay / UPI) */
export function paymentsFrom(opts: {
  status: "Paid" | "Unpaid" | "Partial" | undefined; mode: PaymentMode | undefined;
  total: number; paid?: number; online?: number;
}): Payment[] {
  const total = r2(opts.total);
  const received = opts.status === "Paid" ? total
    : opts.status === "Partial" ? Math.min(Math.max(r2(opts.paid ?? 0), 0), total) : 0;
  if (received <= 0 || !opts.mode) return [];
  const online = opts.mode === "GPay" ? received
    : opts.mode === "Both" ? Math.min(Math.max(r2(opts.online ?? 0), 0), received) : 0;
  const cash = r2(received - online);
  return [
    ...(online > 0 ? [{ method: "upi" as const, amount: online }] : []),
    ...(cash > 0 ? [{ method: "cash" as const, amount: cash }] : []),
  ];
}

/** Replaces what was received for an invoice ([] = unpaid). */
export async function setInvoicePayment(invoiceId: string, payments: Payment[]): Promise<void> {
  const { error } = await supabase.rpc("invoice_set_payment", { p_invoice: invoiceId, p_payments: payments as any });
  if (error) throw error;
}

/** Saves a new invoice: number, lines, stock taken out and payments, in one step. */
export async function createInvoice(invoice: Invoice, opts: {
  /** Location name to sell from; null = any location (default first) */
  location: string | null;
  payments: Payment[];
  manualReason?: string | null;
}): Promise<{ id: string; invoice_number: string }> {
  const c = invoice.customer;
  const sameAsBilling = invoice.shippingSameAsBilling ?? true;
  const s = invoice.shippingDetails ?? {};
  const shipping = sameAsBilling || !Object.values(s).some((v) => (v ?? "").toString().trim())
    ? null
    : { name: s.name ?? "", phone: s.phone ?? "", email: s.email ?? "", address: s.address ?? "", gstin: s.gstin ?? "", state: s.state ?? "" };
  const isUuid = (v?: string) => !!v && /^[0-9a-f-]{36}$/i.test(v);
  const p = {
    invoice_number: invoice.invoiceNumber,
    invoice_date: invoice.date,
    number_of_days: invoice.numberOfDays ?? 0,
    customer: c ? {
      id: isUuid(c.id) ? c.id : null, name: c.name, email: c.email ?? "", phone: c.phone ?? "",
      address: c.address ?? "", gstin: c.gstin ?? "", state: c.state ?? "",
    } : null,
    shipping,
    location: opts.location,
    items: invoice.items.filter((i) => (i.description || "").trim()).map((i) => ({
      description: i.description,
      product_id: isUuid(i.inventoryProductId) ? i.inventoryProductId : null,
      variant_id: isUuid(i.variantId) ? i.variantId : null,
      variant_label: i.variantDetails ?? null,
      hsn_code: i.hsnCode ?? null,
      quantity: num(i.quantity),
      unit_price: num(i.unitPrice),
      discount_type: i.itemDiscountType ?? null,
      discount_value: num(i.itemDiscountValue),
      discount_amount: num(i.itemDiscountAmount),
      tax_rate: num(i.itemTaxRate),
      tax_amount: num(i.itemTaxAmount),
      amount: num(i.amount),
      order_ref: i.orderId || null,
    })),
    subtotal: num(invoice.subtotal),
    tax_rate: num(invoice.taxRate),
    tax_amount: num(invoice.taxAmount),
    discount_type: invoice.discountType,
    discount_value: num(invoice.discountValue),
    discount_amount: num(invoice.discountAmount),
    prices_include_tax: !!invoice.inclusiveTax,
    total: num(invoice.total),
    payments: opts.payments,
    payment_instructions: invoice.paymentInstructions,
    thank_you_note: invoice.thankYouNote,
    manual_items_reason: opts.manualReason ?? null,
  };
  const { data, error } = invoice.doctorId
    ? await supabase.rpc("invoice_create_with_doctor", { p: p as any, p_doctor: invoice.doctorId })
    : await supabase.rpc("invoice_create", { p: p as any });
  if (error) throw error;
  return data as { id: string; invoice_number: string };
}

/** Owner/admin: deletes an invoice and puts its stock back. An invoice that moved stock is kept as cancelled. */
export async function deleteInvoice(id: string): Promise<"deleted" | "cancelled"> {
  const { data, error } = await supabase.rpc("invoice_delete", { p_invoice: id });
  if (error) throw error;
  return data as "deleted" | "cancelled";
}

/** Friendly text for an error from the invoice functions. */
export function invoiceErrorText(e: any): string {
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  if (e?.code === "23505" && /invoice_number/i.test(msg)) return "That invoice number is already used. Change it, or clear it to get the next number.";
  if (/invoice_create_with_doctor/.test(msg)) return "Doctors aren't set up yet. Run supabase/schema/30_doctors.sql in Supabase, or remove the doctor to save.";
  return e?.message || "Something went wrong. Please try again.";
}

// ── Company details printed on invoices ──
/** Safesight's details from Company settings, plus the bank account marked "show on invoice". */
export async function loadBusinessSettings(): Promise<BusinessSettings & { payment_instructions?: string | null; thank_you_note?: string | null }> {
  const [{ data: c }, bank] = await Promise.all([
    supabase.from("company_settings").select("*").maybeSingle(),
    supabase.rpc("invoice_bank_details"),
  ]);
  const b = (bank.data && typeof bank.data === "object" ? bank.data : {}) as Record<string, any>;
  return {
    business_name: c?.name ?? "Safesight",
    business_address: c?.address ?? "",
    business_phone: c?.phone ?? "",
    business_email: c?.email ?? "",
    seal_url: c?.seal_url ?? "",
    signature_url: c?.signature_url ?? "",
    upi_id: b.upi_id ?? "",
    bank_name: b.bank_name ?? "",
    account_number: b.account_number ?? "",
    ifsc_code: b.ifsc_code ?? "",
    payment_instructions: c?.payment_instructions ?? null,
    thank_you_note: c?.thank_you_note ?? null,
  };
}