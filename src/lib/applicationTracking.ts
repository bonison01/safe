// 📁 invoicenov2/src/lib/applicationTracking.ts
// Applicants tracking their own job application (no login) — used by /application and the apply page.
// Database: supabase/hr_application_tracking.sql (hr_track_application, hr_withdraw_application, hr_find_applications).
// Applications made on this device are remembered in the browser, so "Track your application" can list them.
import { supabase } from "@/integrations/supabase/client";

export type Stage = "received" | "review" | "shortlisted" | "interview" | "offer" | "hired" | "not_selected" | "withdrawn";

export interface TrackedApplication {
  first_name: string;
  email: string | null;
  applied_at: string;
  updated_at: string;
  status: string;
  stage: Stage;
  interview_at: string | null;
  withdrawn_at: string | null;
  can_withdraw: boolean;
  resume_name: string | null;
  job: { title: string; location: string | null; employment_type: string | null; ref_no: string | null; apply_token: string | null; accent: string | null };
  company: { name: string | null; logo: string | null; phone: string | null; email: string | null };
}
export interface FoundApplication { track: string; applied_at: string; job_title: string; company: string | null; stage: Stage }

/** The steps shown on the tracker, in order */
export const STEPS: { stage: Stage; label: string }[] = [
  { stage: "received", label: "Received" },
  { stage: "review", label: "Under review" },
  { stage: "shortlisted", label: "Shortlisted" },
  { stage: "interview", label: "Interview" },
  { stage: "offer", label: "Offer" },
  { stage: "hired", label: "Hired" },
];

/** What each stage means, in plain words for the applicant */
export const STAGE_INFO: Record<Stage, { label: string; text: string; tone: "info" | "good" | "done" | "closed" }> = {
  received: { label: "Application received", text: "The company has your application. They'll look at it soon.", tone: "info" },
  review: { label: "Under review", text: "The company is looking at your application.", tone: "info" },
  shortlisted: { label: "Shortlisted", text: "Good news — you've been shortlisted. The company may contact you for the next step.", tone: "good" },
  interview: { label: "Interview", text: "You've been invited to an interview. Keep your phone close — the company will share the details.", tone: "good" },
  offer: { label: "Offer made", text: "The company has made you an offer. They'll contact you with the details.", tone: "good" },
  hired: { label: "Hired", text: "Congratulations — you've been hired for this job!", tone: "done" },
  not_selected: { label: "Not selected", text: "The company has decided not to go ahead with your application this time. Thank you for applying — keep an eye on other jobs.", tone: "closed" },
  withdrawn: { label: "Withdrawn", text: "You withdrew this application. The company won't consider it any more.", tone: "closed" },
};

export const trackPath = (token: string) => `/application/${token}`;
export const trackUrl = (token: string) => `${window.location.origin}${trackPath(token)}`;
export const isUuid = (s?: string | null) => !!s && /^[0-9a-f-]{36}$/i.test(s);

// ── Remembered on this device ────────────────────────────────────────────────
const KEY = "mateng:my-applications";
export interface SavedApplication { track: string; job_title: string; company: string | null; applied_at: string }

export function savedApplications(): SavedApplication[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => isUuid(x?.track)) : [];
  } catch { return []; }
}
export function rememberApplication(a: SavedApplication) {
  try {
    const list = [a, ...savedApplications().filter((x) => x.track !== a.track)].slice(0, 30);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch { /* private mode */ }
}
export function forgetApplication(track: string) {
  try { localStorage.setItem(KEY, JSON.stringify(savedApplications().filter((x) => x.track !== track))); } catch { /* fine */ }
}

// ── Database ─────────────────────────────────────────────────────────────────
const notSetUp = (m: string) => /hr_track_application|hr_withdraw_application|hr_find_applications|function .* does not exist/i.test(m);

export async function fetchApplication(track: string): Promise<TrackedApplication | null> {
  const { data, error } = await (supabase as any).rpc("hr_track_application", { p_track: track });
  if (error) throw new Error(notSetUp(error.message) ? "Application tracking isn't switched on yet. Please contact the company." : error.message);
  return (data ?? null) as TrackedApplication | null;
}

export async function withdrawApplication(track: string, reason: string) {
  const { error } = await (supabase as any).rpc("hr_withdraw_application", { p_track: track, p_reason: reason.trim() || null });
  if (error) throw new Error(notSetUp(error.message) ? "Withdrawing isn't switched on yet. Please contact the company." : error.message);
}

export async function findApplications(email: string, phone: string): Promise<FoundApplication[]> {
  const { data, error } = await (supabase as any).rpc("hr_find_applications", { p_email: email.trim(), p_phone: phone.trim() });
  if (error) throw new Error(notSetUp(error.message) ? "Finding applications isn't switched on yet." : error.message);
  return (data ?? []) as FoundApplication[];
}