// 📁 invoicenov2/src/pages/HrJobEditor.tsx
// HR → create / edit a job opening, in three tabs:
//   1. Details          — the job, pay, requirements, how to apply, status
//   2. Application form — what applicants are asked (each field off / optional / required + your own questions)
//   3. Poster & share   — template + colour, download (PNG / JPG at any size, or PDF), the form link
// On the right: a live preview of the poster (or of the form, on the form tab).
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useHrLocations } from "@/hooks/useHrLocations";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/hooks/use-toast";
import {
  ArrowLeft, BellRing, Briefcase, Check, ClipboardList, Copy, Download, ExternalLink, Eye, FileText, Image as ImageIcon, Link2, Loader2, Lock,
  Megaphone, Save, Sparkles, Users,
} from "lucide-react";
import PosterPreview from "@/components/hr/PosterPreview";
import ApplyForm, { formSummary } from "@/components/hr/ApplyForm";
import FormBuilder from "@/components/hr/FormBuilder";
import ExportPosterDialog from "@/components/hr/ExportPosterDialog";
import { PageHeader, Panel, Pill, cx } from "@/components/hr/HrUi";
import {
  EMPLOYMENT_TYPES, JOB_STATUSES, POSTER_ACCENTS, POSTER_TEMPLATES, SALARY_PERIODS, WORK_MODES,
  companyHeader, emptyJob, jobErrors, jobRow, nextRefNo, posterHtml, type JobPost,
} from "@/lib/jobPoster";
import { applyUrl, followUpState, formConfig, todayYmd, withFormLink, type FormQuestion } from "@/lib/hrApplicants";
import { careersUrl } from "@/lib/jobBoard";

type Tab = "details" | "form" | "poster";

const EXAMPLE: Partial<JobPost> = {
  title: "Sales Executive", department: "Sales & Marketing", employment_type: "Full-time", work_mode: "On-site", openings: 2,
  location: "Imphal", salary_min: 15000, salary_max: 25000, salary_period: "month", experience: "1–3 years", qualification: "Graduate (any stream)",
  description: "We're growing and looking for energetic people to help more shops and customers discover our products.",
  responsibilities: "Visit shops and meet new customers\nTake orders and follow up on payments\nReport daily sales",
  requirements: "Good communication skills\nOwn two-wheeler with licence\nComfortable using a smartphone",
  benefits: "Monthly incentives\nFuel allowance\nPaid leave",
  skills: "Sales, Negotiation, Customer service",
  how_to_apply: "Send your resume to the email below or walk in Monday–Friday, 10am–4pm.",
};

const Field = ({ label, children, hint, span }: { label: string; children: React.ReactNode; hint?: string; span?: boolean }) => (
  <div className={cx("space-y-1.5", span && "sm:col-span-2")}>
    <Label className="text-[13px] font-semibold text-[#132A20]">{label}</Label>
    {children}
    {hint && <p className="text-xs text-[#132A20]/50">{hint}</p>}
  </div>
);

export default function HrJobEditor() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === "new";
  const navigate = useNavigate();
  const { user } = useAuth();
  const activeOwnerId = useActiveOwnerId();
  const ownerId: string | undefined = (activeOwnerId as any) ?? user?.id;
  const perms = usePermissions();
  const locs = useHrLocations();
  const [job, setJob] = useState<JobPost>(emptyJob);
  /** The location the job had when it was opened — decides whether a location-limited person may edit it */
  const [origLoc, setOrigLoc] = useState<string | null>(null);
  // "Create & edit jobs", at a location they may work with. Otherwise the job opens read-only
  // (posters can still be downloaded, links copied).
  const canEdit = perms.has("hr_jobs") && (isNew || locs.canJob(origLoc, true));

  const [biz, setBiz] = useState<any>(null);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("details");
  const [exportOpen, setExportOpen] = useState<null | "png" | "pdf">(null);
  const [stats, setStats] = useState<{ total: number; fresh: number; due: number } | null>(null);

  // View-only people can still try poster designs and colours; nothing is saved
  const set = (patch: Partial<JobPost>) => { setJob((j) => ({ ...j, ...patch })); if (canEdit) setDirty(true); };

  useEffect(() => {
    if (!ownerId) return;
    let alive = true;
    (async () => {
      const { data: b } = await (supabase as any).from("business_settings").select("*").eq("user_id", ownerId).maybeSingle();
      if (alive) setBiz(b ?? null);
      if (isNew) {
        const year = new Date().getFullYear();
        const { count } = await (supabase as any).from("hr_jobs").select("id", { count: "exact", head: true }).eq("owner_id", ownerId).gte("created_at", `${year}-01-01`);
        if (alive) setJob((j) => ({ ...j, ref_no: j.ref_no || nextRefNo(count ?? 0, year), contact_email: j.contact_email || b?.business_email || "", contact_phone: j.contact_phone || b?.business_phone || "" }));
        return;
      }
      const { data, error } = await (supabase as any).from("hr_jobs").select("*").eq("id", id).maybeSingle();
      if (!alive) return;
      if (error || !data) { toast({ title: "Job not found", variant: "destructive" }); navigate("/hr"); return; }
      setJob({ ...emptyJob(), ...data });
      setOrigLoc(data.store_location ?? null);
      setLoading(false);
      const { data: apps } = await (supabase as any).from("hr_applicants").select("status, follow_up_date").eq("job_id", id).limit(5000);
      if (alive && apps) setStats({ total: apps.length, fresh: apps.filter((a: any) => a.status === "new").length, due: apps.filter((a: any) => ["today", "overdue"].includes(followUpState(a) ?? "")).length });
    })();
    return () => { alive = false; };
  }, [ownerId, id]);

  // New job by someone limited to some locations: start on their first location (they can't post company-wide)
  useEffect(() => {
    if (isNew && locs.restricted && !job.store_location && locs.mine[0]) setJob((j) => ({ ...j, store_location: locs.mine[0], location: j.location || locs.mine[0] }));
  }, [isNew, locs.restricted, locs.mine.join("|")]);

  // Warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const company = useMemo(() => companyHeader(biz), [biz]);
  const posterJob = useMemo(() => withFormLink(job), [job]);
  const poster = useMemo(() => posterHtml(posterJob, company, job.template, job.accent), [posterJob, company]);
  const fields = useMemo(() => formConfig(job), [job.form_fields, job.resume_required]);
  const questions = (job.form_questions ?? []) as FormQuestion[];
  const errors = jobErrors(job);
  const link = applyUrl(job.public_token);
  const accepting = job.status === "open" && job.accept_applications !== false && (!job.last_date || job.last_date >= todayYmd());
  const accent = /^#[0-9a-f]{6}$/i.test(job.accent ?? "") ? job.accent! : "#173B2E";

  const saveJob = async () => {
    if (!ownerId || !user) return;
    if (errors.length) { setTab("details"); toast({ title: "Please check the form", description: errors[0], variant: "destructive" }); return; }
    if (locs.restricted && !(job.store_location && locs.mine.includes(job.store_location))) {
      setTab("details");
      toast({ title: "Choose the store location", description: "You can post jobs only for the locations you've been given.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const row = jobRow({ ...job, form_fields: fields });
      if (isNew) {
        const { data, error } = await (supabase as any).from("hr_jobs").insert({ ...row, owner_id: ownerId, created_by: user.id }).select("id").single();
        if (error) throw error;
        toast({ title: "Job opening saved", description: "Its application form link is ready under Poster & share." });
        setDirty(false);
        navigate(`/hr/${data.id}`, { replace: true });
      } else {
        const { error } = await (supabase as any).from("hr_jobs").update(row).eq("id", id);
        if (error) throw error;
        toast({ title: "Saved" });
        setDirty(false);
      }
    } catch (e: any) {
      toast({ title: "Couldn't save", description: /form_fields|form_questions/.test(e?.message ?? "") ? "Run supabase/hr_form_builder.sql in Supabase first." : e?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  // Quick switches save straight away on a saved job
  const setNow = async (patch: Partial<JobPost>) => {
    if (!canEdit) return;
    setJob((j) => ({ ...j, ...patch }));
    if (isNew) { setDirty(true); return; }
    const { error } = await (supabase as any).from("hr_jobs").update(patch).eq("id", id);
    if (error) toast({ title: "Couldn't save", description: error.message, variant: "destructive" });
  };

  if (!perms.loading && !perms.has("hr")) {
    return <div className="mx-auto max-w-lg px-4 py-20 text-center"><Lock className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-3 text-lg font-semibold">No access to HR</h1>
      <p className="text-sm text-muted-foreground">Ask the business owner to give you the “HR & hiring” permission.</p></div>;
  }
  if (!perms.loading && isNew && !canEdit) {
    return <div className="mx-auto max-w-lg px-4 py-20 text-center"><Lock className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-3 text-lg font-semibold">You can't create job openings</h1>
      <p className="text-sm text-muted-foreground">Ask the business owner for the “Create and edit jobs” permission.</p>
      <Button variant="outline" className="mt-4" onClick={() => navigate("/hr")}>Back to jobs</Button></div>;
  }
  if (loading) return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]" /></div>;

  const num = (v: string) => (v === "" ? null : Math.max(0, Number(v) || 0));
  const TABS: { value: Tab; label: string; icon: any; badge?: string }[] = [
    { value: "details", label: "Details", icon: Briefcase, badge: errors.length ? "!" : undefined },
    { value: "form", label: "Application form", icon: ClipboardList },
    { value: "poster", label: "Poster & share", icon: Megaphone },
  ];
  const status = JOB_STATUSES.find((s) => s.value === job.status);

  return (
    <div className="min-h-full bg-[#FAF8F3]/60">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader
          icon={Briefcase}
          back={<Button variant="ghost" size="icon" className="rounded-xl" onClick={() => navigate("/hr")} aria-label="Back to jobs"><ArrowLeft className="h-5 w-5" /></Button>}
          title={isNew ? "New job opening" : job.title || "Job opening"}
          subtitle={<span className="flex items-center gap-2">
            {job.ref_no && <span>{job.ref_no}</span>}
            {job.store_location && <Pill className="border-black/10 bg-white text-[#132A20]/70">📍 {job.store_location}</Pill>}
            {!isNew && status && <Pill className={job.status === "open" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : job.status === "closed" ? "border-red-200 bg-red-50 text-red-600" : "border-gray-200 bg-gray-100 text-gray-600"}>{status.label}</Pill>}
            {canEdit
              ? <span className={dirty ? "font-medium text-amber-700" : ""}>{dirty ? "● Unsaved changes" : isNew ? "Not saved yet" : "All changes saved"}</span>
              : <Pill className="border-gray-200 bg-gray-100 text-gray-600"><Lock className="h-3 w-3" />View only</Pill>}
          </span>}
          actions={<>
            {isNew && !job.title && <Button variant="outline" onClick={() => set(EXAMPLE)}><Sparkles className="mr-1.5 h-4 w-4" />Fill an example</Button>}
            {!isNew && <Button variant="outline" onClick={() => navigate(`/hr/${id}/applicants`)}><Users className="mr-1.5 h-4 w-4" />Applicants{stats ? ` · ${stats.total}` : ""}</Button>}
            {canEdit && <Button onClick={saveJob} disabled={saving || (!dirty && !isNew)} className="bg-[#173B2E] shadow-sm hover:bg-[#132A20]">
              {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}{isNew ? "Save job" : "Save changes"}
            </Button>}
          </>}
        />

        {/* Tabs */}
        <div className="mb-5 flex gap-1 overflow-x-auto rounded-2xl border border-black/[0.06] bg-white p-1 shadow-sm sm:inline-flex">
          {TABS.map((t, i) => (
            <button key={t.value} onClick={() => setTab(t.value)}
              className={cx("flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition",
                tab === t.value ? "bg-[#173B2E] text-white shadow-sm" : "text-[#132A20]/65 hover:bg-black/[0.03] hover:text-[#132A20]")}>
              <span className={cx("flex h-5 w-5 items-center justify-center rounded-full text-[11px]", tab === t.value ? "bg-[#F2C14E] text-[#132A20]" : "bg-black/[0.06]")}>{i + 1}</span>
              {t.label}
              {t.badge && <span className="h-2 w-2 rounded-full bg-red-500" />}
            </button>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
          {/* ── Left ── */}
          <div className="space-y-5">
            {tab === "details" && (
              <>
                <fieldset disabled={!canEdit} className="min-w-0 space-y-5">
                <Panel title="The job" icon={Briefcase}>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Job title *" span><Input className="h-11 text-base font-medium" value={job.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Sales Executive" /></Field>
                    <Field label="Department"><Input value={job.department ?? ""} onChange={(e) => set({ department: e.target.value })} placeholder="e.g. Sales" /></Field>
                    <Field label="Number of openings"><Input type="number" min={1} value={job.openings ?? 1} onChange={(e) => set({ openings: Math.max(1, Number(e.target.value) || 1) })} /></Field>
                    <Field label="Employment type">
                      <Select value={job.employment_type ?? "Full-time"} onValueChange={(v) => set({ employment_type: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{EMPLOYMENT_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    <Field label="Work mode">
                      <Select value={job.work_mode ?? "On-site"} onValueChange={(v) => set({ work_mode: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{WORK_MODES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    {(locs.all.length > 0 || job.store_location) && (
                      <Field label={locs.restricted ? "Store location *" : "Store location"} span>
                        <Select value={job.store_location || "__all"}
                          onValueChange={(v) => { const sl = v === "__all" ? null : v; set({ store_location: sl, ...(sl && (!job.location || job.location === job.store_location) ? { location: sl } : {}) }); }}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {!locs.restricted && <SelectItem value="__all">All locations (company-wide)</SelectItem>}
                            {Array.from(new Set([...locs.mine, ...(job.store_location ? [job.store_location] : [])])).map((l) => (
                              <SelectItem key={l} value={l} disabled={locs.restricted && !locs.mine.includes(l)}>{l}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="mt-1 text-xs text-[#132A20]/50">
                          {job.store_location ? `Team members limited to other locations won't see this job or its applicants.` : "Everyone in HR can see it. Only people without a location limit can edit it."}
                        </p>
                      </Field>
                    )}
                    <Field label="Location shown to applicants" span><Input value={job.location ?? ""} onChange={(e) => set({ location: e.target.value })} placeholder="e.g. Imphal, Manipur" /></Field>
                  </div>
                </Panel>

                <Panel title="Pay & experience">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Field label="Salary from (₹)"><Input type="number" min={0} value={job.salary_min ?? ""} onChange={(e) => set({ salary_min: num(e.target.value) })} placeholder="15000" /></Field>
                    <Field label="Salary up to (₹)"><Input type="number" min={0} value={job.salary_max ?? ""} onChange={(e) => set({ salary_max: num(e.target.value) })} placeholder="25000" /></Field>
                    <Field label="Per">
                      <Select value={job.salary_period ?? "month"} onValueChange={(v) => set({ salary_period: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{SALARY_PERIODS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label.replace("per ", "")}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                  </div>
                  <label className="mt-4 flex items-center gap-3 rounded-xl bg-[#FAF8F3] px-4 py-3 text-sm"><Switch checked={job.show_salary !== false} onCheckedChange={(v) => set({ show_salary: v })} />Show salary on the poster and form</label>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <Field label="Experience"><Input value={job.experience ?? ""} onChange={(e) => set({ experience: e.target.value })} placeholder="e.g. 1–3 years, Freshers welcome" /></Field>
                    <Field label="Qualification"><Input value={job.qualification ?? ""} onChange={(e) => set({ qualification: e.target.value })} placeholder="e.g. Graduate, 12th pass" /></Field>
                  </div>
                </Panel>

                <Panel title="About the role">
                  <div className="space-y-4">
                    <Field label="About the job"><Textarea rows={3} value={job.description ?? ""} onChange={(e) => set({ description: e.target.value })} placeholder="A short paragraph about the role and the company" /></Field>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="Responsibilities" hint="One per line"><Textarea rows={5} value={job.responsibilities ?? ""} onChange={(e) => set({ responsibilities: e.target.value })} placeholder={"Meet customers\nTake orders"} /></Field>
                      <Field label="Requirements" hint="One per line"><Textarea rows={5} value={job.requirements ?? ""} onChange={(e) => set({ requirements: e.target.value })} placeholder={"Good communication\nOwn two-wheeler"} /></Field>
                      <Field label="Benefits / what you offer" hint="One per line"><Textarea rows={4} value={job.benefits ?? ""} onChange={(e) => set({ benefits: e.target.value })} placeholder={"Incentives\nPaid leave"} /></Field>
                      <Field label="Skills" hint="Separate with commas"><Textarea rows={4} value={job.skills ?? ""} onChange={(e) => set({ skills: e.target.value })} placeholder="Sales, Excel, Hindi" /></Field>
                    </div>
                  </div>
                </Panel>

                <Panel title="How to apply">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Instructions" span><Textarea rows={2} value={job.how_to_apply ?? ""} onChange={(e) => set({ how_to_apply: e.target.value })} placeholder="Send your resume to… / Walk-in interview on…" /></Field>
                    <Field label="Contact person"><Input value={job.contact_name ?? ""} onChange={(e) => set({ contact_name: e.target.value })} /></Field>
                    <Field label="Last date to apply"><Input type="date" value={job.last_date ?? ""} onChange={(e) => set({ last_date: e.target.value || null })} /></Field>
                    <Field label="Email"><Input type="email" value={job.contact_email ?? ""} onChange={(e) => set({ contact_email: e.target.value })} /></Field>
                    <Field label="Phone"><Input value={job.contact_phone ?? ""} onChange={(e) => set({ contact_phone: e.target.value })} /></Field>
                    <Field label="Other apply link (optional)" span hint="Leave empty to print this job's own application form link on the poster.">
                      <Input value={job.apply_link ?? ""} onChange={(e) => set({ apply_link: e.target.value })} placeholder="e.g. yoursite.com/careers" />
                    </Field>
                  </div>
                </Panel>

                <Panel title="Status">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Status">
                      <Select value={job.status ?? "open"} onValueChange={(v) => set({ status: v })}>
                        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{JOB_STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                      </Select>
                    </Field>
                    <Field label="Reference no."><Input value={job.ref_no ?? ""} onChange={(e) => set({ ref_no: e.target.value })} /></Field>
                  </div>
                  {errors.length > 0 && <p className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{errors.join(" · ")}</p>}
                </Panel>
                </fieldset>
                <div className="flex justify-end"><Button variant="outline" onClick={() => setTab("form")}>Next: application form →</Button></div>
              </>
            )}

            {tab === "form" && (
              <>
                <Panel title="What to ask applicants" icon={ClipboardList} right={<span className="text-xs text-[#132A20]/55">{formSummary(fields, questions)}</span>}>
                  <fieldset disabled={!canEdit} className="min-w-0">
                    <FormBuilder fields={fields} questions={questions}
                      onFields={(f) => set({ form_fields: f, resume_required: f.resume === "required" })}
                      onQuestions={(q) => set({ form_questions: q })} />
                  </fieldset>
                </Panel>
                <div className="flex justify-between"><Button variant="ghost" onClick={() => setTab("details")}>← Details</Button><Button variant="outline" onClick={() => setTab("poster")}>Next: poster & share →</Button></div>
              </>
            )}

            {tab === "poster" && (
              <>
                <Panel title="Application form link" icon={Link2}
                  right={!isNew ? <Pill className={accepting ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-gray-200 bg-gray-100 text-gray-600"}>{accepting ? "● Accepting" : "Not accepting"}</Pill> : undefined}>
                  {isNew || !link ? (
                    <div className="rounded-xl bg-[#FAF8F3] p-4 text-sm text-[#132A20]/70">Save the job to get a link where people can apply and upload their resume.
                      {canEdit && <Button size="sm" className="ml-3 bg-[#173B2E] hover:bg-[#132A20]" onClick={saveJob} disabled={saving}>Save now</Button>}</div>
                  ) : (
                    <div className="space-y-4">
                      <div className="flex gap-2">
                        <Input readOnly value={link} onFocus={(e) => e.target.select()} className="h-11 font-mono text-xs" />
                        <Button variant="outline" className="h-11" onClick={() => { navigator.clipboard.writeText(link); toast({ title: "Link copied", description: "Share it on WhatsApp, social media or your website." }); }}><Copy className="mr-1.5 h-4 w-4" />Copy</Button>
                        <Button variant="outline" className="h-11" onClick={() => window.open(link, "_blank")} aria-label="Open form"><ExternalLink className="h-4 w-4" /></Button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" className="text-green-700" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`We're hiring: ${job.title}${job.location ? ` (${job.location})` : ""}. Apply here: ${link}`)}`, "_blank")}>Share on WhatsApp</Button>
                        <Button variant="outline" size="sm" onClick={() => window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(link)}`, "_blank")}>LinkedIn</Button>
                        <Button variant="outline" size="sm" onClick={() => window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`, "_blank")}>Facebook</Button>
                      </div>
                      {!accepting && <p className="rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
                        {job.status !== "open" ? `The job is ${job.status} — set the status to Open to take applications.` : job.accept_applications === false ? "Applications are switched off." : "The last date to apply has passed."}</p>}
                      <label className="flex items-center justify-between gap-3 rounded-xl bg-[#FAF8F3] px-4 py-3 text-sm font-medium"><span>Accept applications</span>
                        <Switch checked={job.accept_applications !== false} disabled={!canEdit} onCheckedChange={(v) => setNow({ accept_applications: v })} /></label>
                      <div className="rounded-xl border border-black/[0.07] p-4">
                        <label className="flex items-start justify-between gap-3">
                          <span>
                            <span className="block text-sm font-semibold text-[#132A20]">Show on the public job board</span>
                            <span className="block text-xs text-[#132A20]/55">Anyone can find this job at Mateng Jobs and on your company's careers page — no login needed.</span>
                          </span>
                          <Switch checked={job.list_publicly === true} disabled={!canEdit} onCheckedChange={(v) => { setNow({ list_publicly: v }); toast({ title: v ? "Now on the public job board" : "Removed from the job board", description: v && !accepting ? "It will show once the job is open and taking applications." : undefined }); }} />
                        </label>
                        {job.list_publicly && ownerId && (
                          <div className="mt-3 flex flex-wrap gap-2 border-t border-black/[0.05] pt-3">
                            <Button size="sm" variant="outline" onClick={() => window.open("/jobs", "_blank")}><ExternalLink className="mr-1.5 h-3.5 w-3.5" />View on job board</Button>
                            <Button size="sm" variant="outline" onClick={() => { navigator.clipboard.writeText(careersUrl(ownerId)); toast({ title: "Careers page link copied" }); }}><Copy className="mr-1.5 h-3.5 w-3.5" />Careers page link</Button>
                          </div>
                        )}
                      </div>
                      <button onClick={() => navigate(`/hr/${id}/applicants`)} className="flex w-full items-center gap-3 rounded-xl bg-[#173B2E] px-4 py-3 text-left text-white transition hover:bg-[#132A20]">
                        <Users className="h-5 w-5 text-[#F2C14E]" />
                        <span className="flex-1 font-semibold">View applicants</span>
                        <span className="text-sm opacity-80">{stats ? `${stats.total} total${stats.fresh ? ` · ${stats.fresh} new` : ""}` : "…"}</span>
                        {stats?.due ? <span className="flex items-center gap-1 rounded-full bg-[#F2C14E] px-2 py-0.5 text-xs font-bold text-[#132A20]"><BellRing className="h-3 w-3" />{stats.due}</span> : null}
                      </button>
                    </div>
                  )}
                </Panel>

                <Panel title="Poster design" icon={ImageIcon}>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {POSTER_TEMPLATES.map((t) => {
                      const on = (job.template ?? "notice") === t.value;
                      return (
                        <button key={t.value} type="button" onClick={() => set({ template: t.value })}
                          className={cx("rounded-xl border p-3 text-left transition", on ? "border-[#173B2E] bg-[#173B2E]/[0.04] ring-1 ring-[#173B2E]" : "border-black/10 hover:bg-black/[0.02]")}>
                          <div className="flex items-center justify-between text-sm font-bold text-[#132A20]">{t.label}{on && <Check className="h-4 w-4 text-[#173B2E]" />}</div>
                          <div className="mt-0.5 text-xs leading-snug text-[#132A20]/55">{t.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <span className="mr-1 text-sm font-semibold text-[#132A20]">Colour</span>
                    {POSTER_ACCENTS.map((c) => (
                      <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => set({ accent: c })}
                        className={cx("h-8 w-8 rounded-full ring-offset-2 transition hover:scale-110", job.accent === c && "ring-2 ring-[#F2C14E]")} style={{ background: c }} />
                    ))}
                  </div>
                  <div className="mt-5 grid grid-cols-2 gap-2">
                    <Button onClick={() => setExportOpen("png")} className="h-11 bg-[#173B2E] hover:bg-[#132A20]"><ImageIcon className="mr-1.5 h-4 w-4" />Image (PNG / JPG)</Button>
                    <Button onClick={() => setExportOpen("pdf")} variant="outline" className="h-11"><FileText className="mr-1.5 h-4 w-4" />PDF</Button>
                  </div>
                  <p className="mt-2 text-xs text-[#132A20]/50">Choose the size — WhatsApp, Instagram, A4 print or any width.</p>
                  {!biz?.business_name && <p className="mt-3 rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-800">Tip: add your company name, address and logo in Business settings — they appear at the top of every poster.</p>}
                </Panel>
                <div className="flex justify-start"><Button variant="ghost" onClick={() => setTab("form")}>← Application form</Button></div>
              </>
            )}
          </div>

          {/* ── Right: live preview ── */}
          <div className="lg:sticky lg:top-20 lg:self-start">
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/55"><Eye className="h-3.5 w-3.5" />{tab === "form" ? "Form preview" : "Poster preview"}</span>
              {tab !== "form" && <button onClick={() => setExportOpen("png")} className="flex items-center gap-1 text-xs font-semibold text-[#173B2E] hover:underline"><Download className="h-3.5 w-3.5" />Download</button>}
            </div>
            {tab === "form" ? (
              <div className="max-h-[calc(100vh-140px)] overflow-y-auto rounded-2xl border border-black/[0.06] bg-white shadow-sm">
                <div className="px-5 py-4 text-white" style={{ background: accent }}>
                  <div className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#F2C14E]">Apply for</div>
                  <div className="text-lg font-bold">{job.title || "Job title"}</div>
                </div>
                <div className="p-5"><ApplyForm preview fields={fields} questions={questions} accent={accent} companyName={company.name} /></div>
              </div>
            ) : (
              <PosterPreview html={poster.html} width={poster.width} height={poster.height} />
            )}
          </div>
        </div>
      </div>

      {exportOpen && <ExportPosterDialog open onOpenChange={(o) => !o && setExportOpen(null)} initialFormat={exportOpen}
        job={posterJob} company={company} template={job.template} accent={job.accent} />}
    </div>
  );
}