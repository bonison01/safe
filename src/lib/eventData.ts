// 📁 safesight/src/lib/eventData.ts
// Events on Home: holidays, eye camps, meetings, a doctor's leave. An event can close online booking.
// Database side: supabase/schema/40_appointments.sql
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { dayLabel, timeLabel } from "@/lib/appointmentData";

export type CompanyEvent = Tables<"events">;
export type EventInput = Omit<TablesInsert<"events">, "id" | "created_at" | "updated_at" | "created_by">;
export const EVENT_KINDS: Record<string, { label: string; cls: string }> = {
  event:   { label: "Event",          cls: "bg-sky-50 text-sky-800" },
  camp:    { label: "Eye camp",       cls: "bg-emerald-50 text-emerald-800" },
  meeting: { label: "Meeting",        cls: "bg-violet-50 text-violet-800" },
  holiday: { label: "Holiday",        cls: "bg-amber-50 text-amber-900" },
  leave:   { label: "Doctor's leave", cls: "bg-zinc-100 text-zinc-700" },
};
export const kindInfo = (k: string) => EVENT_KINDS[k] ?? EVENT_KINDS.event;

/** Local date + n days, as yyyy-mm-dd */
export const addDays = (day: string, n: number) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
export const onDay = (e: CompanyEvent, day: string) => e.day <= day && e.end_day >= day;
export const eventWhen = (e: CompanyEvent) =>
  `${dayLabel(e.day)}${e.end_day !== e.day ? ` to ${dayLabel(e.end_day)}` : ""}${e.start_time && e.end_time ? `, ${timeLabel(e.start_time)} to ${timeLabel(e.end_time)}` : ""}`;

/** Events touching these days, soonest first */
export async function loadEvents(from: string, to: string): Promise<CompanyEvent[]> {
  const { data, error } = await supabase.from("events").select("*").gte("end_day", from).lte("day", to).order("day").order("start_time", { nullsFirst: true }).limit(500);
  if (error) throw error;
  return data ?? [];
}
export async function saveEvent(id: string | null, e: EventInput) {
  const { data, error } = await (id ? supabase.from("events").update(e).eq("id", id) : supabase.from("events").insert(e)).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("You don't have permission to change events.");
}
export async function deleteEvent(id: string) {
  const { data, error } = await supabase.from("events").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("You don't have permission to delete events.");
}
/** Appointments already booked during an event that closes bookings. They stay booked. */
export async function countClashes(e: EventInput): Promise<number> {
  let q = supabase.from("appointments").select("start_time, minutes").gte("day", e.day).lte("day", e.end_day).in("status", ["pending", "confirmed"]);
  if (e.doctor_id) q = q.eq("doctor_id", e.doctor_id);
  if (e.location_id) q = q.eq("location_id", e.location_id);
  const { data } = await q;
  const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  return (data ?? []).filter((a) => !e.start_time || !e.end_time || (mins(a.start_time) < mins(e.end_time) && mins(a.start_time) + a.minutes > mins(e.start_time))).length;
}