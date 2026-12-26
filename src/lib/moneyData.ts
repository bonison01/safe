// 📁 safesight/src/lib/moneyData.ts
// One money ledger: cash_transactions. Every rupee in or out is one row:
//   source 'manual'   → typed in on Cashbook / Cashflow
//   source 'invoice'  → money received for an invoice (Invoices pages)
//   source 'purchase' → money paid for a purchase bill (Purchases page)
//   source 'loan'     → money lent / borrowed with a loan party (Loans page)
// Cashbook, Cashflow and Loans all read this table, so a payment entered once shows everywhere.
// Each row has a location. People limited to some locations only get those rows (50_cashflow_locations.sql).
// Changing or deleting a row is for the owner and admins only (the database enforces this).
import { supabase } from "@/integrations/supabase/client";

export type PayMethod = "cash" | "upi" | "bank_transfer" | "card" | "cheque" | "other";
export type MoneySource = "manual" | "invoice" | "purchase" | "loan";

export interface MoneyRow {
  id: string;
  date: string;
  direction: "in" | "out";
  amount: number;
  method: PayMethod;
  source: MoneySource;
  category: string | null;
  description: string | null;
  party_name: string | null;
  reference_no: string | null;
  notes: string | null;
  invoice_id: string | null;
  purchase_id: string | null;
  loan_party_id: string | null;
  location_id: string | null;
  created_by: string | null;
  /** Name (or email) of who added it */
  created_by_name: string | null;
  created_at: string;
}

const num = (v: unknown) => Number(v) || 0;

/** Supabase returns at most 1000 rows per request; this reads every page. */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const SELECT = "*, app_users(full_name, email)";
const toRow = (r: any): MoneyRow => ({
  id: r.id,
  date: r.txn_date,
  direction: r.direction,
  amount: num(r.amount),
  method: r.method,
  source: r.source,
  category: r.category,
  description: r.description,
  party_name: r.party_name,
  reference_no: r.reference_no,
  notes: r.notes,
  invoice_id: r.invoice_id,
  purchase_id: r.purchase_id,
  loan_party_id: r.loan_party_id,
  location_id: r.location_id ?? null,
  created_by: r.created_by,
  created_by_name: r.app_users?.full_name || r.app_users?.email || null,
  created_at: r.created_at,
});

/** Money rows between two dates (either may be empty), newest first. Only rows you may see come back. */
export async function loadMoney(opts: { from?: string | null; to?: string | null; source?: MoneySource; loanPartyId?: string } = {}): Promise<MoneyRow[]> {
  const rows = await fetchAll<any>((a, b) => {
    let q = supabase.from("cash_transactions").select(SELECT);
    if (opts.from) q = q.gte("txn_date", opts.from);
    if (opts.to) q = q.lte("txn_date", opts.to);
    if (opts.source) q = q.eq("source", opts.source);
    if (opts.loanPartyId) q = q.eq("loan_party_id", opts.loanPartyId);
    return q.order("txn_date", { ascending: false }).order("created_at", { ascending: false }).order("id").range(a, b);
  });
  return rows.map(toRow);
}

export interface MoneyInput {
  date: string;
  direction: "in" | "out";
  amount: number;
  method: PayMethod;
  category?: string | null;
  description?: string | null;
  party_name?: string | null;
  reference_no?: string | null;
  notes?: string | null;
  /** Left out = not changed */
  location_id?: string | null;
}

const clean = (m: MoneyInput) => ({
  txn_date: m.date,
  direction: m.direction,
  amount: Math.round(num(m.amount) * 100) / 100,
  method: m.method,
  category: m.category?.trim() || null,
  description: m.description?.trim() || null,
  party_name: m.party_name?.trim() || null,
  reference_no: m.reference_no?.trim() || null,
  notes: m.notes?.trim() || null,
  ...(m.location_id !== undefined ? { location_id: m.location_id } : {}),
});

/** A typed-in entry (Cashbook / Cashflow) */
export async function addMoney(m: MoneyInput): Promise<void> {
  const { error } = await supabase.from("cash_transactions").insert({ ...clean(m), source: "manual" });
  if (error) throw error;
}

/** Owner/admin: change a typed-in entry */
export async function updateMoney(id: string, m: MoneyInput): Promise<void> {
  const { data, error } = await supabase.from("cash_transactions").update(clean(m)).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change entries.");
}

/** Owner/admin: put an entry under another location */
export async function setMoneyLocation(id: string, locationId: string | null): Promise<void> {
  const { data, error } = await supabase.from("cash_transactions").update({ location_id: locationId }).eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change entries.");
}

/** Owner/admin: delete an entry */
export async function deleteMoney(id: string): Promise<void> {
  const { data, error } = await supabase.from("cash_transactions").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can delete entries.");
}

/** Cashflow shows two modes: Cash, and everything else as GPay (UPI / bank / card…) */
export const modeOfMethod = (m: PayMethod): "Cash" | "GPay" => (m === "cash" ? "Cash" : "GPay");
export const methodOfMode = (m: "Cash" | "GPay"): PayMethod => (m === "Cash" ? "cash" : "upi");

// ── Loans ──
export type PartyType = "person" | "company";
export interface LoanParty {
  party_id: string;
  name: string;
  party_type: PartyType;
  phone: string | null;
  notes: string | null;
  created_at: string;
  total_given: number;
  total_taken: number;
  /** given − taken: > 0 they owe us, < 0 we owe them */
  balance: number;
  txn_count: number;
  last_txn_date: string | null;
}

/** Every loan party with what was given / taken */
export async function loadLoanParties(): Promise<LoanParty[]> {
  const [parties, txns] = await Promise.all([
    fetchAll<any>((a, b) => supabase.from("loan_parties").select("*").order("name").range(a, b)),
    fetchAll<any>((a, b) => supabase.from("cash_transactions").select("loan_party_id, direction, amount, txn_date")
      .eq("source", "loan").range(a, b)),
  ]);
  return parties.map((p) => {
    const mine = txns.filter((t) => t.loan_party_id === p.id);
    const given = mine.filter((t) => t.direction === "out").reduce((s, t) => s + num(t.amount), 0);
    const taken = mine.filter((t) => t.direction === "in").reduce((s, t) => s + num(t.amount), 0);
    const last = mine.map((t) => t.txn_date as string).sort().pop() ?? null;
    return {
      party_id: p.id, name: p.name, party_type: p.kind === "person" ? "person" : "company", phone: p.phone, notes: p.notes,
      created_at: p.created_at, total_given: given, total_taken: taken, balance: Math.round((given - taken) * 100) / 100,
      txn_count: mine.length, last_txn_date: last,
    };
  });
}

/** Adds a person / company. Refuses a name already in the list. Returns its id. */
export async function addLoanParty(p: { name: string; type: PartyType; phone?: string; notes?: string }): Promise<string> {
  const name = p.name.trim();
  const { data: same } = await supabase.from("loan_parties").select("id").ilike("name", name.replace(/[\\%_]/g, (c) => `\\${c}`));
  if (same?.length) throw new Error(`"${name}" is already in the list. Pick it from the list instead.`);
  const { data, error } = await supabase.from("loan_parties")
    .insert({ name, kind: p.type === "person" ? "person" : "business", phone: p.phone?.trim() || null, notes: p.notes?.trim() || null })
    .select("id").single();
  if (error) throw error;
  return data.id;
}

export async function deleteLoanParty(id: string): Promise<void> {
  const { error } = await supabase.from("loan_parties").delete().eq("id", id);
  if (error) throw error;
}

export interface LoanTxn {
  id: string;
  party_id: string;
  direction: "taken" | "given";
  txn_date: string;
  amount: number;
  payment_mode: "Cash" | "GPay";
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export async function loadLoanTxns(partyId: string): Promise<LoanTxn[]> {
  return (await loadMoney({ loanPartyId: partyId })).map((t) => ({
    id: t.id, party_id: partyId, direction: t.direction === "in" ? "taken" : "given", txn_date: t.date, amount: t.amount,
    payment_mode: modeOfMethod(t.method), note: t.notes ?? null, created_by: t.created_by_name, created_at: t.created_at,
  }));
}

/** Money taken from (in) or given to (out) a loan party. It shows in Cashflow too. */
export async function addLoanTxn(t: { partyId: string; partyName: string; direction: "taken" | "given"; date: string; amount: number; mode: "Cash" | "GPay"; note?: string | null; locationId?: string | null }) {
  const { error } = await supabase.from("cash_transactions").insert({
    txn_date: t.date,
    direction: t.direction === "taken" ? "in" : "out",
    amount: Math.round(num(t.amount) * 100) / 100,
    method: methodOfMode(t.mode),
    source: "loan",
    loan_party_id: t.partyId,
    category: "Loan",
    description: `${t.direction === "taken" ? "Loan taken from" : "Loan given to"} ${t.partyName}`,
    party_name: t.partyName,
    location_id: t.locationId || null,
    notes: t.note?.trim() || null,
  });
  if (error) throw error;
}