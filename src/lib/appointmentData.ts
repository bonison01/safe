// 📁 safesight/src/lib/appointmentData.ts
// Appointments: public booking (/book), staff list (/appointments) and booking rules.
// Database side: supabase/schema/40_appointments.sql. All days and times are Indian time.
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";

export type Appointment = Tables<"appointments">;
export type AppointmentStatus = "pending" | "confirmed" | "done" | "cancelled" | "no_show";
/** Opening times by weekday: "1" = Monday … "7" = Sunday */
export type Hours = Record<string, Ranges>;
/** One day's times: [["10:00", "13:00"], ["14:00", "18:00"]]. Empty = closed */
export type Ranges = [string, string][];
export type AppointmentSettings = Omit<Tables<"appointment_settings">, "hours"> & { hours: Hours };
export interface DaySlots { day: string; slots: string[] }

export interface Brand { name: string; logo?: string | null; address?: string | null; phone?: string | null }
export interface BookingPage {
  enabled: boolean;
  brand: Brand;
  note?: string | null;
  services?: string[];
  days_ahead?: number;
  auto_confirm?: boolean;
  slot_minutes?: number;
  today?: string;
  locations?: { id: string; name: string; address: string | null }[];
  doctors?: { id: string; name: string; specialization: string | null }[];
}
export interface PublicAppointment {
  code: string; name: string; service: string | null; day: string; time: string; minutes: number; status: AppointmentStatus;
  cancelled_by: "customer" | "staff" | null; cancel_reason: string | null; doctor: string | null;
  location: string | null; address: string | null; can_cancel: boolean; brand: Brand;
}

export const STATUS: Record<AppointmentStatus, { label: string; cls: string }> = {
  pending:   { label: "Waiting for confirmation", cls: "bg-amber-50 text-amber-800" },
  confirmed: { label: "Confirmed",                cls: "bg-emerald-50 text-emerald-700" },
  done:      { label: "Completed",                cls: "bg-sky-50 text-sky-800" },
  cancelled: { label: "Cancelled",                cls: "bg-red-50 text-red-600" },
  no_show:   { label: "Didn't come",              cls: "bg-zinc-100 text-zinc-700" },
};
export const statusInfo = (s: string) => STATUS[s as AppointmentStatus] ?? STATUS.pending;

export const isTaken = (e: any) => e?.hint === "FULL";
export function appointmentErrorText(e: any): string {
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  if (["PGRST205", "PGRST202", "42P01", "42703"].includes(e?.code) || /schema cache/i.test(msg)) {
    return "Appointments aren't set up yet. Run supabase/schema/40_appointments.sql in the Supabase SQL editor.";
  }
  if (/failed to fetch|networkerror|load failed|aborted/i.test(msg)) return "Couldn't connect. Check your internet connection and try again.";
  return e?.message || "Something went wrong. Please try again.";
}

const call = async <T,>(fn: string, args: Record<string, unknown> = {}): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

// ── Public ──
export const loadBookingPage = () => call<BookingPage>("appointment_page");
export const loadPublicSlots = (location: string, doctor: string | null) => call<DaySlots[]>("appointment_slots", { p_location: location, p_doctor: doctor });
export const bookAppointment = (p: Record<string, unknown>) => call<{ token: string; code: string; status: AppointmentStatus }>("appointment_book", { p });
export const lookupAppointment = (token: string) => call<PublicAppointment | null>("appointment_lookup", { p_token: token });
export const cancelMyAppointment = (token: string) => call<void>("appointment_cancel", { p_token: token });

// ── Staff ──
export type Tab = "requests" | "today" | "upcoming" | "past";
export async function loadAppointments(tab: Tab): Promise<Appointment[]> {
  const today = todayIST();
  let q = supabase.from("appointments").select("*").limit(500);
  if (tab === "requests") q = q.eq("status", "pending").gte("day", today);
  if (tab === "today") q = q.eq("day", today);
  if (tab === "upcoming") q = q.gt("day", today).neq("status", "cancelled");
  if (tab === "past") q = q.lt("day", today);
  const asc = tab !== "past";
  const { data, error } = await q.order("day", { ascending: asc }).order("start_time", { ascending: asc });
  if (error) throw error;
  return data ?? [];
}
/** Everything not cancelled between two days */
export async function loadRange(from: string, to: string): Promise<Appointment[]> {
  const { data, error } = await supabase.from("appointments").select("*").gte("day", from).lte("day", to).neq("status", "cancelled").order("day").order("start_time").limit(1000);
  if (error) throw error;
  return data ?? [];
}
/** One doctor's upcoming appointments, for staff */
export async function loadDoctorUpcoming(doctorId: string): Promise<Appointment[]> {
  const { data, error } = await supabase.from("appointments").select("*").eq("doctor_id", doctorId).gte("day", todayIST()).in("status", ["pending", "confirmed"]).order("day").order("start_time").limit(200);
  if (error) throw error;
  return data ?? [];
}
export async function countRequests(): Promise<number> {
  const { count, error } = await supabase.from("appointments").select("id", { count: "exact", head: true }).eq("status", "pending").gte("day", todayIST());
  return error ? 0 : count ?? 0;
}
export const loadStaffSlots = (location: string, doctor: string | null, from: string) =>
  call<DaySlots[]>("appointment_staff_slots", { p_location: location, p_doctor: doctor, p_from: from, p_days: 1 });
export const saveAppointment = (p: Record<string, unknown>, force = false) => call<string>("appointment_save", { p, p_force: force });
export const setAppointmentStatus = (id: string, status: AppointmentStatus, reason?: string) =>
  call<void>("appointment_set_status", { p_id: id, p_status: status, p_reason: reason || null });
export async function deleteAppointment(id: string) {
  const { data, error } = await supabase.from("appointments").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can delete appointments.");
}

export async function loadAppointmentSettings(): Promise<AppointmentSettings> {
  const { data, error } = await supabase.from("appointment_settings").select("*").single();
  if (error) throw error;
  return data as unknown as AppointmentSettings;
}
export async function saveAppointmentSettings(patch: TablesUpdate<"appointment_settings">) {
  const { data, error } = await supabase.from("appointment_settings").update(patch).eq("id", true).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change booking settings.");
}

export interface MyAppointment { id: string; day: string; start_time: string; minutes: number; name: string; service: string | null; notes: string | null; location_name: string | null; status: AppointmentStatus }
/** The signed-in doctor's own upcoming appointments */
export const loadMyAppointments = () => call<MyAppointment[]>("my_appointments");

// ── When a doctor can be booked ──
export interface Timings {
  online: boolean; bookable: boolean; slot_minutes: number; today: string;
  shop: Hours;
  /** null = the same as the shop */
  week: Hours | null;
  /** Dates with their own times (none = day off) */
  days: { day: string; ranges: Ranges }[];
  /** Shop holidays and events that stop bookings */
  closed: { title: string; day: string; end_day: string; start_time: string | null; end_time: string | null }[];
}
/** doctorId null = the signed-in doctor. Saving returns how many booked appointments no longer fit the times. */
export const loadTimings = (doctorId: string | null) => call<Timings>("doctor_timings", { p_doctor: doctorId });
export const saveWeek = (doctorId: string | null, hours: Hours | null) => call<number>("doctor_set_week", { p_doctor: doctorId, p_hours: hours });
export const saveDay = (doctorId: string | null, day: string, ranges: Ranges | null) => call<number>("doctor_set_day", { p_doctor: doctorId, p_day: day, p_ranges: ranges });

// ── Days & times ──
export const todayIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const at = (day: string) => new Date(`${day}T00:00:00`);
export const dayLabel = (day: string) => at(day).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const dayParts = (day: string) => ({
  week: at(day).toLocaleDateString("en-IN", { weekday: "short" }), date: at(day).getDate(), month: at(day).toLocaleDateString("en-IN", { month: "short" }),
});
/** "14:30:00" → "2:30 pm" */
export const timeLabel = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};

export const appointmentUrl = (token: string) => `${window.location.origin}/appointment/${token}`;
/** WhatsApp chat with the message ready to send; staff still press send */
export function whatsappUrl(a: Appointment, company: string): string {
  let n = a.phone.replace(/\D/g, "").replace(/^0+/, "");
  if (n.length === 10) n = `91${n}`;
  const when = `${dayLabel(a.day)} at ${timeLabel(a.start_time)}`;
  const where = [a.location_name, a.doctor_name && `with ${a.doctor_name}`].filter(Boolean).join(", ");
  const text = a.status === "cancelled" ? `Hello ${a.name}, your appointment at ${company} on ${when} has been cancelled.${a.cancel_reason ? ` ${a.cancel_reason}` : ""}`
    : a.status === "pending" ? `Hello ${a.name}, we received your appointment request at ${company} for ${when}. Details: ${appointmentUrl(a.token)}`
    : `Hello ${a.name}, your appointment at ${company} is confirmed for ${when}${where ? ` (${where})` : ""}. See or cancel it here: ${appointmentUrl(a.token)}`;
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}