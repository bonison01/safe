// 📁 invoicenov2/src/lib/letterhead.ts
// Company letterhead → printable A4 notices, letters, certificates and more.
// The look follows the job poster's "Formal notice": Georgia company name in the accent colour,
// a thick + thin rule under the header, Ref. No. and Date on one line, a spaced, underlined title,
// and the signature block. Six letterhead designs, eight colours, ten ready-to-edit documents.
// Any design can also take the company's own header lines, hide the standard ones, and use other fonts (HeaderStyle).
// The HTML is self-contained, so it previews in an iframe, prints, and turns into a PDF (letterExport.ts).
import type { CompanyHeader } from "@/lib/jobPoster";

// ── Types ────────────────────────────────────────────────────────────────────
export type LetterheadTemplate = "classic" | "centered" | "band" | "sidebar" | "minimal" | "registered";
export type LetterKind = "notice" | "letter" | "circular" | "office_order" | "certificate" | "offer_letter" | "other";

export interface Letterhead {
  template: LetterheadTemplate | string;
  accent: string;
  tagline?: string | null;
  gstin?: string | null;
  website?: string | null;
  extra_line?: string | null;
  footer_note?: string | null;
  signatory_name?: string | null;
  signatory_title?: string | null;
  ref_prefix?: string | null;
  /** Signature for letters (else the Business settings signature) */
  signature_url?: string | null;
  /** Own header lines, hidden standard lines and fonts — all optional */
  header_style?: HeaderStyle | null;
}

// ── Header extras: own lines, hidden lines, fonts ────────────────────────────
export type HeaderPart = "logo" | "tagline" | "address" | "phone" | "email" | "website" | "gstin" | "extra_line";
export const HEADER_PARTS: { value: HeaderPart; label: string }[] = [
  { value: "logo", label: "Logo" }, { value: "tagline", label: "Tagline" }, { value: "address", label: "Address" },
  { value: "phone", label: "Phone" }, { value: "email", label: "Email" }, { value: "website", label: "Website" },
  { value: "gstin", label: "GSTIN" }, { value: "extra_line", label: "Other line (CIN)" },
];

export interface HeaderLine {
  id: string;
  text: string;
  size?: "sm" | "md" | "lg" | "xl" | null;
  bold?: boolean | null;
  italic?: boolean | null;
  underline?: boolean | null;
  color?: "text" | "accent" | "muted" | null;
  /** A font from LETTER_FONTS; empty = the header text font */
  font?: string | null;
}

export interface HeaderStyle {
  /** Your own lines, printed under the standard ones in the header */
  lines?: HeaderLine[] | null;
  /** Standard lines to leave out of the letterhead */
  hide?: HeaderPart[] | null;
  /** Fonts (values from LETTER_FONTS); empty = the design's own font */
  name_font?: string | null;
  text_font?: string | null;
  body_font?: string | null;
  /** Company name: size in px, weight/slant and capitals; empty = the design's own */
  name_size?: number | null;
  name_style?: "regular" | "bold" | "italic" | "bold_italic" | null;
  name_case?: "as_typed" | "upper" | null;
}

export const LETTER_FONTS: { value: string; label: string; css: string; google?: string }[] = [
  { value: "arial", label: "Arial", css: "Arial, Helvetica, sans-serif" },
  { value: "helvetica", label: "Helvetica", css: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  { value: "verdana", label: "Verdana", css: "Verdana, Geneva, sans-serif" },
  { value: "trebuchet", label: "Trebuchet", css: '"Trebuchet MS", Arial, sans-serif' },
  { value: "georgia", label: "Georgia", css: 'Georgia, "Times New Roman", serif' },
  { value: "times", label: "Times New Roman", css: '"Times New Roman", Times, serif' },
  { value: "roboto", label: "Roboto", css: "Roboto, Arial, sans-serif", google: "Roboto:ital,wght@0,400;0,700;0,900;1,400;1,700" },
  { value: "open-sans", label: "Open Sans", css: '"Open Sans", Arial, sans-serif', google: "Open+Sans:ital,wght@0,400;0,700;0,800;1,400;1,700" },
  { value: "poppins", label: "Poppins", css: "Poppins, Arial, sans-serif", google: "Poppins:ital,wght@0,400;0,600;0,800;1,400;1,700" },
  { value: "montserrat", label: "Montserrat", css: "Montserrat, Arial, sans-serif", google: "Montserrat:ital,wght@0,400;0,700;0,800;1,400;1,700" },
  { value: "oswald", label: "Oswald", css: "Oswald, Arial, sans-serif", google: "Oswald:wght@400;600;700" },
  { value: "merriweather", label: "Merriweather", css: "Merriweather, Georgia, serif", google: "Merriweather:ital,wght@0,400;0,700;0,900;1,400;1,700" },
  { value: "playfair", label: "Playfair Display", css: '"Playfair Display", Georgia, serif', google: "Playfair+Display:ital,wght@0,400;0,700;0,800;1,400;1,700" },
  { value: "lora", label: "Lora", css: "Lora, Georgia, serif", google: "Lora:ital,wght@0,400;0,700;1,400;1,700" },
  { value: "eb-garamond", label: "EB Garamond", css: '"EB Garamond", Garamond, serif', google: "EB+Garamond:ital,wght@0,400;0,700;0,800;1,400;1,700" },
  { value: "cinzel", label: "Cinzel", css: "Cinzel, Georgia, serif", google: "Cinzel:wght@400;700;900" },
  { value: "great-vibes", label: "Great Vibes (script)", css: '"Great Vibes", cursive', google: "Great+Vibes" },
  { value: "noto-bengali", label: "Noto Sans Bengali (বাংলা)", css: '"Noto Sans Bengali", Arial, sans-serif', google: "Noto+Sans+Bengali:wght@400;700" },
  { value: "meetei-mayek", label: "Noto Sans Meetei Mayek (ꯃꯩꯇꯩ ꯃꯌꯦꯛ)", css: '"Noto Sans Meetei Mayek", Arial, sans-serif', google: "Noto+Sans+Meetei+Mayek:wght@400;700" },
  { value: "devanagari", label: "Noto Sans Devanagari (हिन्दी)", css: '"Noto Sans Devanagari", Arial, sans-serif', google: "Noto+Sans+Devanagari:wght@400;700" },
];
export const fontCss = (v?: string | null) => LETTER_FONTS.find((f) => f.value === v)?.css;

/** One Google Fonts stylesheet for the given font values (only the ones that need downloading) */
export function googleFontsUrl(values: (string | null | undefined)[]) {
  const fams = [...new Set(values)].map((v) => LETTER_FONTS.find((f) => f.value === v)?.google).filter(Boolean);
  return fams.length ? `https://fonts.googleapis.com/css2?${fams.map((f) => `family=${f}`).join("&")}&display=swap` : "";
}
const fontLinks = (hs?: HeaderStyle | null) => {
  const url = googleFontsUrl([hs?.name_font, hs?.text_font, hs?.body_font, ...(hs?.lines ?? []).map((l) => l.font)]);
  return url ? `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${url}">` : "";
};

export const newHeaderLine = (text = ""): HeaderLine => ({
  id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
  text, size: "md", bold: false, italic: false, underline: false, color: "text", font: null,
});

export interface Letter {
  id?: string;
  owner_id?: string;
  created_by?: string | null;
  kind: LetterKind | string;
  ref_no?: string | null;
  letter_date: string;                 // yyyy-mm-dd
  title?: string | null;
  recipient?: string | null;
  subject?: string | null;
  salutation?: string | null;
  body: string;
  closing?: string | null;
  signatory_name?: string | null;
  signatory_title?: string | null;
  show_signature?: boolean | null;
  /** A different signature for this letter only (someone else signs it) */
  signature_url?: string | null;
  show_seal?: boolean | null;
  cc?: string | null;
  template: LetterheadTemplate | string;
  accent: string;
  status?: "draft" | "final" | string | null;
  created_at?: string;
  updated_at?: string;
}

export const LETTERHEAD_TEMPLATES: { value: LetterheadTemplate; label: string; hint: string }[] = [
  { value: "classic", label: "Classic", hint: "Logo on the left, name in your colour, double rule — like the job notice" },
  { value: "centered", label: "Centred", hint: "Logo and name in the middle, address in the footer" },
  { value: "band", label: "Colour band", hint: "A band of your colour across the top" },
  { value: "sidebar", label: "Side stripe", hint: "A stripe of your colour down the left edge" },
  { value: "minimal", label: "Minimal", hint: "Small, quiet header; details in the footer" },
  { value: "registered", label: "Registered company", hint: "Bold italic name in the centre, CIN, underlined address and contact, rule below" },
];
export const LETTER_ACCENTS = ["#173B2E", "#1D4ED8", "#7C3AED", "#B91C1C", "#0F766E", "#C2410C", "#111827", "#4A7A1F"];

export const LETTER_KINDS: { value: LetterKind; label: string }[] = [
  { value: "notice", label: "Notice" }, { value: "letter", label: "Letter" }, { value: "circular", label: "Circular" },
  { value: "office_order", label: "Office order" }, { value: "certificate", label: "Certificate" },
  { value: "offer_letter", label: "Offer letter" }, { value: "other", label: "Other" },
];
export const kindLabel = (k?: string | null) => LETTER_KINDS.find((x) => x.value === k)?.label ?? "Document";

export const defaultLetterhead = (): Letterhead => ({ template: "classic", accent: LETTER_ACCENTS[0] });

// ── Ready-made documents ─────────────────────────────────────────────────────
// Words in [square brackets] are blanks to fill in; the preview highlights them.
export interface Starter { id: string; label: string; hint: string; group: string; letter: Partial<Letter> }
export const STARTER_GROUPS = ["Notices", "Joining", "During employment", "Leaving", "Certificates & references", "General"];
const TWC = "TO WHOM IT MAY CONCERN";
export const STARTERS: Starter[] = [
  // Notices
  { id: "notice", group: "Notices", label: "General notice", hint: "For the notice board or staff group", letter: {
    kind: "notice", title: "NOTICE", subject: "[What the notice is about]",
    body: "This is to inform all staff that [details of the notice].\n\nAll concerned are requested to take note and act accordingly.",
  } },
  { id: "holiday", group: "Notices", label: "Holiday notice", hint: "Office closed on a day or dates", letter: {
    kind: "notice", title: "NOTICE", subject: "Holiday on account of [festival / occasion]",
    body: "This is to inform all staff that the office and all branches will remain closed on [date] on account of [festival / occasion].\n\nWork will resume as usual on [date]. Please plan any pending work and customer deliveries accordingly.\n\nWishing everyone a happy [festival].",
  } },
  { id: "circular", group: "Notices", label: "Circular to staff", hint: "New rules, timings or instructions", letter: {
    kind: "circular", title: "CIRCULAR", recipient: "All staff", subject: "[Subject of the circular]",
    body: "With effect from [date], the following will apply to all staff:\n\n- [First point]\n- [Second point]\n- [Third point]\n\nHeads of each branch are requested to make sure their teams follow these instructions.",
  } },
  { id: "office_order", group: "Notices", label: "Office order", hint: "Transfer, duty or responsibility", letter: {
    kind: "office_order", title: "OFFICE ORDER", subject: "[Transfer / Assignment of duty]",
    body: "[Employee name], [designation], is hereby [transferred to / assigned the duty of] [branch / responsibility] with effect from [date].\n\nThey will report to [manager name] and will continue to draw their present salary and allowances.\n\nThis order comes into force immediately.",
  } },
  { id: "show_cause", group: "Notices", label: "Show cause notice", hint: "Ask an employee to explain", letter: {
    kind: "notice", title: "SHOW CAUSE NOTICE", recipient: "[Employee name]\n[Designation], [Department]", subject: "Show cause notice for [reason]",
    body: "It has come to the notice of the management that on [date(s)] you [describe the incident or misconduct].\n\nThis is a violation of [company rule / your duties as [designation]].\n\nYou are hereby asked to explain in writing, within [3] days of receiving this notice, why disciplinary action should not be taken against you. If no reply is received in time, the management will decide the matter on the facts available.",
  } },
  // Joining
  { id: "offer", group: "Joining", label: "Offer letter", hint: "Job offer to a selected candidate", letter: {
    kind: "offer_letter", recipient: "[Candidate name]\n[Address]", subject: "Offer of employment — [Position]",
    salutation: "Dear [Candidate name],", closing: "Yours sincerely,",
    body: "We are pleased to offer you the position of [Position] at [Company], [location].\n\n- Date of joining: [date]\n- Monthly salary: ₹[amount]\n- Working hours: [10:00 am to 7:00 pm], [Monday to Saturday]\n- Probation: [3 months]\n\nPlease sign and return a copy of this letter by [date] to accept this offer.\n\nWe look forward to welcoming you to the team.",
  } },
  { id: "appointment", group: "Joining", label: "Appointment letter (LOA)", hint: "Letter of appointment with terms", letter: {
    kind: "letter", title: "LETTER OF APPOINTMENT", recipient: "[Employee name]\n[Address]", subject: "Appointment as [Designation]",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "With reference to your application and the interview held on [date], we are pleased to appoint you as **[Designation]** in the [Department] department at our [branch / location] on the following terms:\n\n1. Date of joining: [date].\n2. Salary: ₹[amount] per month (Rupees [amount in words] only), paid by the [7th] of every month.\n3. Probation: [6 months] from the date of joining. On satisfactory completion you will be confirmed in writing.\n4. Working hours: [10:00 am to 7:00 pm], [Monday to Saturday], with [Sunday] off.\n5. Leave: [12] days of paid leave in a year, as per company policy.\n6. Notice period: [30 days] from either side, or salary in place of notice.\n7. You will keep all company and customer information confidential, during and after your employment.\n\nPlease sign the copy of this letter as your acceptance and return it to us on or before [date].\n\nWe welcome you to [Company] and wish you a long and rewarding career with us.",
  } },
  { id: "confirmation", group: "Joining", label: "Confirmation letter", hint: "Probation completed", letter: {
    kind: "letter", recipient: "[Employee name]\n[Designation]", subject: "Confirmation of employment",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "We are pleased to inform you that you have successfully completed your probation period, and your employment as [Designation] is confirmed with effect from [date].\n\nAll other terms of your appointment letter remain the same.\n\nWe appreciate your work and look forward to your continued contribution.",
  } },
  // During employment
  { id: "promotion", group: "During employment", label: "Promotion letter", hint: "New role and salary", letter: {
    kind: "letter", recipient: "[Employee name]\n[Present designation]", subject: "Promotion to [New designation]",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "In recognition of your hard work and performance, we are pleased to promote you to the position of **[New designation]** with effect from [date].\n\nYour revised monthly salary will be ₹[amount]. You will report to [manager name] and your new responsibilities will include:\n\n- [Responsibility]\n- [Responsibility]\n\nCongratulations, and we wish you continued success.",
  } },
  { id: "increment", group: "During employment", label: "Salary increment letter", hint: "Revised salary", letter: {
    kind: "letter", recipient: "[Employee name]\n[Designation]", subject: "Revision of salary",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "We are happy to inform you that, based on your performance during [period], your monthly salary has been revised from ₹[old amount] to ₹[new amount] with effect from [date].\n\nWe thank you for your efforts and look forward to your continued good work.",
  } },
  { id: "warning", group: "During employment", label: "Warning letter", hint: "Formal warning for misconduct", letter: {
    kind: "letter", title: "WARNING LETTER", recipient: "[Employee name]\n[Designation], [Department]", subject: "Warning for [reason]",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "This letter is a formal warning regarding [describe the issue: late arrival / absence without leave / misconduct] on [date(s)].\n\n[You were spoken to about this earlier on [date].] This behaviour is against company rules and affects the work of the team.\n\nYou are expected to [what must change] with immediate effect. If this happens again, stricter disciplinary action may be taken, up to and including termination of your employment.\n\nA copy of this letter will be kept in your personal file.",
  } },
  { id: "authorization", group: "During employment", label: "Authorization letter", hint: "Let someone act for the company", letter: {
    kind: "letter", title: "LETTER OF AUTHORIZATION", recipient: TWC, subject: "Authorization for [purpose]",
    body: "We, [Company], hereby authorize **[Name]**, [designation], [ID proof: Aadhaar / Employee ID no. [number]], to [collect / submit / sign / represent us for] [purpose] on behalf of the company.\n\nThis authorization is valid [on [date] / from [date] to [date]].\n\nThe specimen signature of [Name] is given below for verification.\n\n\n\n______________________\n(Signature of [Name])",
  } },
  // Leaving
  { id: "termination", group: "Leaving", label: "Termination letter", hint: "End of employment", letter: {
    kind: "letter", title: "TERMINATION LETTER", recipient: "[Employee name]\n[Designation]\n[Address]", subject: "Termination of employment",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "This is to inform you that your employment with [Company] as [Designation] is terminated with effect from [date].\n\nThis decision has been taken because [reason — e.g. continued unauthorised absence despite warnings dated [date] / reduction of staff at [branch]].\n\nYour full and final settlement, including salary up to [date] and [leave encashment / notice pay], will be paid on or before [date] after you return all company property, including [ID card, keys, phone, documents].\n\nPlease contact [name] in the office to complete these formalities.",
  } },
  { id: "relieving", group: "Leaving", label: "Relieving letter", hint: "Confirms an employee's last day", letter: {
    kind: "letter", recipient: "[Employee name]\n[Address]", subject: "Relieving letter",
    salutation: "Dear [Employee name],", closing: "Yours sincerely,",
    body: "This is with reference to your resignation dated [date]. Your resignation has been accepted and you are relieved from your duties as [designation] at the close of working hours on [last working date].\n\nAll your dues have been settled. We thank you for your contribution and wish you the very best.",
  } },
  // Certificates & references
  { id: "experience", group: "Certificates & references", label: "Experience certificate", hint: "For an employee who has left", letter: {
    kind: "certificate", title: "EXPERIENCE CERTIFICATE", recipient: TWC,
    body: "This is to certify that [Employee name] worked with [Company] as [designation] in the [department] department from [joining date] to [last working date].\n\nDuring this period, their work was [sincere and satisfactory]. They were responsible for [main duties].\n\nWe wish them every success in their future career.",
  } },
  { id: "lor", group: "Certificates & references", label: "Recommendation letter (LOR)", hint: "Reference for a job or studies", letter: {
    kind: "letter", title: "LETTER OF RECOMMENDATION", recipient: TWC,
    body: "I am pleased to recommend **[Name]**, who worked with us at [Company] as [designation] from [date] to [date]. In that time I was their [manager / supervisor] and worked with them closely.\n\n[Name] [describe strengths — e.g. handled our busiest counter, kept accurate accounts, and was trusted by regular customers]. They are punctual, honest and quick to learn, and they work well with others.\n\nOne example: [a specific achievement — e.g. they set up our stock register and cut errors in half within three months].\n\nI recommend [Name] without hesitation for [the position / course] they are applying for. Please feel free to contact me at [phone / email] for any further information.",
  } },
  { id: "salary", group: "Certificates & references", label: "Salary certificate", hint: "For a bank loan or visa", letter: {
    kind: "certificate", title: "SALARY CERTIFICATE", recipient: TWC,
    body: "This is to certify that [Employee name], [designation], has been working with us since [joining date].\n\nTheir present monthly salary is ₹[amount] (Rupees [amount in words] only).\n\nThis certificate is issued at their request for [purpose].",
  } },
  { id: "employment", group: "Certificates & references", label: "Employment certificate", hint: "Proof that someone works here", letter: {
    kind: "certificate", title: "EMPLOYMENT CERTIFICATE", recipient: TWC,
    body: "This is to certify that [Employee name], son/daughter of [father's / mother's name], is a [permanent / full-time] employee of [Company] working as [designation] since [joining date].\n\nThis certificate is issued at their request for [purpose] and carries no financial liability on the company.",
  } },
  { id: "internship", group: "Certificates & references", label: "Internship certificate", hint: "For an intern who finished", letter: {
    kind: "certificate", title: "INTERNSHIP CERTIFICATE", recipient: TWC,
    body: "This is to certify that [Name], a student of [course] at [college / institute], completed an internship with [Company] in the [department] department from [date] to [date].\n\nDuring the internship, they worked on [tasks / project]. We found them [sincere, hardworking and eager to learn].\n\nWe wish them success in their studies and career.",
  } },
  { id: "noc", group: "Certificates & references", label: "No objection certificate (NOC)", hint: "For a loan, visa, studies or other job", letter: {
    kind: "certificate", title: "NO OBJECTION CERTIFICATE", recipient: TWC,
    body: "This is to certify that [Employee name] is working with [Company] as [designation] since [joining date].\n\nThe company has no objection to [their applying for a passport / travelling abroad from [date] to [date] / pursuing [course] / [purpose]].\n\nThis certificate is issued at their request and does not change the terms of their employment with us.",
  } },
  // General
  { id: "letter", group: "General", label: "Formal letter", hint: "To a customer, supplier or office", letter: {
    kind: "letter", recipient: "[Name]\n[Designation]\n[Company / Office]\n[Address]", subject: "[Subject of the letter]",
    salutation: "Dear Sir/Madam,", closing: "Yours faithfully,",
    body: "[First paragraph: why you are writing.]\n\n[Second paragraph: the details.]\n\n[Last paragraph: what you would like them to do next.]\n\nThank you for your time.",
  } },
  { id: "blank", group: "General", label: "Blank letter", hint: "Start from an empty page", letter: { kind: "letter", salutation: "Dear Sir/Madam,", closing: "Yours faithfully,", body: "" } },
];

export const today = () => {
  const d = new Date(); const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** A new letter from a ready-made document, using the company's letterhead and signatory */
export function letterFromStarter(starterId: string, head: Letterhead): Letter {
  const st = STARTERS.find((s) => s.id === starterId) ?? STARTERS[0];
  return {
    kind: "letter", letter_date: today(), body: "", status: "draft",
    show_signature: true, show_seal: false,
    ...st.letter,
    signatory_name: head.signatory_name || "",
    signatory_title: head.signatory_title || "Authorised Signatory",
    template: head.template || "classic", accent: head.accent || LETTER_ACCENTS[0],
  } as Letter;
}

/** "MT/LTR/2026/007" — prefix from the letterhead, then the year, then a running number */
export const nextLetterRef = (prefix: string | null | undefined, countThisYear: number, year = new Date().getFullYear()) =>
  `${(prefix || "REF").trim().replace(/\/+$/, "")}/${year}/${String(countThisYear + 1).padStart(3, "0")}`;

export const letterFileName = (l: Letter) =>
  `${kindLabel(l.kind)}-${(l.subject || l.title || "document").trim().replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "document"}${l.ref_no ? `-${l.ref_no.replace(/[^A-Za-z0-9]+/g, "-")}` : ""}`;

export const letterRow = (l: Letter) => {
  const { id, created_at, updated_at, ...rest } = l as any;
  return rest;
};

// ── HTML helpers ─────────────────────────────────────────────────────────────
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const niceDate = (d?: string | null) => {
  if (!d) return "";
  const x = new Date(`${d.slice(0, 10)}T00:00:00`);
  return isNaN(+x) ? d : x.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
};
function readableOn(hex: string) {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#111827" : "#FFFFFF";
}
const safeAccent = (a?: string | null) => (a && /^#[0-9A-Fa-f]{6}$/.test(a) ? a : LETTER_ACCENTS[0]);

/** Inline text: escape, then the formatting marks, then [blanks] (highlighted in the preview only)
 *    ***bold italic***   **bold**   *italic*   __underline__   ~~strike~~   ==your colour==
 *  The text box's toolbar (FormatTextarea.tsx) adds these marks for you. */
function inline(s: string, mark: boolean) {
  let h = esc(s)
    .replace(/\*\*\*(?=\S)(.+?)(?<=\S)\*\*\*/g, "<b><i>$1</i></b>")
    .replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<b>$1</b>")
    .replace(/(^|[^*])\*(?=[^*\s])([^*\n]*?[^*\s])\*(?!\*)/g, "$1<i>$2</i>")
    .replace(/__(?=[^_\s])(.+?)(?<=[^_\s])__/g, "<u>$1</u>")
    .replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "<s>$1</s>")
    .replace(/==(?=\S)(.+?)(?<=\S)==/g, '<span class="ac">$1</span>');
  if (mark) h = h.replace(/\[([^\]\n]{1,80})\]/g, '<mark class="blank">[$1]</mark>');
  return h;
}
/** Body text → paragraphs, bullet lists ("- "), numbered lists ("1. "), centred paragraphs (">> ") */
export function bodyHtml(text: string, mark = false) {
  const blocks = String(text ?? "").replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  return blocks.map((b) => {
    const ls = b.split("\n");
    if (ls.every((l) => /^\s*[-•*]\s+/.test(l))) return `<ul>${ls.map((l) => `<li>${inline(l.replace(/^\s*[-•*]\s+/, ""), mark)}</li>`).join("")}</ul>`;
    // Numbered list: keep the numbers as typed (a list can continue from 8, 9, 10…)
    if (ls.every((l) => /^\s*\d+[.)]\s+/.test(l))) return `<ol>${ls.map((l) => { const m = l.match(/^\s*(\d+)[.)]\s+/)!; return `<li><span class="n">${m[1]}.</span>${inline(l.slice(m[0].length), mark)}</li>`; }).join("")}</ol>`;
    // A paragraph whose lines start with ">> " is centred
    if (ls.every((l) => /^>>\s?/.test(l))) return `<p class="ctr">${ls.map((l) => inline(l.replace(/^>>\s?/, ""), mark)).join("<br/>")}</p>`;
    return `<p>${ls.map((l) => inline(l.replace(/^>>\s?/, ""), mark)).join("<br/>")}</p>`;
  }).join("");
}

const logoBox = (co: CompanyHeader, size: number, bg: string, fg: string, onDark = false) =>
  co.logo
    ? `<img class="logo" src="${esc(co.logo)}" crossorigin="anonymous" style="width:${size}px;height:${size}px;object-fit:contain;border-radius:${size / 6}px;background:#fff;${onDark ? "padding:4px;" : ""}" />`
    : `<div class="logo" style="width:${size}px;height:${size}px;border-radius:${size / 6}px;background:${bg};color:${fg};display:flex;align-items:center;justify-content:center;font-weight:800;font-size:${size * 0.45}px;font-family:Georgia,serif">${esc(co.name.trim().charAt(0).toUpperCase())}</div>`;

const contactLine = (co: CompanyHeader, h: Letterhead, sep = " &nbsp;|&nbsp; ") =>
  [co.phone && `Phone: ${esc(co.phone)}`, co.email && `Email: ${esc(co.email)}`, h.website && esc(h.website)].filter(Boolean).join(sep);
const legalLine = (h: Letterhead, sep = " &nbsp;|&nbsp; ") =>
  [h.gstin && `GSTIN: ${esc(h.gstin)}`, h.extra_line && esc(h.extra_line)].filter(Boolean).join(sep);

// ── Header extras applied to every design ────────────────────────────────────
const LINE_SIZE = { sm: 11.5, md: 13.5, lg: 16.5, xl: 20 } as const;
/** The company's own header lines. On a coloured band, "your colour" would vanish, so it uses the band's text colour. */
function ownLines(hs: HeaderStyle | null | undefined, onBand = false) {
  return (hs?.lines ?? []).filter((l) => l.text?.trim()).map((l) => {
    const color = l.color === "accent" && !onBand ? "var(--accent)" : l.color === "muted" ? (onBand ? "inherit;opacity:.85" : "#4B5563") : "inherit";
    const f = fontCss(l.font);
    return `<div class="xl" style="margin-top:2px;line-height:1.35;white-space:pre-line;font-size:${LINE_SIZE[l.size || "md"]}px;font-weight:${l.bold ? 700 : 400};font-style:${l.italic ? "italic" : "normal"};${l.underline ? "text-decoration:underline;text-underline-offset:2px;" : ""}color:${color};${f ? `font-family:${f}!important;` : ""}">${esc(l.text.trim())}</div>`;
  }).join("");
}
/** Font and company-name overrides, added after the design's own CSS */
function styleCss(hs?: HeaderStyle | null) {
  if (!hs) return "";
  const tf = fontCss(hs.text_font), nf = fontCss(hs.name_font), bf = fontCss(hs.body_font);
  let c = "";
  if (tf) c += `.hd,.hd *,.band,.band *,.ft,.ft *{font-family:${tf}!important}`;
  if (bf) c += `.meta,.title,.to,.twc,.subj,.sal,.body,.close,.sign,.cc{font-family:${bf}!important}`;
  const n: string[] = [];
  if (nf) n.push(`font-family:${nf}!important`);
  if (hs.name_size && hs.name_size >= 12 && hs.name_size <= 60) n.push(`font-size:${hs.name_size}px!important;line-height:1.15`);
  if (hs.name_style) n.push(`font-weight:${/bold/.test(hs.name_style) ? 800 : 400}!important`, `font-style:${/italic/.test(hs.name_style) ? "italic" : "normal"}!important`);
  if (hs.name_case) n.push(`text-transform:${hs.name_case === "upper" ? "uppercase" : "none"}!important`);
  if (n.length) c += `.hd h1,.band h1{${n.join(";")}}`;
  return c;
}

function head(t: string, co0: CompanyHeader, h0: Letterhead, a: string) {
  const hs = h0.header_style;
  const off = new Set<string>(hs?.hide ?? []);
  const co = { ...co0, address: off.has("address") ? "" : co0.address, phone: off.has("phone") ? "" : co0.phone, email: off.has("email") ? "" : co0.email } as CompanyHeader;
  const h: Letterhead = { ...h0, tagline: off.has("tagline") ? null : h0.tagline, website: off.has("website") ? null : h0.website,
    gstin: off.has("gstin") ? null : h0.gstin, extra_line: off.has("extra_line") ? null : h0.extra_line };
  const logo: typeof logoBox = (...args) => (off.has("logo") ? "" : logoBox(...args));
  const r = design(t, co, h, a, ownLines(hs, t === "band"), logo);
  return { ...r, css: r.css + styleCss(hs) };
}

// ── The six letterheads: header + footer HTML and their own CSS ──────────────
function design(t: string, co: CompanyHeader, h: Letterhead, a: string, xl: string, logo: typeof logoBox) {
  const fg = readableOn(a);
  const tagOnly = h.tagline ? `<div class="tag">${esc(h.tagline)}</div>` : "";
  const name = esc(co.name), tag = tagOnly + xl;   // most designs: own lines right under the name
  const contact = contactLine(co, h), legal = legalLine(h);
  switch (t) {
    case "centered": return {
      css: `.hd{text-align:center;padding-bottom:12px;border-bottom:3px double var(--accent)} .hd .logo{margin:0 auto 10px} .hd h1{margin:0;font-family:Georgia,serif;font-size:28px;letter-spacing:1.5px;color:var(--accent);text-transform:uppercase}
        .hd .tag{font-size:12.5px;color:#4B5563;font-style:italic;margin-top:4px;letter-spacing:.5px}
        .ft{text-align:center;border-top:1px solid var(--accent);padding-top:9px;font-size:11px;color:#4B5563;line-height:1.6}`,
      header: `<div class="hd">${logo(co, 58, a, fg)}<h1>${name}</h1>${tag}</div>`,
      footer: `<div class="ft">${[co.address && esc(co.address), contact, legal].filter(Boolean).join("<br/>")}${h.footer_note ? `<br/><i>${esc(h.footer_note)}</i>` : ""}</div>`,
    };
    case "band": return {
      css: `.band{margin:-46px -56px 0;padding:26px 56px;background:var(--accent);color:${fg};display:flex;align-items:center;gap:18px}
        .band h1{margin:0;font-family:Georgia,serif;font-size:27px;letter-spacing:.3px} .band .tag{font-size:12px;opacity:.85;margin-top:3px}
        .band .rt{margin-left:auto;text-align:right;font-size:11.5px;line-height:1.6;opacity:.92;max-width:44%}
        .band-thin{height:4px;margin:0 -56px;background:var(--accent);opacity:.35}
        .ft{margin:0 -56px -40px;padding:10px 56px;background:var(--accent);color:${fg};font-size:11px;text-align:center;line-height:1.55}`,
      header: `<div class="band">${logo(co, 60, fg, a, true)}<div><h1>${name}</h1>${tag}</div>
        <div class="rt">${[co.address && esc(co.address), contact.replace(/ &nbsp;\|&nbsp; /g, "<br/>")].filter(Boolean).join("<br/>")}</div></div><div class="band-thin"></div>`,
      footer: `<div class="ft">${[legal, h.footer_note && esc(h.footer_note)].filter(Boolean).join(" &nbsp;·&nbsp; ") || name}</div>`,
    };
    case "sidebar": return {
      css: `#page{padding-left:86px!important} #page::before{content:"";position:absolute;left:0;top:0;bottom:0;width:26px;background:var(--accent)}
        #page::after{content:"";position:absolute;left:32px;top:0;bottom:0;width:3px;background:var(--accent);opacity:.35}
        .hd{display:flex;align-items:flex-start;gap:18px;padding-bottom:14px;border-bottom:1px solid #D1D5DB}
        .hd h1{margin:0;font-family:Georgia,serif;font-size:27px;color:var(--accent)} .hd .tag{font-size:12px;color:#4B5563;margin-top:3px}
        .hd .rt{margin-left:auto;text-align:right;font-size:11.5px;color:#374151;line-height:1.6;max-width:42%}
        .ft{border-top:1px solid #D1D5DB;padding-top:9px;font-size:11px;color:#6B7280;display:flex;justify-content:space-between;gap:20px}`,
      header: `<div class="hd">${logo(co, 60, a, fg)}<div><h1>${name}</h1>${tag}</div><div class="rt">${[co.address && esc(co.address), contact.replace(/ &nbsp;\|&nbsp; /g, "<br/>")].filter(Boolean).join("<br/>")}</div></div>`,
      footer: `<div class="ft"><span>${legal || name}</span><span>${h.footer_note ? esc(h.footer_note) : ""}</span></div>`,
    };
    case "minimal": return {
      css: `.hd{display:flex;align-items:center;gap:12px;padding-bottom:10px;border-bottom:1px solid var(--accent)}
        .hd h1{margin:0;font-family:Georgia,serif;font-size:21px;color:#111827} .hd .tag{font-size:11.5px;color:#6B7280}
        .hd .rt{margin-left:auto;text-align:right;font-size:11px;color:#6B7280;line-height:1.55}
        .ft{border-top:1px solid #E5E7EB;padding-top:8px;font-size:10.5px;color:#6B7280;text-align:center;line-height:1.6}`,
      header: `<div class="hd">${logo(co, 40, a, fg)}<div><h1>${name}</h1>${tag}</div><div class="rt">${contact.replace(/ &nbsp;\|&nbsp; /g, "<br/>")}</div></div>`,
      footer: `<div class="ft">${[co.address && esc(co.address), legal, h.footer_note && esc(h.footer_note)].filter(Boolean).join(" &nbsp;·&nbsp; ")}</div>`,
    };
    case "registered": {   // like a registered company's letterhead: centred bold italic name, CIN, underlined address and contact, rule below
      const reach = [co.phone, co.email, h.website].filter(Boolean).map(esc).join(", ");
      return {
        css: `.hd{text-align:center;padding:0 10px 18px;border-bottom:1.5px solid #333;font-family:Arial,Helvetica,sans-serif;color:#111}
          .hd h1{margin:0;font-family:Arial,Helvetica,sans-serif;font-size:29px;font-weight:800;font-style:italic;text-transform:uppercase;letter-spacing:.2px;line-height:1.15;color:var(--accent)}
          .hd .tag{font-size:12.5px;font-style:italic;color:#444;margin-top:2px}
          .hd .cin{font-size:15px;font-weight:700;margin-top:4px}
          .hd .gst{font-size:13px;font-weight:700;margin-top:1px}
          .hd .ad{font-size:14px;font-weight:700;text-decoration:underline;text-underline-offset:2px;line-height:1.38;margin-top:2px;white-space:pre-line}
          .ft{border-top:1px solid #E5E7EB;padding-top:8px;font-size:11px;color:#555;text-align:center}`,
        header: `<div class="hd"><h1>${name}</h1>${tagOnly}
          ${h.extra_line ? `<div class="cin">${esc(h.extra_line)}</div>` : ""}
          ${h.gstin ? `<div class="gst">GSTIN : ${esc(h.gstin)}</div>` : ""}
          ${co.address ? `<div class="ad">${esc(co.address)}</div>` : ""}
          ${reach ? `<div class="ad">${reach}</div>` : ""}${xl}</div>`,
        footer: h.footer_note ? `<div class="ft">${esc(h.footer_note)}</div>` : "",
      };
    }
    default: return {   // classic — the formal notice header
      css: `.hd{display:flex;align-items:center;gap:18px;padding-bottom:16px;border-bottom:3px solid var(--accent)}
        .hd h1{margin:0;font-size:26px;letter-spacing:.3px;color:var(--accent);font-family:Georgia,"Times New Roman",serif}
        .hd .tag{font-size:12px;color:#4B5563;font-style:italic;margin-top:2px} .hd p{margin:3px 0 0;font-size:12px;color:#4B5563}
        .thin{height:1px;background:var(--accent);opacity:.35;margin-top:3px}
        .ft{border-top:1px solid #E5E7EB;padding-top:10px;font-size:11px;color:#6B7280;text-align:center;line-height:1.6}`,
      header: `<div class="hd">${logo(co, 64, a, fg)}<div style="flex:1"><h1>${name}</h1>${tagOnly}
        ${co.address ? `<p>${esc(co.address)}</p>` : ""}${contact ? `<p>${contact}</p>` : ""}${legal ? `<p>${legal}</p>` : ""}${xl}</div></div><div class="thin"></div>`,
      footer: `<div class="ft">${h.footer_note ? esc(h.footer_note) : `${name}${co.address ? ` · ${esc(co.address)}` : ""}`}</div>`,
    };
  }
}

function page(css: string, inner: string, links = "") {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=794">${links}
<style>
@page { size: 794px 1123px; margin: 40px 0; }
@media print { #page { min-height: 0 !important; padding-top: 6px !important; padding-bottom: 0 !important; } mark.blank { background: none !important; } }
html, body { margin: 0; padding: 0; background: #fff; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
#page { position: relative; width: 794px; min-height: 1123px; padding: 46px 56px 40px; display: flex; flex-direction: column;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #111827; overflow: hidden; }
.meta { display: flex; justify-content: space-between; font-size: 12.5px; color: #374151; margin: 18px 0 8px; }
.title { text-align: center; margin: 16px 0 14px; font-family: Georgia, serif; font-size: 22px; letter-spacing: 4px; font-weight: 700; text-decoration: underline; text-underline-offset: 6px; }
.to { font-size: 13.5px; line-height: 1.55; margin: 10px 0 14px; white-space: pre-line; }
.to b { display: block; margin-bottom: 2px; }
.twc { text-align: center; font-weight: 700; letter-spacing: 1.5px; font-size: 13.5px; margin: 6px 0 16px; }
.subj { font-size: 13.5px; margin: 4px 0 14px; line-height: 1.5; }
.subj b { color: var(--accent); }
.sal { font-size: 13.5px; margin: 0 0 10px; }
.body { font-size: 13.5px; line-height: 1.7; color: #1F2937; text-align: justify; }
.body p { margin: 0 0 12px; }
.body ul, .body ol { margin: 0 0 12px; padding-left: 22px; }
.body ol { list-style: none; padding-left: 4px; }
.body ol li { position: relative; padding-left: 26px; }
.body ol li .n { position: absolute; left: 0; top: 0; font-weight: 600; color: var(--accent); }
.body li { margin: 0 0 5px; line-height: 1.55; }
.body ul { list-style: none; padding-left: 4px; }
.body ul li { position: relative; padding-left: 18px; }
.body ul li::before { content: ""; position: absolute; left: 2px; top: .62em; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
mark.blank { background: #FEF3C7; color: inherit; border-radius: 3px; padding: 0 2px; }
.ac { color: var(--accent); font-weight: 600; }
.body p.ctr { text-align: center; }
u { text-underline-offset: 2px; }
.close { font-size: 13.5px; margin-top: 18px; }

/* Signature block. The signature and seal are laid OVER the text, like ink on paper:
   they take no space of their own, so the letter stays short. Sizes: .sig height, .seal width/height. */
.sign { position: relative; margin-top: 8px; display: flex; break-inside: avoid; page-break-inside: avoid; }
.sign.right { justify-content: flex-end; }
.sign .who { position: relative; text-align: left; font-size: 13px; min-width: 260px; padding-top: 58px; }
.sign.right .who { text-align: center; }
.sign img.sig { position: absolute; z-index: 2; left: -6px; top: -22px; height: 80px; max-width: 200px; object-fit: contain; object-position: left bottom; mix-blend-mode: multiply; pointer-events: none; }
.sign.right img.sig { left: 50%; transform: translateX(-50%); object-position: center bottom; }
.sign img.seal { position: absolute; z-index: 1; left: 205px; top: -58px; width: 225px; height: 285px; object-fit: contain; opacity: .9; mix-blend-mode: multiply; pointer-events: none; }
.sign.right img.seal { left: auto; right: 205px; }
.sign .line { border-top: 1px solid #111827; padding-top: 6px; font-weight: 700; }
/*signature size on small screens*/
@media (max-width: 600px) {
  .sign img.sig { height: 60px; }
  .sign img.seal { width: 140px; height: 140px; }
}


/* Fit on one page: a letter that runs a little long is tightened step by step (see the script below) */
body.fit1 #page { padding: 40px 52px 34px; }
body.fit1 .meta { margin: 14px 0 6px; } body.fit1 .title { margin: 12px 0 10px; }
body.fit1 .body { font-size: 13px; line-height: 1.6; } body.fit1 .body p { margin-bottom: 10px; }
body.fit2 .body, body.fit2 .to, body.fit2 .subj, body.fit2 .sal, body.fit2 .close { font-size: 12.5px; }
body.fit2 .body { line-height: 1.5; } body.fit2 .body p { margin-bottom: 8px; } body.fit2 .body li { margin-bottom: 3px; }
body.fit2 .to { margin: 6px 0 10px; } body.fit2 .close { margin-top: 12px; } body.fit2 .cc { margin-top: 12px; }
body.fit3 .body, body.fit3 .to, body.fit3 .subj, body.fit3 .sal, body.fit3 .close { font-size: 12px; }
body.fit3 .body { line-height: 1.42; } body.fit3 .body p { margin-bottom: 6px; } body.fit3 .sign .who { padding-top: 48px; }
.cc { font-size: 12px; color: #374151; margin-top: 20px; white-space: pre-line; line-height: 1.5; }
.grow { flex: 1; min-height: 24px; }
${css}
</style></head><body><div id="page" style="--accent:VAR_ACCENT">${inner}</div>
<script>
// Try to keep the letter on one A4 page: tighten spacing and text a little at a time.
// If even the tightest step can't fit it, go back to normal and let it run onto more pages.
(function () {
  var p = document.getElementById("page"), b = document.body, H = 1123, steps = ["fit1", "fit2", "fit3"];
  if (!p || p.scrollHeight <= H + 1) return;
  for (var i = 0; i < steps.length; i++) { b.classList.add(steps[i]); if (p.scrollHeight <= H + 1) { b.setAttribute("data-fit", steps[i]); return; } }
  steps.forEach(function (c) { b.classList.remove(c); });
  b.setAttribute("data-fit", "pages");
})();
</script></body></html>`;
}

/** A full letter / notice on the letterhead. `mark` highlights [blanks] (for the on-screen preview). */
export function letterHtml(l: Letter, co: CompanyHeader, h: Letterhead, mark = false) {
  const a = safeAccent(l.accent || h.accent);
  const t = (l.template || h.template || "classic") as string;
  const hd = head(t, co, h, a);
  const isNotice = ["notice", "circular", "office_order", "certificate"].includes(String(l.kind));
  const recipient = (l.recipient || "").trim();
  const twc = /^to whom it may concern$/i.test(recipient);
  const sigUrl = l.signature_url || h.signature_url || co.signature;
  const sigImg = l.show_signature !== false && sigUrl ? `<img class="sig" src="${esc(sigUrl)}" crossorigin="anonymous"/>` : "";
  const seal = l.show_seal && co.seal ? `<img class="seal" src="${esc(co.seal)}" crossorigin="anonymous"/>` : "";
  const inner = `${hd.header}
    <div class="meta"><span>${l.ref_no ? `Ref. No.: <b>${esc(l.ref_no)}</b>` : ""}</span><span>Date: <b>${esc(niceDate(l.letter_date))}</b></span></div>
    ${l.title ? `<div class="title">${inline(l.title, mark)}</div>` : ""}
    ${twc ? `<div class="twc">TO WHOM IT MAY CONCERN</div>` : recipient ? `<div class="to"><b>To,</b>${inline(recipient, mark)}</div>` : ""}
    ${l.subject ? `<div class="subj"><b>Subject:</b> ${inline(l.subject, mark)}</div>` : ""}
    ${l.salutation ? `<div class="sal">${inline(l.salutation, mark)}</div>` : ""}
    <div class="body">${bodyHtml(l.body, mark) || (mark ? '<p style="color:#9CA3AF">Your text appears here.</p>' : "")}</div>
    ${l.closing ? `<div class="close">${inline(l.closing, mark)}</div>` : ""}
    <div class="sign ${isNotice && !l.closing ? "right" : ""}">
      <div class="who">${sigImg}${seal}<div class="line">${inline(l.signatory_name?.trim() || l.signatory_title?.trim() || "Authorised Signatory", mark)}</div>
        ${l.signatory_name?.trim() && l.signatory_title?.trim() ? `<div>${inline(l.signatory_title, mark)}</div>` : ""}<div>${esc(co.name)}</div></div></div>
    ${l.cc ? `<div class="cc"><b>Copy to:</b>\n${inline(l.cc, mark)}</div>` : ""}
    <div class="grow"></div>${hd.footer}`;
  return page(hd.css, inner, fontLinks(h.header_style)).replace("VAR_ACCENT", a);
}

/** Just the letterhead on an empty A4 page — to print on and write by hand, or to use in Word */
export function blankLetterheadHtml(co: CompanyHeader, h: Letterhead) {
  const a = safeAccent(h.accent);
  const hd = head(String(h.template || "classic"), co, h, a);
  return page(hd.css, `${hd.header}<div class="grow"></div>${hd.footer}`, fontLinks(h.header_style)).replace("VAR_ACCENT", a);
}

/** A sample letter for the design picker */
export const sampleLetter = (h: Letterhead): Letter => ({
  ...letterFromStarter("notice", h), ref_no: `${(h.ref_prefix || "REF").replace(/\/+$/, "")}/${new Date().getFullYear()}/001`,
  subject: "Office timings during winter",
  body: "This is to inform all staff that from 1 December, the office and all branches will open at 9:30 am and close at 6:00 pm.\n\nAll concerned are requested to take note and act accordingly.",
});