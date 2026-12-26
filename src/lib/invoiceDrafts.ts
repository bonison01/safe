// 📁 safesight/src/lib/invoiceDrafts.ts
// Draft invoices (table: invoice_drafts). Everyone who can make invoices sees the same drafts.
// A draft holds the whole invoice form. It can be edited any number of times, but it can't be
// downloaded or printed: saving it as a final invoice moves it into invoices and deletes the draft.
// The mobile app reads and writes the same rows, so a draft started on one can be finished on the other.
import { supabase } from "@/integrations/supabase/client";

export interface DraftPayload {
  /** The invoice exactly as the form holds it (same shape as Invoice on the Invoices page) */
  invoice: any;
  saleLocation?: string;
  allowManualItems?: boolean;
}

export interface InvoiceDraftRow {
  id: string;
  created_by: string | null;
  created_by_name: string | null;
  updated_by_name: string | null;
  invoice_number: string;
  invoice_date: string | null;
  customer_name: string;
  item_count: number;
  total: number;
  data: DraftPayload;
  created_at: string;
  updated_at: string;
}

export const DRAFT_LIST_COLS =
  "id, created_by, created_by_name, updated_by_name, invoice_number, invoice_date, customer_name, item_count, total, created_at, updated_at";

const db = () => (supabase as any).from("invoice_drafts");

/** Friendly message when the table hasn't been created yet */
const explain = (e: any): Error => {
  const msg = String(e?.message ?? e ?? "");
  if (/invoice_drafts/.test(msg) && /(does not exist|schema cache|not find)/i.test(msg)) {
    return new Error("Drafts aren't set up yet — run supabase/schema/20_invoices.sql in the Supabase SQL editor.");
  }
  return e instanceof Error ? e : new Error(msg || "Something went wrong");
};

export async function listDrafts(): Promise<InvoiceDraftRow[]> {
  const { data, error } = await db().select(DRAFT_LIST_COLS).order("updated_at", { ascending: false });
  if (error) throw explain(error);
  return (data ?? []).map((r: any) => ({ ...r, total: Number(r.total) || 0 }));
}

export async function countDrafts(): Promise<number> {
  const { count, error } = await db().select("id", { count: "exact", head: true });
  if (error) return 0;
  return count ?? 0;
}

export async function getDraft(id: string): Promise<InvoiceDraftRow> {
  const { data, error } = await db().select("*").eq("id", id).maybeSingle();
  if (error) throw explain(error);
  if (!data) throw new Error("This draft no longer exists — it may have been finalized or deleted.");
  return { ...data, total: Number(data.total) || 0 };
}

/** Insert a new draft (no id) or update an existing one. Returns the draft's id. */
export async function saveDraft(opts: {
  id?: string | null;
  byName: string | null;
  payload: DraftPayload;
}): Promise<string> {
  const inv = opts.payload.invoice ?? {};
  const row = {
    invoice_number: inv.invoiceNumber ?? "",
    invoice_date: inv.date || null,
    customer_name: inv.customer?.name ?? "",
    item_count: Array.isArray(inv.items) ? inv.items.length : 0,
    total: Number(inv.total) || 0,
    data: opts.payload,
    updated_by_name: opts.byName,
  };
  if (opts.id) {
    const { data, error } = await db().update(row).eq("id", opts.id).select("id").maybeSingle();
    if (error) throw explain(error);
    if (data?.id) return data.id;
    // The draft was deleted elsewhere — fall through and save it as a new one
  }
  const { data, error } = await db()
    .insert({ ...row, created_by_name: opts.byName })
    .select("id")
    .single();
  if (error) throw explain(error);
  return data.id;
}

export async function deleteDraft(id: string): Promise<void> {
  const { error } = await db().delete().eq("id", id);
  if (error) throw explain(error);
}
