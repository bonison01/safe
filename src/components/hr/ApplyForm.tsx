// 📁 invoicenov2/src/components/hr/ApplyForm.tsx
// The job application form, built from the job's settings (which fields are off / optional / required,
// plus custom questions). Used on the public /apply page and as the live preview in the job editor.
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FileText, Loader2, UploadCloud, X } from "lucide-react";
import {
  FORM_FIELD_DEFS, NOTICE_PERIODS, RESUME_ACCEPT, fmtSize, resumeProblem, usableQuestions,
  type FieldKey, type FieldMode, type FormQuestion,
} from "@/lib/hrApplicants";
import { cx } from "@/components/hr/HrUi";

// Kept outside the form so typing never re-creates (and un-focuses) the inputs
function Section({ title, accent, children }: { title: string; accent: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-4">
      <legend className="mb-3 flex w-full items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: accent }}>
        {title}<span className="h-px flex-1 bg-black/[0.07]" />
      </legend>
      {children}
    </fieldset>
  );
}

export type ApplyPayload = Record<string, string> & { answers?: any };

const blank = {
  full_name: "", email: "", phone: "", location: "", current_title: "", current_company: "", experience_years: "",
  current_salary: "", expected_salary: "", notice_period: "", linkedin: "", portfolio: "", cover_note: "", website: "",
};
type K = keyof typeof blank;

export default function ApplyForm({ fields, questions, accent = "#173B2E", companyName, preview, onSubmit, footer }: {
  fields: Record<FieldKey, FieldMode>; questions?: FormQuestion[] | null; accent?: string; companyName?: string;
  /** Preview in the editor: everything works except sending */
  preview?: boolean;
  onSubmit?: (payload: ApplyPayload, file: File | null) => Promise<void>;
  footer?: React.ReactNode;
}) {
  const [f, setF] = useState(blank);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [agree, setAgree] = useState(false);
  const [touched, setTouched] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const qs = usableQuestions(questions);
  const on = (k: FieldKey) => fields[k] !== "off";
  const req = (k: FieldKey) => fields[k] === "required";
  const set = (k: K, v: string) => setF((x) => ({ ...x, [k]: v }));

  const problems = useMemo(() => {
    const p: Record<string, string> = {};
    if (!f.full_name.trim()) p.full_name = "Please enter your full name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) p.email = "Please enter a valid email";
    if (on("phone") && (req("phone") || f.phone.trim()) && f.phone.replace(/\D/g, "").length < 7) p.phone = "Please enter a valid phone number";
    (["location", "current_title", "current_company", "notice_period", "current_salary", "expected_salary", "linkedin", "portfolio", "cover_note"] as const)
      .forEach((k) => { if (req(k) && !f[k].trim()) p[k] = "Required"; });
    if (req("experience_years") && !f.experience_years.trim()) p.experience_years = "Required";
    if (f.experience_years && !/^\d+(\.\d+)?$/.test(f.experience_years)) p.experience_years = "Numbers only, e.g. 2 or 1.5";
    if (req("resume") && !file) p.resume = "Please attach your resume";
    qs.forEach((q) => {
      const a = (answers[q.id] ?? "").trim();
      if (q.required && !a) p[`q:${q.id}`] = "Please answer this";
      else if (a && q.type === "number" && !/^-?\d+(\.\d+)?$/.test(a)) p[`q:${q.id}`] = "Numbers only";
    });
    if (!agree) p.agree = "Please agree before sending";
    return p;
  }, [f, file, agree, answers, fields, qs]);

  const pick = (fl?: File | null) => { if (!fl) return; const bad = resumeProblem(fl); setFileErr(bad); setFile(bad ? null : fl); };
  const err = (k: string) => (touched && problems[k] ? <p className="mt-1 text-xs font-medium text-red-600">{problems[k]}</p> : null);
  const lbl = (text: string, k?: FieldKey | "always") => (
    <Label className="mb-1.5 block text-[13px] font-semibold text-[#132A20]">
      {text}{k === "always" || (k && req(k)) ? <span className="text-red-500"> *</span> : null}
    </Label>
  );
  const box = "h-11 rounded-xl border-black/10 bg-white focus-visible:ring-2 focus-visible:ring-offset-0";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true); setError(null);
    if (preview) { setError("This is a preview — applicants will be able to send it from the link."); return; }
    if (Object.keys(problems).length || !onSubmit) {
      requestAnimationFrame(() => document.querySelector("[data-apply-form] .text-red-600")?.scrollIntoView({ behavior: "smooth", block: "center" }));
      return;
    }
    setSending(true);
    try {
      const payload: ApplyPayload = { ...Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim()])) } as ApplyPayload;
      payload.answers = Object.fromEntries(qs.map((q) => [q.id, (answers[q.id] ?? "").trim()]).filter(([, v]) => v));
      await onSubmit(payload, file);
    } catch (e2: any) {
      setError(e2?.message ?? "Something went wrong — please try again.");
    } finally {
      setSending(false);
    }
  };

  const showExp = (["current_title", "current_company", "experience_years", "notice_period"] as FieldKey[]).some(on);
  const showPay = on("current_salary") || on("expected_salary");
  const showLinks = on("linkedin") || on("portfolio");

  return (
    <form onSubmit={submit} noValidate data-apply-form className="space-y-7">
      <input type="text" tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => set("website", e.target.value)} className="hidden" aria-hidden="true" name="website" />

      <Section accent={accent} title="About you">
        <div>{lbl("Full name", "always")}<Input className={box} autoComplete="name" value={f.full_name} onChange={(e) => set("full_name", e.target.value)} placeholder="Your full name" />{err("full_name")}</div>
        <div className={cx("grid gap-4", on("phone") && "sm:grid-cols-2")}>
          <div>{lbl("Email", "always")}<Input className={box} type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} placeholder="you@example.com" />{err("email")}</div>
          {on("phone") && <div>{lbl("Phone", "phone")}<Input className={box} type="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210" />{err("phone")}</div>}
        </div>
        {on("location") && <div>{lbl("Where do you live?", "location")}<Input className={box} autoComplete="address-level2" value={f.location} onChange={(e) => set("location", e.target.value)} placeholder="City / area" />{err("location")}</div>}
      </Section>

      {showExp && (
        <Section accent={accent} title="Experience">
          {(on("current_title") || on("current_company")) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {on("current_title") && <div>{lbl("Current / last job title", "current_title")}<Input className={box} value={f.current_title} onChange={(e) => set("current_title", e.target.value)} />{err("current_title")}</div>}
              {on("current_company") && <div>{lbl("Current / last company", "current_company")}<Input className={box} value={f.current_company} onChange={(e) => set("current_company", e.target.value)} />{err("current_company")}</div>}
            </div>
          )}
          {(on("experience_years") || on("notice_period")) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {on("experience_years") && <div>{lbl("Experience (years)", "experience_years")}<Input className={box} inputMode="decimal" value={f.experience_years} onChange={(e) => set("experience_years", e.target.value)} placeholder="0 if you're a fresher" />{err("experience_years")}</div>}
              {on("notice_period") && (
                <div>{lbl("Notice period", "notice_period")}
                  <Select value={f.notice_period} onValueChange={(v) => set("notice_period", v)}>
                    <SelectTrigger className={box}><SelectValue placeholder="When can you join?" /></SelectTrigger>
                    <SelectContent>{NOTICE_PERIODS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                  </Select>{err("notice_period")}
                </div>
              )}
            </div>
          )}
        </Section>
      )}

      {showPay && (
        <Section accent={accent} title="Pay">
          <div className="grid gap-4 sm:grid-cols-2">
            {on("current_salary") && <div>{lbl("Current salary (₹ / month)", "current_salary")}<Input className={box} inputMode="numeric" value={f.current_salary} onChange={(e) => set("current_salary", e.target.value.replace(/\D/g, ""))} />{err("current_salary")}</div>}
            {on("expected_salary") && <div>{lbl("Expected salary (₹ / month)", "expected_salary")}<Input className={box} inputMode="numeric" value={f.expected_salary} onChange={(e) => set("expected_salary", e.target.value.replace(/\D/g, ""))} />{err("expected_salary")}</div>}
          </div>
        </Section>
      )}

      {qs.length > 0 && (
        <Section accent={accent} title="A few questions">
          {qs.map((q) => {
            const v = answers[q.id] ?? "";
            const setA = (x: string) => setAnswers((m) => ({ ...m, [q.id]: x }));
            return (
              <div key={q.id}>
                <Label className="mb-1.5 block text-[13px] font-semibold text-[#132A20]">{q.label}{q.required ? <span className="text-red-500"> *</span> : null}</Label>
                {q.type === "paragraph" ? <Textarea rows={3} maxLength={2000} className="rounded-xl border-black/10" value={v} onChange={(e) => setA(e.target.value)} />
                  : q.type === "yes_no" ? (
                    <div className="flex gap-2">{["Yes", "No"].map((o) => (
                      <button key={o} type="button" onClick={() => setA(v === o ? "" : o)}
                        className={cx("h-11 flex-1 rounded-xl border text-sm font-semibold transition", v === o ? "text-white" : "border-black/10 bg-white text-[#132A20] hover:bg-black/[0.02]")}
                        style={v === o ? { background: accent, borderColor: accent } : undefined}>{o}</button>
                    ))}</div>
                  ) : q.type === "choice" ? (
                    <div className="flex flex-wrap gap-2">{(q.options ?? []).filter(Boolean).map((o) => (
                      <button key={o} type="button" onClick={() => setA(v === o ? "" : o)}
                        className={cx("rounded-full border px-4 py-2 text-sm font-medium transition", v === o ? "text-white" : "border-black/10 bg-white text-[#132A20] hover:bg-black/[0.02]")}
                        style={v === o ? { background: accent, borderColor: accent } : undefined}>{o}</button>
                    ))}</div>
                  ) : <Input className={box} inputMode={q.type === "number" ? "decimal" : undefined} maxLength={500} value={v} onChange={(e) => setA(e.target.value)} />}
                {err(`q:${q.id}`)}
              </div>
            );
          })}
        </Section>
      )}

      {(showLinks || on("cover_note") || on("resume")) && (
        <Section accent={accent} title={on("resume") ? "Resume & links" : "Links"}>
          {on("resume") && (
            <div>
              {lbl("Resume", "resume")}
              <input ref={input} type="file" accept={RESUME_ACCEPT} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
              {file ? (
                <div className="flex items-center gap-3 rounded-xl border border-black/10 bg-[#FAF8F3] p-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white"><FileText className="h-5 w-5" style={{ color: accent }} /></div>
                  <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{file.name}</div><div className="text-xs text-[#132A20]/55">{fmtSize(file.size)} · ready to send</div></div>
                  <Button type="button" variant="ghost" size="icon" onClick={() => setFile(null)} aria-label="Remove file"><X className="h-4 w-4" /></Button>
                </div>
              ) : (
                <button type="button" onClick={() => input.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
                  onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
                  className={cx("flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed p-6 text-sm transition",
                    drag ? "border-current bg-black/[0.02]" : "border-black/15 hover:border-black/30 hover:bg-black/[0.015]")} style={drag ? { color: accent } : undefined}>
                  <UploadCloud className="h-7 w-7 text-[#132A20]/45" />
                  <span className="font-semibold text-[#132A20]">Drop your resume here, or <span style={{ color: accent }} className="underline underline-offset-2">browse</span></span>
                  <span className="text-xs text-[#132A20]/50">PDF, Word or photo · up to 5 MB</span>
                </button>
              )}
              {fileErr ? <p className="mt-1 text-xs font-medium text-red-600">{fileErr}</p> : err("resume")}
            </div>
          )}
          {showLinks && (
            <div className="grid gap-4 sm:grid-cols-2">
              {on("linkedin") && <div>{lbl("LinkedIn", "linkedin")}<Input className={box} value={f.linkedin} onChange={(e) => set("linkedin", e.target.value)} placeholder="linkedin.com/in/…" />{err("linkedin")}</div>}
              {on("portfolio") && <div>{lbl("Portfolio / website", "portfolio")}<Input className={box} value={f.portfolio} onChange={(e) => set("portfolio", e.target.value)} placeholder="https://…" />{err("portfolio")}</div>}
            </div>
          )}
          {on("cover_note") && <div>{lbl("Why are you a good fit?", "cover_note")}<Textarea rows={4} maxLength={4000} className="rounded-xl border-black/10" value={f.cover_note} onChange={(e) => set("cover_note", e.target.value)} placeholder="A few lines about you" />{err("cover_note")}</div>}
        </Section>
      )}

      <div className="space-y-4">
        <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-[#FAF8F3] p-3.5 text-sm text-[#132A20]/80">
          <Checkbox checked={agree} onCheckedChange={(v) => setAgree(!!v)} className="mt-0.5" />
          <span>I agree that {companyName || "the company"} may keep my details{on("resume") ? " and resume" : ""} to consider me for this and similar jobs.</span>
        </label>
        {err("agree")}
        {error && <p className={cx("rounded-xl p-3 text-sm", preview ? "bg-sky-50 text-sky-800" : "bg-red-50 text-red-700")}>{error}</p>}
        <Button type="submit" disabled={sending} className="h-12 w-full rounded-xl text-base font-bold text-white shadow-md transition hover:brightness-110" style={{ background: accent }}>
          {sending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending…</> : "Send application"}
        </Button>
        {footer}
      </div>
    </form>
  );
}

/** Count of what the form asks, for summaries: "8 fields · 2 questions · resume required" */
export function formSummary(fields: Record<FieldKey, FieldMode>, questions?: FormQuestion[] | null) {
  const asked = FORM_FIELD_DEFS.filter((d) => d.key !== "resume" && fields[d.key] !== "off").length + 2;
  const q = usableQuestions(questions).length;
  return `${asked} fields${q ? ` · ${q} question${q === 1 ? "" : "s"}` : ""} · resume ${fields.resume === "off" ? "not asked" : fields.resume}`;
}