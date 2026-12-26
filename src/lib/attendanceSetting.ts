// 📁 safesight/src/lib/attendanceSetting.ts
// "Take attendance" settings.
//   company_settings.attendance_enabled → attendance on or off for the whole company
//   app_users.attendance_exempt         → turned off for one person (no reminder, not counted as absent)
// Only the owner and admins can change them (the database checks this too).
import { supabase } from "@/integrations/supabase/client";

/** Is attendance switched on for the company? */
export async function attendanceEnabled(): Promise<boolean> {
  const { data, error } = await supabase.from("company_settings").select("attendance_enabled").maybeSingle();
  if (error) throw error;
  return data?.attendance_enabled !== false;
}

/** Does attendance apply to the signed-in person (company on, and not turned off for them)? */
export async function attendanceOnForMe(): Promise<boolean> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const [on, me] = await Promise.all([
    attendanceEnabled(),
    supabase.from("app_users").select("attendance_exempt").eq("id", auth.user.id).maybeSingle(),
  ]);
  return on && !me.data?.attendance_exempt;
}

/** The people whose attendance is turned off */
export async function fetchAttendanceOff(): Promise<Set<string>> {
  const { data, error } = await supabase.from("app_users").select("id").eq("attendance_exempt", true);
  if (error) throw error;
  return new Set((data ?? []).map((r) => r.id));
}

/** Owner or admin: turn attendance on or off for one person (yourself included) */
export async function setMemberAttendance(userId: string, on: boolean) {
  const { data, error } = await supabase
    .from("app_users")
    .update({ attendance_exempt: !on })
    .eq("id", userId)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change this.");
}

/** Owner or admin: turn attendance on or off for the whole company */
export async function setAttendanceEnabled(enabled: boolean) {
  const { data: row, error: readErr } = await supabase.from("company_settings").select("id").maybeSingle();
  if (readErr) throw readErr;
  if (!row) throw new Error("Company settings are missing.");
  const { data, error } = await supabase
    .from("company_settings")
    .update({ attendance_enabled: enabled })
    .eq("id", row.id)
    .select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Only the owner or an admin can change this.");
}
