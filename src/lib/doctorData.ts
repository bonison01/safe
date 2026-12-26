// 📁 safesight/src/lib/doctorData.ts
// Reference doctors: the list, the doctor on an invoice, and the dashboards.
// Database side: supabase/schema/30_doctors.sql
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";

export type Doctor = Tables<"doctors">;
export type DoctorInput = Omit<TablesInsert<"doctors">, "id" | "created_at" | "updated_at" | "created_by">;

export interface DoctorStats {
  invoices: number;
  customers: number;
  sales: number;
  paid: number;
  due: number;
  months: { month: string; invoices: number; sales: number }[];
  products: { name: string; quantity: number; amount: number }[];
  /** Newest first, at most 1000 */
  list: { id: string; invoice_number: string; invoice_date: string; customer_name: string; total: number; paid: number; payment_status: string }[];
}
export interface DoctorSummary { doctor_id: string; invoices: number; customers: number; sales: number; due: number; last_date: string | null }
export interface Period { from: string | null; to: string | null }

/** Friendly text for a doctor error */
export function doctorErrorText(e: any): string {
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  if (e?.code === "PGRST205" || e?.code === "PGRST202" || e?.code === "42P01" || e?.code === "42703" || /schema cache/i.test(msg)) {
    return "Doctors aren't set up yet. Run supabase/schema/30_doctors.sql in the Supabase SQL editor.";
  }
  if (e?.code === "23505") return /user_id/.test(msg) ? "That login is already linked to another doctor." : "This doctor is already in the list.";
  return e?.message || "Something went wrong. Please try again.";
}

export async function loadDoctors(): Promise<Doctor[]> {
  const { data, error } = await supabase.from("doctors").select("*").order("name");
  if (error) throw error;
  return data ?? [];
}

/** The doctor linked to the signed-in person's login, if any */
export async function loadMyDoctor(userId: string): Promise<Doctor | null> {
  const { data, error } = await supabase.from("doctors").select("*").eq("user_id", userId).maybeSingle();
  if (error) return null; // e.g. the SQL hasn't been run yet
  return data;
}

export async function saveDoctor(id: string | null, d: DoctorInput): Promise<void> {
  const q = id ? supabase.from("doctors").update(d).eq("id", id) : supabase.from("doctors").insert(d);
  const { data, error } = await q.select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change doctors.");
}

export async function deleteDoctor(id: string): Promise<void> {
  const { data, error } = await supabase.from("doctors").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can delete doctors.");
}

/** How many invoices name this doctor */
export async function countDoctorInvoices(id: string): Promise<number> {
  const { count, error } = await supabase.from("invoices").select("id", { count: "exact", head: true }).eq("doctor_id", id);
  if (error) throw error;
  return count ?? 0;
}

/** Sets, changes or removes (null) the doctor on a saved invoice. Returns the name now on it. */
export async function setInvoiceDoctor(invoiceId: string, doctorId: string | null): Promise<string | null> {
  const { data, error } = await supabase.from("invoices").update({ doctor_id: doctorId }).eq("id", invoiceId).select("doctor_name");
  if (error) throw error;
  if (!data?.length) throw new Error("You can't change this invoice.");
  return data[0].doctor_name;
}

const toStats = (v: any): DoctorStats => ({
  invoices: Number(v?.invoices) || 0, customers: Number(v?.customers) || 0,
  sales: Number(v?.sales) || 0, paid: Number(v?.paid) || 0, due: Number(v?.due) || 0,
  months: v?.months ?? [], products: v?.products ?? [], list: v?.list ?? [],
});

/** One doctor's numbers. doctorId null = the signed-in doctor's own. */
export async function loadDoctorStats(doctorId: string | null, p: Period): Promise<DoctorStats> {
  const range = { p_from: p.from, p_to: p.to };
  const { data, error } = doctorId
    ? await supabase.rpc("doctor_dashboard", { p_doctor: doctorId, ...range })
    : await supabase.rpc("my_doctor_dashboard", range);
  if (error) throw error;
  return toStats(data);
}

export async function loadDoctorSummaries(p: Period): Promise<Map<string, DoctorSummary>> {
  const { data, error } = await supabase.rpc("doctor_summaries", { p_from: p.from, p_to: p.to });
  if (error) throw error;
  return new Map(((data ?? []) as any[]).map((r) => [r.doctor_id as string, {
    doctor_id: r.doctor_id, invoices: Number(r.invoices), customers: Number(r.customers), sales: Number(r.sales), due: Number(r.due), last_date: r.last_date,
  }]));
}

// ── Periods ──
export type PeriodKey = "month" | "3m" | "fy" | "all" | "custom";
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "month", label: "This month" }, { key: "3m", label: "Last 3 months" },
  { key: "fy", label: "This financial year" }, { key: "all", label: "All time" }, { key: "custom", label: "Choose dates" },
];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function periodRange(key: PeriodKey, custom: Period): Period {
  const now = new Date();
  if (key === "month") return { from: ymd(new Date(now.getFullYear(), now.getMonth(), 1)), to: null };
  if (key === "3m") return { from: ymd(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: null };
  if (key === "fy") return { from: `${now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1}-04-01`, to: null };
  if (key === "custom") return custom;
  return { from: null, to: null };
}

/** ₹1,500 or ₹1,500.50 */
export const money = (n: number) => {
  const v = Number(n) || 0;
  return `₹${v.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 })}`;
};
export const niceDate = (d?: string | null) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";