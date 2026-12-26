// 📁 invoicenov2/src/lib/jobPoster.ts
// HR job openings → printable notice / poster / social post, with the company header.
// The SAME file is used by the mobile app (mateng-expo/src/lib/jobPoster.ts) so both look identical.
// Pure TypeScript — no React, no Supabase.

export type EmploymentType = "Full-time" | "Part-time" | "Contract" | "Internship" | "Temporary" | "Freelance";
export type WorkMode = "On-site" | "Remote" | "Hybrid";
export type SalaryPeriod = "month" | "year" | "day" | "hour";
export type JobStatus = "draft" | "open" | "closed";
export type PosterTemplate = "notice" | "bold" | "modern" | "minimal";

export const EMPLOYMENT_TYPES: EmploymentType[] = ["Full-time", "Part-time", "Contract", "Internship", "Temporary", "Freelance"];
export const WORK_MODES: WorkMode[] = ["On-site", "Remote", "Hybrid"];
export const SALARY_PERIODS: { value: SalaryPeriod; label: string }[] = [
  { value: "month", label: "per month" }, { value: "year", label: "per year" }, { value: "day", label: "per day" }, { value: "hour", label: "per hour" },
];
export const JOB_STATUSES: { value: JobStatus; label: string }[] = [
  { value: "open", label: "Open" }, { value: "draft", label: "Draft" }, { value: "closed", label: "Closed" },
];

export const POSTER_TEMPLATES: { value: PosterTemplate; label: string; hint: string; width: number; height: number }[] = [
  { value: "notice", label: "Formal notice", hint: "A4 letterhead notice with all details — for notice boards & email", width: 794, height: 1123 },
  { value: "bold", label: "Hiring poster", hint: "A4 dark poster with big “We're hiring”", width: 794, height: 1123 },
  { value: "modern", label: "Social post", hint: "1080 × 1080 square for WhatsApp, Instagram, LinkedIn", width: 1080, height: 1080 },
  { value: "minimal", label: "Minimal poster", hint: "A4 clean, light poster", width: 794, height: 1123 },
];

export const POSTER_ACCENTS = ["#173B2E", "#1D4ED8", "#7C3AED", "#B91C1C", "#0F766E", "#C2410C", "#111827"];
const GOLD = "#F2C14E";

export interface JobPost {
  id?: string;
  owner_id?: string;
  created_by?: string | null;
  ref_no?: string | null;
  title: string;
  department?: string | null;
  employment_type?: EmploymentType | string | null;
  work_mode?: WorkMode | string | null;
  location?: string | null;
  openings?: number | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_period?: SalaryPeriod | string | null;
  show_salary?: boolean | null;
  experience?: string | null;
  qualification?: string | null;
  description?: string | null;
  responsibilities?: string | null;
  requirements?: string | null;
  benefits?: string | null;
  skills?: string | null;
  how_to_apply?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  apply_link?: string | null;
  last_date?: string | null;
  status?: JobStatus | string | null;
  template?: PosterTemplate | string | null;
  accent?: string | null;
  /** Application form (see hr_applicants.sql) */
  public_token?: string | null;
  accept_applications?: boolean | null;
  resume_required?: boolean | null;
  /** Shown on the public job board and the company's careers page */
  list_publicly?: boolean | null;
  /** What the form asks: { phone: "required", linkedin: "off", … } and custom questions */
  form_fields?: Record<string, string> | null;
  form_questions?: { id: string; label: string; type: string; required: boolean; options?: string[] }[] | null;
  /** Which of the company's locations (Business settings → Stock locations) this job is for; empty = company-wide.
   *  Team members limited to some locations only work with jobs there (see hr_locations.sql). */
  store_location?: string | null;
  created_at?: string;
  updated_at?: string;
}

export const emptyJob = (): JobPost => ({
  title: "", department: "", employment_type: "Full-time", work_mode: "On-site", location: "", openings: 1,
  salary_min: null, salary_max: null, salary_period: "month", show_salary: true,
  experience: "", qualification: "", description: "", responsibilities: "", requirements: "", benefits: "", skills: "",
  how_to_apply: "", contact_name: "", contact_email: "", contact_phone: "", apply_link: "",
  last_date: null, status: "open", template: "notice", accent: POSTER_ACCENTS[0], ref_no: "",
  accept_applications: true, resume_required: true, form_fields: {}, form_questions: [], store_location: null,
});

/** Columns saved to public.hr_jobs */
export const JOB_FIELDS = [
  "ref_no", "title", "department", "employment_type", "work_mode", "location", "openings", "salary_min", "salary_max", "salary_period",
  "show_salary", "experience", "qualification", "description", "responsibilities", "requirements", "benefits", "skills", "how_to_apply",
  "contact_name", "contact_email", "contact_phone", "apply_link", "last_date", "status", "template", "accent",
  "accept_applications", "resume_required", "form_fields", "form_questions", "list_publicly", "store_location",
] as const;

/**
 * Can someone limited to `allowed` locations (null = every location) see or change a job at `storeLocation`?
 * Company-wide jobs (no location) are view-only for limited people. Same rule as public.hr_loc_ok() in the database.
 */
export const hrLocationOk = (storeLocation: string | null | undefined, allowed: string[] | null | undefined, write: boolean) =>
  !allowed || allowed.length === 0 || (storeLocation ? allowed.includes(storeLocation) : !write);

export function jobRow(j: JobPost) {
  const out: Record<string, unknown> = {};
  JOB_FIELDS.forEach((k) => {
    const v = (j as any)[k];
    out[k] = typeof v === "string" ? (v.trim() || null) : v ?? null;
  });
  out.title = (j.title ?? "").trim();
  out.openings = Math.max(1, Math.floor(Number(j.openings) || 1));
  ["salary_min", "salary_max"].forEach((k) => { const n = Number(out[k]); out[k] = out[k] == null || out[k] === "" || !isFinite(n) || n <= 0 ? null : n; });
  out.show_salary = j.show_salary !== false;
  out.accept_applications = j.accept_applications !== false;
  out.list_publicly = j.list_publicly === true;
  out.form_fields = j.form_fields && typeof j.form_fields === "object" ? j.form_fields : {};
  // Only complete questions are kept (a label; "pick one" needs 2+ options)
  out.form_questions = (j.form_questions ?? [])
    .map((q) => ({ ...q, label: q.label.trim(), options: (q.options ?? []).map((o) => o.trim()).filter(Boolean) }))
    .filter((q) => q.label && (q.type !== "choice" || q.options.length >= 2))
    .slice(0, 20);
  const rm = (out.form_fields as Record<string, string>).resume;
  out.resume_required = rm ? rm === "required" : j.resume_required !== false;
  out.status = j.status || "open";
  out.template = j.template || "notice";
  return out;
}

/** "HR/2026/007" — n = jobs already created this year */
export const nextRefNo = (n: number, year = new Date().getFullYear()) => `HR/${year}/${String(n + 1).padStart(3, "0")}`;

/** Problems that stop saving (empty = fine) */
export function jobErrors(j: JobPost): string[] {
  const e: string[] = [];
  if (!j.title?.trim()) e.push("Job title is required");
  if (j.salary_min && j.salary_max && Number(j.salary_max) < Number(j.salary_min)) e.push("Maximum salary is lower than the minimum");
  if (j.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(j.contact_email.trim())) e.push("Contact email looks wrong");
  if (j.apply_link && !/^(https?:\/\/)?[^\s.]+\.[^\s]+$/i.test(j.apply_link.trim())) e.push("Apply link looks wrong");
  return e;
}

// ── Company header ───────────────────────────────────────────────────────────
export interface CompanyHeader { name: string; address?: string; phone?: string; email?: string; logo?: string; seal?: string; signature?: string }
export const companyHeader = (b: any): CompanyHeader => ({
  name: b?.business_name || "Your Company",
  address: b?.business_address || undefined,
  phone: b?.business_phone || undefined,
  email: b?.business_email || undefined,
  logo: b?.logo_url || undefined,
  seal: b?.seal_url || undefined,
  signature: b?.signature_url || undefined,
});

// ── Text helpers ─────────────────────────────────────────────────────────────
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
/** One item per line ("- ", "• ", "1. " removed) */
export const lines = (s?: string | null) => String(s ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-•*▪●]|\d+[.)])\s*/, "").trim()).filter(Boolean);
const skillsOf = (s?: string | null) => String(s ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const niceDate = (d?: string | null) => {
  if (!d) return "";
  const x = new Date(`${d.slice(0, 10)}T00:00:00`);
  return isNaN(+x) ? d : x.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};
const today = () => new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function salaryText(j: JobPost): string | null {
  if (j.show_salary === false) return null;
  const a = Number(j.salary_min) || 0, b = Number(j.salary_max) || 0;
  if (!a && !b) return null;
  const per = SALARY_PERIODS.find((p) => p.value === j.salary_period)?.label.replace("per ", "/ ") ?? "/ month";
  if (a && b && a !== b) return `${inr(a)} – ${inr(b)} ${per}`;
  if (a && !b) return `From ${inr(a)} ${per}`;
  if (!a && b) return `Up to ${inr(b)} ${per}`;
  return `${inr(a || b)} ${per}`;
}
const where = (j: JobPost) => [j.location, j.work_mode && j.work_mode !== "On-site" ? j.work_mode : null].filter(Boolean).join(" · ");
const contactBits = (j: JobPost, co: CompanyHeader) => {
  const email = j.contact_email || co.email, phone = j.contact_phone || co.phone;
  return { email, phone, link: j.apply_link || undefined, name: j.contact_name || undefined };
};
const clip = <T,>(a: T[], n: number) => a.slice(0, n);
const shorten = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** Light / dark text for a background colour */
function readableOn(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.6 ? "#111827" : "#FFFFFF";
}

// ── Pieces ───────────────────────────────────────────────────────────────────
const logoBox = (co: CompanyHeader, size: number, bg: string, fg: string) =>
  co.logo
    ? `<img src="${esc(co.logo)}" crossorigin="anonymous" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:${size / 6}px;background:#fff" />`
    : `<div style="width:${size}px;height:${size}px;border-radius:${size / 6}px;background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${size * 0.45}px">${esc(co.name.trim().charAt(0).toUpperCase())}</div>`;

const bullets = (items: string[], cls = "") => (items.length ? `<ul class="${cls}">${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "");

function doc(css: string, body: string, w: number, h: number, autoHeight = false) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=${w}">
<style>
@page { size: ${w}px ${h}px; margin: ${autoHeight ? "40px 0" : "0"}; }
${autoHeight ? `@media print { #poster { min-height: 0 !important; } #poster .n-wrap { padding-top: 6px !important; padding-bottom: 0 !important; } }` : ""}
html, body { margin: 0; padding: 0; background: #fff; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
#poster { width: ${w}px; ${autoHeight ? `min-height: ${h}px;` : `height: ${h}px; overflow: hidden;`} position: relative; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #111827; }
#poster ul { margin: 0; padding-left: 0; list-style: none; }
#poster li { position: relative; padding-left: 18px; margin: 0 0 6px; line-height: 1.45; }
#poster li::before { content: ""; position: absolute; left: 2px; top: 0.6em; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
${css}
</style></head><body><div id="poster">${body}</div></body></html>`;
}

// ── 1. Formal notice (A4, letterhead, grows to more pages if needed) ─────────
function noticeTpl(j: JobPost, co: CompanyHeader, accent: string) {
  const sal = salaryText(j);
  const c = contactBits(j, co);
  const rows: [string, string | null | undefined][] = [
    ["Position", j.title], ["Department", j.department], ["Employment type", j.employment_type],
    ["Work mode", j.work_mode], ["Location", j.location], ["No. of vacancies", j.openings ? String(j.openings) : null],
    ["Salary", sal], ["Experience", j.experience], ["Qualification", j.qualification],
    ["Last date to apply", j.last_date ? niceDate(j.last_date) : null],
  ];
  const section = (title: string, html: string) => (html ? `<div class="sec"><h3>${title}</h3>${html}</div>` : "");
  const skills = skillsOf(j.skills);
  const css = `
  :root { --accent: ${accent}; }
  .n-wrap { padding: 46px 56px 40px; }
  .n-head { display: flex; align-items: center; gap: 18px; padding-bottom: 16px; border-bottom: 3px solid var(--accent); }
  .n-co { flex: 1; }
  .n-co h1 { margin: 0; font-size: 26px; letter-spacing: .3px; color: var(--accent); font-family: Georgia, "Times New Roman", serif; }
  .n-co p { margin: 3px 0 0; font-size: 12px; color: #4B5563; }
  .n-thin { height: 1px; background: var(--accent); opacity: .35; margin-top: 3px; }
  .n-meta { display: flex; justify-content: space-between; font-size: 12.5px; color: #374151; margin: 18px 0 8px; }
  .n-title { text-align: center; margin: 14px 0 6px; font-family: Georgia, serif; font-size: 24px; letter-spacing: 4px; font-weight: 700; text-decoration: underline; text-underline-offset: 6px; }
  .n-sub { text-align: center; font-size: 15px; color: #374151; margin-bottom: 18px; }
  .n-intro { font-size: 13.5px; line-height: 1.6; color: #1F2937; margin: 0 0 16px; text-align: justify; }
  table.n-t { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 16px; }
  .n-t td { border: 1px solid #D1D5DB; padding: 8px 12px; vertical-align: top; }
  .n-t td.k { width: 34%; background: #F9FAFB; font-weight: 700; color: #374151; }
  .sec { margin: 0 0 14px; font-size: 13px; break-inside: avoid; page-break-inside: avoid; }
  .sec h3 { margin: 0 0 7px; font-size: 13.5px; text-transform: uppercase; letter-spacing: 1px; color: var(--accent); }
  .sec p { margin: 0; line-height: 1.6; white-space: pre-line; }
  .chips span { display: inline-block; border: 1px solid #D1D5DB; border-radius: 99px; padding: 3px 10px; margin: 0 6px 6px 0; font-size: 12px; }
  .n-apply { border: 1.5px dashed var(--accent); border-radius: 10px; padding: 12px 14px; font-size: 13px; line-height: 1.6; break-inside: avoid; }
  .n-apply b { color: var(--accent); }
  .n-sign { display: flex; justify-content: flex-end; margin-top: 34px; break-inside: avoid; }
  .n-sign div { text-align: center; font-size: 13px; min-width: 200px; }
  .n-sign img { max-height: 60px; max-width: 160px; object-fit: contain; display: block; margin: 0 auto 4px; }
  .n-sign .line { border-top: 1px solid #111827; padding-top: 6px; font-weight: 700; }
  .n-foot { margin-top: 26px; padding-top: 10px; border-top: 1px solid #E5E7EB; font-size: 11px; color: #6B7280; text-align: center; }`;
  const intro = j.description?.trim()
    ? `<p class="n-intro">${esc(j.description)}</p>`
    : `<p class="n-intro">Applications are invited from eligible candidates for the post of <b>${esc(j.title)}</b>${j.department ? ` in the ${esc(j.department)} department` : ""} at ${esc(co.name)}${j.location ? `, ${esc(j.location)}` : ""}. Details of the position are given below.</p>`;
  const body = `<div class="n-wrap">
    <div class="n-head">${logoBox(co, 64, accent, readableOn(accent))}
      <div class="n-co"><h1>${esc(co.name)}</h1>
        ${co.address ? `<p>${esc(co.address)}</p>` : ""}
        <p>${[co.phone && `Phone: ${esc(co.phone)}`, co.email && `Email: ${esc(co.email)}`].filter(Boolean).join(" &nbsp;|&nbsp; ")}</p>
      </div></div>
    <div class="n-thin"></div>
    <div class="n-meta"><span>${j.ref_no ? `Ref. No.: <b>${esc(j.ref_no)}</b>` : ""}</span><span>Date: <b>${today()}</b></span></div>
    <div class="n-title">RECRUITMENT NOTICE</div>
    <div class="n-sub">${esc(j.title)}${j.openings && j.openings > 1 ? ` — ${j.openings} vacancies` : ""}</div>
    ${intro}
    <table class="n-t">${rows.filter(([, v]) => v).map(([k, v]) => `<tr><td class="k">${k}</td><td>${esc(v)}</td></tr>`).join("")}</table>
    ${section("Key responsibilities", bullets(lines(j.responsibilities)))}
    ${section("Requirements", bullets(lines(j.requirements)))}
    ${skills.length ? section("Skills", `<div class="chips">${skills.map((s) => `<span>${esc(s)}</span>`).join("")}</div>`) : ""}
    ${section("What we offer", bullets(lines(j.benefits)))}
    <div class="n-apply"><b>How to apply:</b> ${esc(j.how_to_apply || `Interested candidates may send their resume${c.email ? ` to ${c.email}` : ""}${j.last_date ? ` on or before ${niceDate(j.last_date)}` : ""}.`)}
      ${[c.name && `<br/>Contact: ${esc(c.name)}`, c.phone && `<br/>Phone: ${esc(c.phone)}`, c.email && `<br/>Email: ${esc(c.email)}`, c.link && `<br/>Apply online: ${esc(c.link)}`].filter(Boolean).join("")}
    </div>
    <div class="n-sign"><div>${co.signature ? `<img src="${esc(co.signature)}" crossorigin="anonymous"/>` : `<div style="height:48px"></div>`}<div class="line">Authorised Signatory</div><div>HR Department, ${esc(co.name)}</div></div></div>
    <div class="n-foot">${esc(co.name)} is an equal opportunity employer. This notice was issued on ${today()}.</div>
  </div>`;
  return doc(css, body, 794, 1123, true);
}

// ── 2. Bold hiring poster (A4, dark) ─────────────────────────────────────────
function boldTpl(j: JobPost, co: CompanyHeader, accent: string) {
  const sal = salaryText(j);
  const c = contactBits(j, co);
  const req = clip(lines(j.requirements).length ? lines(j.requirements) : lines(j.responsibilities), 5);
  const perks = clip(lines(j.benefits), 4);
  const chips = [j.employment_type, j.work_mode, j.location, j.experience && `Exp: ${j.experience}`].filter(Boolean) as string[];
  const css = `
  :root { --accent: ${GOLD}; }
  #poster { background: ${accent}; color: #fff; }
  .b-bg1 { position: absolute; width: 520px; height: 520px; border-radius: 50%; background: rgba(255,255,255,.06); right: -170px; top: -150px; }
  .b-bg2 { position: absolute; width: 360px; height: 360px; border-radius: 50%; background: rgba(242,193,78,.12); left: -140px; bottom: -120px; }
  .b-in { position: relative; padding: 54px 60px; height: 100%; display: flex; flex-direction: column; }
  .b-head { display: flex; align-items: center; gap: 14px; }
  .b-head .nm { font-size: 22px; font-weight: 800; }
  .b-head .ad { font-size: 12.5px; opacity: .75; margin-top: 2px; }
  .b-hire { margin-top: 60px; font-size: 92px; line-height: .92; font-weight: 900; letter-spacing: -2px; color: ${GOLD}; text-transform: uppercase; }
  .b-hire span { display: block; color: #fff; font-size: 40px; letter-spacing: 6px; font-weight: 700; margin-bottom: 8px; }
  .b-role { margin-top: 26px; font-size: 40px; font-weight: 800; line-height: 1.1; }
  .b-dept { font-size: 17px; opacity: .8; margin-top: 6px; }
  .b-chips { margin-top: 20px; }
  .b-chips span { display: inline-block; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.25); border-radius: 99px; padding: 7px 16px; margin: 0 8px 8px 0; font-size: 15px; font-weight: 600; }
  .b-cols { display: flex; gap: 28px; margin-top: 22px; font-size: 16px; }
  .b-cols > div { flex: 1; }
  .b-cols h4 { margin: 0 0 10px; color: ${GOLD}; text-transform: uppercase; letter-spacing: 2px; font-size: 14px; }
  .b-sal { margin-top: 22px; display: inline-block; background: ${GOLD}; color: #132A20; font-weight: 900; font-size: 24px; padding: 10px 22px; border-radius: 12px; }
  .b-open { margin-top: 10px; font-size: 15px; opacity: .85; }
  .b-foot { margin-top: auto; background: #fff; color: #111827; border-radius: 18px; padding: 18px 22px; display: flex; gap: 18px; align-items: center; }
  .b-foot .t { font-size: 13px; text-transform: uppercase; letter-spacing: 2px; color: ${accent}; font-weight: 800; }
  .b-foot .v { font-size: 17px; font-weight: 700; margin-top: 3px; word-break: break-all; }
  .b-foot .ld { text-align: right; min-width: 150px; }`;
  const body = `<div class="b-bg1"></div><div class="b-bg2"></div><div class="b-in">
    <div class="b-head">${logoBox(co, 56, GOLD, "#132A20")}<div><div class="nm">${esc(co.name)}</div>${co.address ? `<div class="ad">${esc(shorten(co.address, 80))}</div>` : ""}</div></div>
    <div class="b-hire"><span>We're</span>Hiring!</div>
    <div class="b-role">${esc(shorten(j.title, 60))}</div>
    ${j.department || (j.openings ?? 1) > 1 ? `<div class="b-dept">${[j.department, (j.openings ?? 1) > 1 ? `${j.openings} openings` : null].filter(Boolean).map(esc).join(" · ")}</div>` : ""}
    ${chips.length ? `<div class="b-chips">${chips.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""}
    ${req.length || perks.length ? `<div class="b-cols">${req.length ? `<div><h4>You have</h4>${bullets(req.map((r) => shorten(r, 70)))}</div>` : ""}${perks.length ? `<div><h4>You get</h4>${bullets(perks.map((r) => shorten(r, 60)))}</div>` : ""}</div>` : ""}
    ${sal ? `<div><div class="b-sal">${esc(sal)}</div></div>` : ""}
    <div class="b-foot"><div style="flex:1">
      <div class="t">Apply now</div>
      <div class="v">${esc([c.email, c.phone].filter(Boolean).join("  ·  ") || c.link || "Contact us")}</div>
      ${c.link && (c.email || c.phone) ? `<div style="font-size:14px;margin-top:3px;color:#374151;word-break:break-all">${esc(c.link)}</div>` : ""}
    </div>${j.last_date ? `<div class="ld"><div class="t">Last date</div><div class="v">${niceDate(j.last_date)}</div></div>` : ""}</div>
  </div>`;
  return doc(css, body, 794, 1123);
}

// ── 3. Social post (1080 × 1080) ─────────────────────────────────────────────
function modernTpl(j: JobPost, co: CompanyHeader, accent: string) {
  const sal = salaryText(j);
  const c = contactBits(j, co);
  const fg = readableOn(accent);
  const highlights = clip([...lines(j.requirements), ...lines(j.responsibilities)], 4);
  const facts = [["Type", j.employment_type], ["Location", where(j) || j.work_mode], ["Experience", j.experience], ["Salary", sal]].filter(([, v]) => v) as [string, string][];
  const css = `
  :root { --accent: ${accent}; }
  #poster { background: #F7F5EF; }
  .m-side { position: absolute; left: 0; top: 0; bottom: 0; width: 330px; background: ${accent}; color: ${fg}; padding: 64px 44px; display: flex; flex-direction: column; }
  .m-side .co { margin-top: 18px; font-size: 26px; font-weight: 800; line-height: 1.15; }
  .m-side .join { margin-top: auto; font-size: 64px; font-weight: 900; line-height: .95; letter-spacing: -1px; }
  .m-side .join span { color: ${GOLD}; }
  .m-side .ld { margin-top: 28px; font-size: 20px; opacity: .9; }
  .m-main { position: absolute; left: 330px; right: 0; top: 0; bottom: 0; padding: 70px 64px 60px; display: flex; flex-direction: column; }
  .m-tag { display: inline-block; align-self: flex-start; background: ${GOLD}; color: #132A20; font-weight: 800; font-size: 20px; letter-spacing: 3px; padding: 8px 18px; border-radius: 99px; text-transform: uppercase; }
  .m-role { margin-top: 26px; font-size: 64px; font-weight: 900; line-height: 1.02; color: #132A20; letter-spacing: -1px; }
  .m-dept { margin-top: 10px; font-size: 24px; color: #4B5563; }
  .m-facts { margin-top: 32px; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .m-facts div { background: #fff; border-radius: 16px; padding: 14px 20px; border: 1px solid #E5E7EB; }
  .m-facts b { display: block; font-size: 15px; color: #6B7280; text-transform: uppercase; letter-spacing: 1.5px; }
  .m-facts span { font-size: 23px; font-weight: 800; color: #111827; }
  #poster .m-list { margin-top: 30px; font-size: 23px; color: #1F2937; }
  #poster .m-list li { margin-bottom: 10px; padding-left: 26px; }
  #poster .m-list li::before { width: 10px; height: 10px; top: .5em; }
  .m-apply { margin-top: auto; border-top: 3px solid ${accent}; padding-top: 22px; font-size: 22px; color: #111827; }
  .m-apply b { color: ${accent}; text-transform: uppercase; letter-spacing: 2px; font-size: 18px; display: block; margin-bottom: 4px; }`;
  const body = `<div class="m-side">${logoBox(co, 92, GOLD, "#132A20")}<div class="co">${esc(co.name)}</div>
      <div class="join">Join<br/>our<br/><span>team</span></div>
      ${j.last_date ? `<div class="ld">Apply by <b>${niceDate(j.last_date)}</b></div>` : ""}</div>
    <div class="m-main">
      <div class="m-tag">Now hiring${(j.openings ?? 1) > 1 ? ` · ${j.openings}` : ""}</div>
      <div class="m-role">${esc(shorten(j.title, 48))}</div>
      ${j.department ? `<div class="m-dept">${esc(j.department)}</div>` : ""}
      ${facts.length ? `<div class="m-facts">${facts.map(([k, v]) => `<div><b>${k}</b><span>${esc(shorten(v, 34))}</span></div>`).join("")}</div>` : ""}
      ${highlights.length ? bullets(highlights.map((h) => shorten(h, 60)), "m-list") : ""}
      <div class="m-apply"><b>Apply</b>${esc([c.email, c.phone].filter(Boolean).join("  ·  ") || c.link || co.name)}${c.link && (c.email || c.phone) ? `<div style="font-size:18px;color:#4B5563;margin-top:4px;word-break:break-all">${esc(c.link)}</div>` : ""}</div>
    </div>`;
  return doc(css, body, 1080, 1080);
}

// ── 4. Minimal poster (A4, light) ────────────────────────────────────────────
function minimalTpl(j: JobPost, co: CompanyHeader, accent: string) {
  const sal = salaryText(j);
  const c = contactBits(j, co);
  const req = clip(lines(j.requirements), 6);
  const resp = clip(lines(j.responsibilities), 6);
  const facts = [["Role type", j.employment_type], ["Work", j.work_mode], ["Location", j.location], ["Openings", j.openings ? String(j.openings) : null],
    ["Experience", j.experience], ["Qualification", j.qualification], ["Salary", sal], ["Apply by", j.last_date ? niceDate(j.last_date) : null]].filter(([, v]) => v) as [string, string][];
  const css = `
  :root { --accent: ${accent}; }
  .x-in { padding: 64px 70px; height: 100%; display: flex; flex-direction: column; }
  .x-head { display: flex; align-items: center; gap: 14px; }
  .x-head .nm { font-size: 18px; font-weight: 800; letter-spacing: .5px; }
  .x-head .ad { font-size: 12px; color: #6B7280; }
  .x-kicker { margin-top: 70px; font-size: 15px; letter-spacing: 6px; text-transform: uppercase; color: var(--accent); font-weight: 700; }
  .x-role { margin-top: 12px; font-size: 54px; line-height: 1.05; font-weight: 300; letter-spacing: -1px; }
  .x-rule { width: 80px; height: 4px; background: var(--accent); margin: 26px 0; }
  .x-desc { font-size: 15px; line-height: 1.65; color: #374151; max-height: 125px; overflow: hidden; }
  .x-facts { display: flex; flex-wrap: wrap; margin-top: 26px; border-top: 1px solid #E5E7EB; }
  .x-facts div { width: 50%; padding: 12px 0; border-bottom: 1px solid #E5E7EB; }
  .x-facts b { display: block; font-size: 11px; letter-spacing: 2px; text-transform: uppercase; color: #9CA3AF; font-weight: 700; }
  .x-facts span { font-size: 16px; font-weight: 600; }
  .x-cols { display: flex; gap: 36px; margin-top: 26px; font-size: 14px; color: #1F2937; }
  .x-cols > div { flex: 1; }
  .x-cols h4 { margin: 0 0 10px; font-size: 12px; letter-spacing: 2px; text-transform: uppercase; color: var(--accent); }
  .x-foot { margin-top: auto; display: flex; justify-content: space-between; align-items: flex-end; gap: 20px; font-size: 14px; }
  .x-foot .ap { font-size: 12px; letter-spacing: 3px; text-transform: uppercase; color: var(--accent); font-weight: 800; }
  .x-foot .v { font-size: 17px; font-weight: 700; margin-top: 4px; word-break: break-all; }`;
  const body = `<div class="x-in">
    <div class="x-head">${logoBox(co, 46, accent, readableOn(accent))}<div><div class="nm">${esc(co.name)}</div>${co.address ? `<div class="ad">${esc(shorten(co.address, 90))}</div>` : ""}</div></div>
    <div class="x-kicker">Career opportunity${j.department ? ` · ${esc(j.department)}` : ""}</div>
    <div class="x-role">${esc(shorten(j.title, 70))}</div>
    <div class="x-rule"></div>
    ${j.description ? `<div class="x-desc">${esc(shorten(j.description, 420))}</div>` : ""}
    ${facts.length ? `<div class="x-facts">${facts.map(([k, v]) => `<div><b>${k}</b><span>${esc(shorten(v, 40))}</span></div>`).join("")}</div>` : ""}
    ${req.length || resp.length ? `<div class="x-cols">${resp.length ? `<div><h4>What you'll do</h4>${bullets(resp.map((r) => shorten(r, 80)))}</div>` : ""}${req.length ? `<div><h4>What you need</h4>${bullets(req.map((r) => shorten(r, 80)))}</div>` : ""}</div>` : ""}
    <div class="x-foot"><div><div class="ap">How to apply</div><div class="v">${esc([c.email, c.phone].filter(Boolean).join("  ·  ") || c.link || co.name)}</div>${c.link && (c.email || c.phone) ? `<div style="color:#4B5563;margin-top:2px;word-break:break-all">${esc(c.link)}</div>` : ""}</div>
      ${j.ref_no ? `<div style="color:#9CA3AF;font-size:12px;white-space:nowrap">Ref. ${esc(j.ref_no)}</div>` : ""}</div>
  </div>`;
  return doc(css, body, 794, 1123);
}

/** Full HTML document for a job in a template. `width`/`height` in CSS px; `pages` = can grow past one page */
export function posterHtml(job: JobPost, company: CompanyHeader, template?: PosterTemplate | string | null, accent?: string | null) {
  const t = (POSTER_TEMPLATES.find((x) => x.value === template) ?? POSTER_TEMPLATES[0]);
  const a = /^#[0-9a-f]{6}$/i.test(accent ?? "") ? accent! : POSTER_ACCENTS[0];
  const j = { ...job, title: job.title?.trim() || "Job title" };
  const html = t.value === "bold" ? boldTpl(j, company, a) : t.value === "modern" ? modernTpl(j, company, a) : t.value === "minimal" ? minimalTpl(j, company, a) : noticeTpl(j, company, a);
  return { html, width: t.width, height: t.height, pages: t.value === "notice", template: t.value };
}

/** File name like "Hiring-Sales-Executive-notice" */
export const posterFileName = (job: JobPost, template?: string | null) =>
  `Hiring-${(job.title || "job").trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "job"}-${template || "notice"}`;