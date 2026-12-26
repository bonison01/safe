// 📁 invoicenov2/src/lib/hrApplicants.ts
// HR applicants: statuses, the public form link, resume upload / open, contact links and CSV export.
import { supabase } from "@/integrations/supabase/client";

export type ApplicantStatus = "new" | "screening" | "shortlisted" | "interview" | "offered" | "hired" | "rejected" | "on_hold" | "withdrawn";

/** In pipeline order. `cls` = badge colours, `dot` = small dot colour */
export const APPLICANT_STATUSES: { value: ApplicantStatus; label: string; cls: string; dot: string }[] = [
  { value: "new", label: "New", cls: "bg-sky-50 text-sky-700 border-sky-200", dot: "bg-sky-500" },
  { value: "screening", label: "Screening", cls: "bg-indigo-50 text-indigo-700 border-indigo-200", dot: "bg-indigo-500" },
  { value: "shortlisted", label: "Shortlisted", cls: "bg-violet-50 text-violet-700 border-violet-200", dot: "bg-violet-500" },
  { value: "interview", label: "Interview", cls: "bg-amber-50 text-amber-800 border-amber-200", dot: "bg-amber-500" },
  { value: "offered", label: "Offered", cls: "bg-teal-50 text-teal-700 border-teal-200", dot: "bg-teal-500" },
  { value: "hired", label: "Hired", cls: "bg-green-50 text-green-700 border-green-200", dot: "bg-green-600" },
  { value: "on_hold", label: "On hold", cls: "bg-gray-100 text-gray-700 border-gray-200", dot: "bg-gray-400" },
  { value: "rejected", label: "Rejected", cls: "bg-red-50 text-red-600 border-red-200", dot: "bg-red-500" },
  { value: "withdrawn", label: "Withdrawn", cls: "bg-gray-50 text-gray-500 border-gray-200", dot: "bg-gray-300" },
];
export const statusInfo = (s?: string | null) => APPLICANT_STATUSES.find((x) => x.value === s) ?? APPLICANT_STATUSES[0];
/** Still in the running (not hired / rejected / withdrawn) */
export const isActive = (s?: string | null) => !["hired", "rejected", "withdrawn"].includes(String(s));

export const NOTICE_PERIODS = ["Immediate", "15 days", "1 month", "2 months", "3 months", "More than 3 months"];
export const SOURCES: { value: string; label: string }[] = [
  { value: "form", label: "Application form" }, { value: "manual", label: "Added by team" },
  { value: "referral", label: "Referral" }, { value: "walk_in", label: "Walk-in" }, { value: "other", label: "Other" },
];
export const NOTE_KINDS: { value: string; label: string; icon: string }[] = [
  { value: "note", label: "Note", icon: "📝" }, { value: "call", label: "Call", icon: "📞" }, { value: "email", label: "Email", icon: "✉️" },
  { value: "whatsapp", label: "WhatsApp", icon: "💬" }, { value: "status", label: "Status", icon: "🔄" }, { value: "follow_up", label: "Follow-up", icon: "⏰" },
  { value: "interview", label: "Interview", icon: "🗓️" }, { value: "priority", label: "Priority", icon: "⭐" },
];

export interface Applicant {
  id: string; job_id: string; owner_id: string;
  full_name: string; email: string | null; phone: string | null; location: string | null;
  current_title: string | null; current_company: string | null; experience_years: number | null;
  current_salary: number | null; expected_salary: number | null; notice_period: string | null;
  linkedin: string | null; portfolio: string | null; cover_note: string | null;
  resume_path: string | null; resume_name: string | null; resume_size: number | null;
  status: ApplicantStatus; priority: boolean; rating: number | null;
  follow_up_date: string | null; follow_up_note: string | null; interview_at: string | null;
  source: string; last_contacted_at: string | null; created_by: string | null; created_at: string; updated_at: string;
  answers?: { id: string; q: string; type: string; a: string }[] | null;
}
export interface ApplicantNote { id: string; applicant_id: string; author_id: string | null; kind: string; body: string; created_at: string }

/** The public application link for a job */
export const applyUrl = (token?: string | null) => (token ? `${window.location.origin}/apply/${token}` : "");

export const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const followUpState = (a: Pick<Applicant, "follow_up_date">) => {
  if (!a.follow_up_date) return null;
  const t = todayYmd();
  return a.follow_up_date < t ? "overdue" : a.follow_up_date === t ? "today" : "later";
};

// ── Resumes ──
export const RESUME_TYPES = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png"];
export const RESUME_ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png";
export const RESUME_MAX = 5 * 1024 * 1024;

export function resumeProblem(f: File): string | null {
  const okType = RESUME_TYPES.includes(f.type) || /\.(pdf|docx?|jpe?g|png)$/i.test(f.name);
  if (!okType) return "Please attach a PDF, Word document or photo (JPG / PNG).";
  if (f.size > RESUME_MAX) return "The file is larger than 5 MB — please attach a smaller one.";
  if (f.size === 0) return "That file is empty.";
  return null;
}

/** Uploads into the job's private folder; returns the stored path */
export async function uploadResume(token: string, f: File): Promise<string> {
  const safe = f.name.replace(/[^A-Za-z0-9._-]+/g, "-").slice(-80) || "resume";
  const path = `${token}/${crypto.randomUUID()}-${safe}`;
  const type = f.type || (/\.pdf$/i.test(f.name) ? "application/pdf" : /\.docx$/i.test(f.name) ? RESUME_TYPES[2] : /\.doc$/i.test(f.name) ? RESUME_TYPES[1] : undefined);
  const { error } = await supabase.storage.from("hr-resumes").upload(path, f, { upsert: false, contentType: type, cacheControl: "3600" });
  if (error) throw new Error(/bucket|not found/i.test(error.message) ? "Resume storage isn't set up yet." : /row-level|policy/i.test(error.message) ? "This job is no longer accepting applications." : error.message);
  return path;
}

/** A short-lived link to view / download a resume (team only) */
export async function resumeLink(path: string, download?: string) {
  const { data, error } = await supabase.storage.from("hr-resumes").createSignedUrl(path, 60 * 10, download ? { download } : undefined);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? "Couldn't open the resume");
  return data.signedUrl;
}

// ── Contact links ──
export const telLink = (p?: string | null) => (p ? `tel:${p.replace(/[^\d+]/g, "")}` : "");
export const mailLink = (e?: string | null, subject?: string) => (e ? `mailto:${e}${subject ? `?subject=${encodeURIComponent(subject)}` : ""}` : "");
export function waLink(p?: string | null, text?: string) {
  if (!p) return "";
  let d = p.replace(/\D/g, "");
  if (d.length === 10) d = `91${d}`;           // Indian mobile without country code
  else if (d.length === 11 && d.startsWith("0")) d = `91${d.slice(1)}`;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
export const fmtSize = (n?: number | null) => (!n ? "" : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const inr = (n?: number | null) => (n == null ? "—" : `₹${Math.round(Number(n)).toLocaleString("en-IN")}`);
export const niceDate = (s?: string | null) => (s ? new Date(s.length <= 10 ? `${s}T00:00:00` : s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
export const niceDateTime = (s?: string | null) => (s ? new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

// ── CSV ──
export function applicantsCsv(list: Applicant[], jobTitle: string) {
  const qs: string[] = [];
  list.forEach((a) => (a.answers ?? []).forEach((x) => { if (!qs.includes(x.q)) qs.push(x.q); }));
  const head = ["Name", "Email", "Phone", "Location", "Current role", "Current company", "Experience (yrs)", "Current salary", "Expected salary",
    "Notice period", "Status", "Priority", "Rating", "Follow-up", "Follow-up note", "Interview", "Source", "Applied on", "LinkedIn", "Portfolio", "Cover note", ...qs];
  const cell = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = list.map((a) => [a.full_name, a.email, a.phone, a.location, a.current_title, a.current_company, a.experience_years, a.current_salary, a.expected_salary,
    a.notice_period, statusInfo(a.status).label, a.priority ? "Yes" : "", a.rating ?? "", a.follow_up_date ?? "", a.follow_up_note ?? "",
    a.interview_at ? niceDateTime(a.interview_at) : "", SOURCES.find((s) => s.value === a.source)?.label ?? a.source, niceDate(a.created_at),
    a.linkedin, a.portfolio, a.cover_note, ...qs.map((q) => (a.answers ?? []).find((x) => x.q === q)?.a ?? "")].map(cell).join(","));
  const blob = new Blob(["﻿" + [head.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = `Applicants-${jobTitle.replace(/[^A-Za-z0-9]+/g, "-").slice(0, 40)}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/** For posters: when the job has no apply link of its own but takes applications, show the form link */
export function withFormLink<T extends { apply_link?: string | null; public_token?: string | null; accept_applications?: boolean | null; status?: string | null }>(j: T): T {
  if (j.apply_link || !j.public_token || j.accept_applications === false || j.status !== "open") return j;
  return { ...j, apply_link: applyUrl(j.public_token).replace(/^https?:\/\//, "") };
}

// ── What the application form asks (per job) ─────────────────────────────────
export type FieldMode = "off" | "optional" | "required";
export type FieldKey = "phone" | "location" | "current_title" | "current_company" | "experience_years" | "notice_period"
  | "current_salary" | "expected_salary" | "linkedin" | "portfolio" | "cover_note" | "resume";

/** Name and email are always asked. These can be switched off, optional or required. */
export const FORM_FIELD_DEFS: { key: FieldKey; label: string; group: "Contact" | "Experience" | "Pay" | "Links & documents"; hint?: string; def: FieldMode }[] = [
  { key: "phone", label: "Phone number", group: "Contact", def: "required", hint: "Needed for calls and WhatsApp" },
  { key: "location", label: "Where they live", group: "Contact", def: "optional" },
  { key: "current_title", label: "Current / last job title", group: "Experience", def: "optional" },
  { key: "current_company", label: "Current / last company", group: "Experience", def: "optional" },
  { key: "experience_years", label: "Years of experience", group: "Experience", def: "optional" },
  { key: "notice_period", label: "Notice period", group: "Experience", def: "optional" },
  { key: "current_salary", label: "Current salary", group: "Pay", def: "optional" },
  { key: "expected_salary", label: "Expected salary", group: "Pay", def: "optional" },
  { key: "linkedin", label: "LinkedIn profile", group: "Links & documents", def: "optional" },
  { key: "portfolio", label: "Portfolio / website", group: "Links & documents", def: "optional" },
  { key: "cover_note", label: "Cover note (why they fit)", group: "Links & documents", def: "optional" },
  { key: "resume", label: "Resume upload", group: "Links & documents", def: "required", hint: "PDF, Word or photo, up to 5 MB" },
];

export type QuestionType = "text" | "paragraph" | "number" | "yes_no" | "choice";
export interface FormQuestion { id: string; label: string; type: QuestionType; required: boolean; options?: string[] }
export const QUESTION_TYPES: { value: QuestionType; label: string; hint: string }[] = [
  { value: "text", label: "Short answer", hint: "One line" },
  { value: "paragraph", label: "Long answer", hint: "A few sentences" },
  { value: "number", label: "Number", hint: "e.g. typing speed" },
  { value: "yes_no", label: "Yes / No", hint: "Two buttons" },
  { value: "choice", label: "Pick one", hint: "Your own options" },
];
export const MAX_QUESTIONS = 20;
export const newQuestion = (): FormQuestion => ({ id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, label: "", type: "text", required: false, options: [] });

/** The job's form setup with defaults filled in */
export function formConfig(j: { form_fields?: Record<string, string> | null; resume_required?: boolean | null }): Record<FieldKey, FieldMode> {
  const out = {} as Record<FieldKey, FieldMode>;
  FORM_FIELD_DEFS.forEach((d) => {
    const v = (j.form_fields ?? {})[d.key];
    out[d.key] = v === "off" || v === "optional" || v === "required" ? v
      : d.key === "resume" && j.resume_required === false ? "optional" : d.def;
  });
  return out;
}
/** Questions that are complete enough to show (label set; "pick one" has 2+ options) */
export const usableQuestions = (qs?: FormQuestion[] | null) =>
  (qs ?? []).filter((q) => q.label.trim() && (q.type !== "choice" || (q.options ?? []).filter((o) => o.trim()).length >= 2));

export type Answer = { id: string; q: string; type: string; a: string };