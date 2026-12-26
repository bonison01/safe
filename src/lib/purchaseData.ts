// 📁 safesight/src/lib/purchaseData.ts
// Purchases (bills from suppliers) and suppliers.
// Saving, paying and deleting go through database functions (supabase/schema/30_purchases_attendance_store.sql),
// which also put the stock into inventory and record payments in the Cashbook.
import { supabase } from "@/integrations/supabase/client";

export interface Supplier {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  gstin?: string;
}

export interface SavedPurchaseItem {
  id: string;
  line_no: number;
  variant_id: string | null;
  description: string;
  hsn_code: string | null;
  quantity: number;
  unit_cost: number;
  tax_rate: number;
  tax_amount: number;
  amount: number;
}

export interface SavedPurchase {
  id: string;
  purchase_number: string;
  supplier_bill_no: string | null;
  purchase_date: string;
  status: "draft" | "final" | "cancelled";
  location_id: string | null;
  supplier_id: string | null;
  supplier_name: string;
  supplier_email: string | null;
  supplier_phone: string | null;
  supplier_address: string | null;
  supplier_gstin: string | null;
  subtotal: number;
  tax_rate: number;
  discount_amount: number;
  tax_amount: number;
  total: number;
  amount_paid: number;
  payment_status: "Paid" | "Partial" | "Unpaid";
  notes: string | null;
  created_at: string;
  purchase_items: SavedPurchaseItem[];
}

export type PayMethod = "cash" | "upi" | "bank_transfer" | "card" | "cheque" | "other";

export const PAY_METHODS: { value: PayMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI / GPay" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "card", label: "Card" },
  { value: "cheque", label: "Cheque" },
  { value: "other", label: "Other" },
];

const n = (v: unknown) => Number(v ?? 0) || 0;

export async function loadPurchases(): Promise<SavedPurchase[]> {
  const out: SavedPurchase[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await (supabase as any)
      .from("purchase_invoices")
      .select("*, purchase_items(*)")
      .order("purchase_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw error;
    for (const r of data ?? []) {
      out.push({
        ...r,
        subtotal: n(r.subtotal), tax_rate: n(r.tax_rate), discount_amount: n(r.discount_amount),
        tax_amount: n(r.tax_amount), total: n(r.total), amount_paid: n(r.amount_paid),
        purchase_items: ((r.purchase_items ?? []) as any[])
          .map((i) => ({ ...i, quantity: n(i.quantity), unit_cost: n(i.unit_cost), tax_rate: n(i.tax_rate),
                         tax_amount: n(i.tax_amount), amount: n(i.amount) }))
          .sort((a, b) => a.line_no - b.line_no),
      });
    }
    if (!data || data.length < 1000) return out;
  }
}

export async function loadSuppliers(): Promise<Supplier[]> {
  const { data, error } = await supabase.from("suppliers").select("*").order("name");
  if (error) throw error;
  return (data ?? []).map((s: any) => ({
    id: s.id, name: s.name, email: s.email ?? "", phone: s.phone ?? "", address: s.address ?? "", gstin: s.gstin ?? "",
  }));
}

export async function addSupplier(s: Omit<Supplier, "id">): Promise<Supplier> {
  const name = s.name.trim();
  if (!name) throw new Error("Enter the supplier's name");
  const { data, error } = await supabase
    .from("suppliers")
    .insert({
      name,
      email: s.email.trim() || null,
      phone: s.phone.trim() || null,
      address: s.address.trim() || null,
      gstin: s.gstin?.trim().toUpperCase() || null,
    })
    .select()
    .single();
  if (error) throw error;
  return { id: data.id, name: data.name, email: data.email ?? "", phone: data.phone ?? "", address: data.address ?? "", gstin: data.gstin ?? "" };
}

export interface PurchaseInput {
  purchase_number?: string;
  supplier_bill_no?: string;
  purchase_date: string;
  status: "draft" | "final";
  supplier: Supplier;
  /** Location name where the stock goes; empty = the default location */
  location?: string | null;
  items: {
    description: string;
    product_id?: string | null;
    variant_id?: string | null;
    add_to_inventory: boolean;
    new_product?: { name: string; unit?: string; category?: string };
    hsn_code?: string;
    quantity: number;
    unit_cost: number;
    tax_rate: number;
    tax_amount: number;
    amount: number;
  }[];
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  discount_amount: number;
  total: number;
  notes?: string;
  payments: { method: PayMethod; amount: number }[];
  /** When confirming or re-saving a draft: the draft this replaces */
  replace_draft_id?: string | null;
}

export async function createPurchase(p: PurchaseInput): Promise<{ id: string; purchase_number: string }> {
  const { data, error } = await (supabase as any).rpc("purchase_create", { p });
  if (error) throw error;
  return data;
}

/** Replaces what was paid. [] = unpaid. */
export async function setPurchasePayment(id: string, payments: { method: PayMethod; amount: number }[]) {
  const { error } = await (supabase as any).rpc("purchase_set_payment", { p_purchase: id, p_payments: payments });
  if (error) throw error;
}

/** Owner/admin. "cancelled" when the bill had put stock in (it is kept, marked cancelled). */
export async function deletePurchase(id: string): Promise<"deleted" | "cancelled"> {
  const { data, error } = await (supabase as any).rpc("purchase_delete", { p_purchase: id });
  if (error) throw error;
  return data;
}

export function purchaseErrorText(e: any): string {
  const msg: string = e?.message || String(e ?? "");
  if (/duplicate key.*purchase_number/i.test(msg) || e?.code === "23505")
    return "That purchase number is already used. Leave it blank to number it automatically.";
  if (/row-level security|permission denied/i.test(msg)) return "You don't have permission to do this.";
  return msg || "Something went wrong.";
}
