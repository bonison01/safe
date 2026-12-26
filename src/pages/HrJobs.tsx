// 📁 invoicenov2/src/pages/HrJobs.tsx
// HR → job openings. Summary tiles (open jobs, positions, applicants, new, follow-ups due), search,
// Open / Draft / Closed filter, and a card per job: colour strip, pay, deadline, applicants (new, follow-ups due),
// hired-vs-openings progress, application link (copy / open / WhatsApp), public job board on/off, and a menu (applicants, copy form link, download PNG / JPG / PDF, duplicate, close, delete).
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useHrLocations } from "@/hooks/useHrLocations";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import {
  BellRing, Briefcase, CalendarClock, Copy, Download, ExternalLink, Globe, Inbox, Link2, Loader2, Lock, MapPin, MessageCircle, MoreHorizontal, Plus, RotateCcw, Search, Sparkles, Trash2, Users, XCircle,
} from "lucide-react";
import { POSTER_TEMPLATES, companyHeader, jobRow, nextRefNo, salaryText, type JobPost } from "@/lib/jobPoster";
import { applyUrl, followUpState, niceDate, todayYmd, withFormLink } from "@/lib/hrApplicants";
import { careersUrl } from "@/lib/jobBoard";
import ExportPosterDialog from "@/components/hr/ExportPosterDialog";
import { EmptyState, PageHeader, Pill, StatTile, cx } from "@/components/hr/HrUi";

type Filter = "all" | "open" | "draft" | "closed";
type Counts = { total: number; fresh: number; due: number; hired: number };
const STATUS_PILL: Record<string, string> = {
  open: "border-emerald-200 bg-emerald-50 text-emerald-700", draft: "border-gray-200 bg-gray-100 text-gray-600", closed: "border-red-200 bg-red-50 text-red-600",
};

function deadline(j: JobPost) {
  if (!j.last_date) return null;
  const days = Math.round((new Date(`${j.last_date}T00:00:00`).getTime() - new Date(`${todayYmd()}T00:00:00`).getTime()) / 86_400_000);
  if (days < 0) return { text: `Closed for applications ${niceDate(j.last_date)}`, cls: "text-red-600" };
  if (days === 0) return { text: "Last day to apply today", cls: "text-amber-700 font-semibold" };
  return { text: `Apply by ${niceDate(j.last_date)} · ${days} day${days === 1 ? "" : "s"} left`, cls: days <= 3 ? "text-amber-700 font-semibold" : "text-[#132A20]/60" };
}

export default function HrJobs() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const activeOwnerId = useActiveOwnerId();
  const ownerId: string | undefined = (activeOwnerId as any) ?? user?.id;
  const perms = usePermissions();
  // "Create & edit jobs": new / edit / duplicate / close / delete, public job board switch. Without it: view only.
  const canEdit = perms.has("hr_jobs");
  // Store locations: filter, and people limited to some locations only change jobs there
  const locs = useHrLocations();
  const [locFilter, setLocFilter] = useState<string>("all");   // "all" | "__none" (company-wide) | a location

  const [jobs, setJobs] = useState<JobPost[]>([]);
  const [biz, setBiz] = useState<any>(null);
  const [apps, setApps] = useState<Record<string, Counts>>({});
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [toDelete, setToDelete] = useState<JobPost | null>(null);
  const [exporting, setExporting] = useState<{ job: JobPost; format: "png" | "pdf" } | null>(null);

  const load = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true);
    const [{ data, error }, { data: b }, { data: a }] = await Promise.all([
      (supabase as any).from("hr_jobs").select("*").eq("owner_id", ownerId).order("created_at", { ascending: false }).limit(500),
      (supabase as any).from("business_settings").select("*").eq("user_id", ownerId).maybeSingle(),
      (supabase as any).from("hr_applicants").select("job_id, status, follow_up_date").eq("owner_id", ownerId).limit(10000),
    ]);
    if (error) toast({ title: "Couldn't load jobs", description: /hr_jobs/.test(error.message) ? "Run supabase/hr_jobs.sql in Supabase first." : error.message, variant: "destructive" });
    setJobs((data ?? []) as JobPost[]);
    setBiz(b ?? null);
    const m: Record<string, Counts> = {};
    (a ?? []).forEach((r: any) => {
      const c = (m[r.job_id] ??= { total: 0, fresh: 0, due: 0, hired: 0 });
      c.total++;
      if (r.status === "new") c.fresh++;
      if (r.status === "hired") c.hired++;
      if (["today", "overdue"].includes(followUpState(r) ?? "")) c.due++;
    });
    setApps(m);
    setLoading(false);
  }, [ownerId]);
  useEffect(() => { if (perms.has("hr")) load(); }, [load, perms.loading]);

  const counts = useMemo(() => ({
    all: jobs.length, open: jobs.filter((j) => j.status === "open").length,
    draft: jobs.filter((j) => j.status === "draft").length, closed: jobs.filter((j) => j.status === "closed").length,
  }), [jobs]);
  const totals = useMemo(() => Object.values(apps).reduce((s, c) => ({ total: s.total + c.total, fresh: s.fresh + c.fresh, due: s.due + c.due, hired: s.hired + c.hired }), { total: 0, fresh: 0, due: 0, hired: 0 }), [apps]);
  const positions = jobs.filter((j) => j.status === "open").reduce((s, j) => s + (Number(j.openings) || 1), 0);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return jobs.filter((j) => (filter === "all" || j.status === filter)
      && (locFilter === "all" || (locFilter === "__none" ? !j.store_location : j.store_location === locFilter))
      && (!s || [j.title, j.department, j.location, j.ref_no, j.employment_type].some((v) => (v ?? "").toLowerCase().includes(s))));
  }, [jobs, q, filter, locFilter]);
  const company = useMemo(() => companyHeader(biz), [biz]);

  // Public job board on / off
  const setPublic = async (j: JobPost, on: boolean) => {
    setJobs((list) => list.map((x) => (x.id === j.id ? { ...x, list_publicly: on } : x)));
    const { error } = await (supabase as any).from("hr_jobs").update({ list_publicly: on }).eq("id", j.id);
    if (error) {
      setJobs((list) => list.map((x) => (x.id === j.id ? { ...x, list_publicly: !on } : x)));
      return toast({ title: "Couldn't update", description: /list_publicly/.test(error.message) ? "Run supabase/hr_job_board.sql in Supabase first." : error.message, variant: "destructive" });
    }
    const live = j.status === "open" && j.accept_applications !== false && (!j.last_date || j.last_date >= todayYmd());
    toast({ title: on ? "Now on the public job board" : "Removed from the job board", description: on && !live ? "It will show once the job is open and taking applications." : undefined });
  };
  const copyLink = (j: JobPost) => { navigator.clipboard.writeText(applyUrl(j.public_token)); toast({ title: "Application link copied", description: "Share it on WhatsApp, social media or your website." }); };

  const setStatus = async (j: JobPost, status: string) => {
    const { error } = await (supabase as any).from("hr_jobs").update({ status }).eq("id", j.id);
    if (error) return toast({ title: "Couldn't update", description: error.message, variant: "destructive" });
    setJobs((list) => list.map((x) => (x.id === j.id ? { ...x, status } : x)));
    toast({ title: status === "closed" ? "Job closed" : "Job reopened" });
  };
  const duplicate = async (j: JobPost) => {
    if (!ownerId || !user) return;
    const year = new Date().getFullYear();
    const n = jobs.filter((x) => (x.created_at ?? "").startsWith(String(year))).length;
    const { data, error } = await (supabase as any).from("hr_jobs")
      .insert({ ...jobRow({ ...j, title: `${j.title} (copy)`, status: "draft", ref_no: nextRefNo(n, year), last_date: null }), owner_id: ownerId, created_by: user.id })
      .select("id").single();
    if (error) return toast({ title: "Couldn't duplicate", description: error.message, variant: "destructive" });
    navigate(`/hr/${data.id}`);
  };
  const remove = async () => {
    const j = toDelete;
    setToDelete(null);
    if (!j) return;
    const { error } = await (supabase as any).from("hr_jobs").delete().eq("id", j.id);
    if (error) return toast({ title: "Couldn't delete", description: error.message, variant: "destructive" });
    setJobs((list) => list.filter((x) => x.id !== j.id));
    toast({ title: "Job deleted" });
  };

  if (!perms.loading && !perms.has("hr")) {
    return <div className="mx-auto max-w-lg px-4 py-20 text-center"><Lock className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-3 text-lg font-semibold">No access to HR</h1>
      <p className="text-sm text-muted-foreground">Ask the business owner to give you the “HR & hiring” permission.</p></div>;
  }

  return (
    <div className="min-h-full bg-[#FAF8F3]/60">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader icon={Briefcase} title="Job openings" subtitle={canEdit ? "Post jobs, share the application form and poster, and track applicants" : "View job openings, posters and applicants"}
          actions={<>
            {ownerId && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" className="h-10 bg-white"><Globe className="mr-1.5 h-4 w-4" />Careers page</Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem onClick={() => window.open(`/careers/${ownerId}`, "_blank")}><ExternalLink className="mr-2 h-4 w-4" />Open your careers page</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(careersUrl(ownerId)); toast({ title: "Careers page link copied" }); }}><Copy className="mr-2 h-4 w-4" />Copy link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => window.open("/jobs", "_blank")}><Briefcase className="mr-2 h-4 w-4" />Open the public job board</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canEdit && <Button onClick={() => navigate("/hr/new")} className="h-10 bg-[#173B2E] shadow-sm hover:bg-[#132A20]"><Plus className="mr-1.5 h-4 w-4" />New job opening</Button>}
          </>} />

        {jobs.length > 0 && (
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Open jobs" value={counts.open} hint={`${positions} position${positions === 1 ? "" : "s"} to fill`} icon={Briefcase} />
            <StatTile label="Applicants" value={totals.total} hint={`${totals.hired} hired`} icon={Users} />
            <StatTile label="New to review" value={totals.fresh} icon={Inbox} tone={totals.fresh ? "sky" : "default"} />
            <StatTile label="Follow-ups due" value={totals.due} icon={BellRing} tone={totals.due ? "amber" : "default"} hint={totals.due ? "Today or overdue" : "All caught up"} />
          </div>
        )}

        <div className="mb-5 flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, department, location, ref no." className="h-10 rounded-xl border-black/10 bg-white pl-10" />
          </div>
          {(locs.all.length > 0 || jobs.some((j) => j.store_location)) && (
            <Select value={locFilter} onValueChange={setLocFilter}>
              <SelectTrigger className="h-10 w-auto min-w-[170px] rounded-xl border-black/10 bg-white"><MapPin className="mr-1.5 h-4 w-4 text-[#132A20]/45" /><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All locations</SelectItem>
                {Array.from(new Set([...(locs.restricted ? locs.mine : locs.all), ...jobs.map((j) => j.store_location).filter(Boolean) as string[]])).map((l) => (
                  <SelectItem key={l} value={l}>{l} <span className="text-[#132A20]/40">· {jobs.filter((j) => j.store_location === l).length}</span></SelectItem>
                ))}
                <SelectItem value="__none">Company-wide <span className="text-[#132A20]/40">· {jobs.filter((j) => !j.store_location).length}</span></SelectItem>
              </SelectContent>
            </Select>
          )}
          <div className="flex rounded-xl border border-black/[0.08] bg-white p-1">
            {(["all", "open", "draft", "closed"] as Filter[]).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold capitalize transition", filter === f ? "bg-[#173B2E] text-white shadow-sm" : "text-[#132A20]/60 hover:text-[#132A20]")}>
                {f} <span className={filter === f ? "text-white/70" : "text-[#132A20]/40"}>{counts[f]}</span>
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="h-60 animate-pulse rounded-2xl bg-white" />)}</div>
        ) : shown.length === 0 ? (
          <EmptyState icon={Briefcase} title={jobs.length ? "No jobs match" : "Post your first job"}
            text={jobs.length ? "Try another search or filter." : "Fill a short form and get an application link, a ready-to-share poster and a list to track applicants."}
            action={!jobs.length && canEdit && <Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={() => navigate("/hr/new")}><Sparkles className="mr-1.5 h-4 w-4" />Create a job opening</Button>} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((j) => {
              const dl = j.status === "open" ? deadline(j) : null;
              const sal = salaryText(j);
              const c = apps[j.id!] ?? { total: 0, fresh: 0, due: 0, hired: 0 };
              const canEditJob = canEdit && locs.canJob(j.store_location, true);
              const openings = Number(j.openings) || 1;
              const accent = /^#[0-9a-f]{6}$/i.test(j.accent ?? "") ? j.accent! : "#173B2E";
              return (
                <article key={j.id} onClick={() => navigate(`/hr/${j.id}`)}
                  className="group flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:-translate-y-0.5 hover:shadow-lg">
                  <div className="h-1.5" style={{ background: accent }} />
                  <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-[17px] font-bold text-[#132A20] group-hover:text-[#173B2E]">{j.title}</h3>
                        <p className="truncate text-sm text-[#132A20]/55">{[j.department, j.employment_type].filter(Boolean).join(" · ") || "—"}</p>
                      {(locs.all.length > 0 || j.store_location) && (
                        <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-[#132A20]/[0.05] px-1.5 py-0.5 text-[11px] font-semibold text-[#132A20]/65">
                          <MapPin className="h-3 w-3" />{j.store_location || "All locations"}
                        </p>
                      )}
                      </div>
                      {j.list_publicly && <Pill className="border-sky-200 bg-sky-50 text-sky-700"><Globe className="h-3 w-3" />Public</Pill>}
                      <Pill className={cx("capitalize", STATUS_PILL[j.status ?? "open"])}>{j.status}</Pill>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon" className="-mr-2 -mt-1 h-8 w-8 rounded-lg"><MoreHorizontal className="h-4 w-4" /></Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenuItem onClick={() => navigate(`/hr/${j.id}/applicants`)}><Users className="mr-2 h-4 w-4" />Applicants</DropdownMenuItem>
                          {j.public_token && <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(applyUrl(j.public_token)); toast({ title: "Application form link copied" }); }}><Link2 className="mr-2 h-4 w-4" />Copy form link</DropdownMenuItem>}
                          <DropdownMenuItem onClick={() => setExporting({ job: j, format: "png" })}><Download className="mr-2 h-4 w-4" />Download poster…</DropdownMenuItem>
                          {canEditJob && <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => duplicate(j)}><Copy className="mr-2 h-4 w-4" />Duplicate</DropdownMenuItem>
                            {j.status === "closed"
                              ? <DropdownMenuItem onClick={() => setStatus(j, "open")}><RotateCcw className="mr-2 h-4 w-4" />Reopen</DropdownMenuItem>
                              : <DropdownMenuItem onClick={() => setStatus(j, "closed")}><XCircle className="mr-2 h-4 w-4" />Close job</DropdownMenuItem>}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => setToDelete(j)}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                          </>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    <div className="mt-4 space-y-1.5 text-sm text-[#132A20]/75">
                      {j.location && <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-[#132A20]/40" />{j.location}{j.work_mode && j.work_mode !== "On-site" ? ` · ${j.work_mode}` : ""}</p>}
                      {sal && <p className="flex items-center gap-2 font-semibold text-[#132A20]"><span className="w-4 text-center text-[#132A20]/40">₹</span>{sal.replace(/^₹/, "")}</p>}
                      {dl && <p className={cx("flex items-center gap-2", dl.cls)}><CalendarClock className="h-4 w-4 opacity-60" />{dl.text}</p>}
                    </div>

                    {/* Hired vs openings */}
                    <div className="mt-4">
                      <div className="mb-1 flex justify-between text-xs text-[#132A20]/55"><span>{c.hired} of {openings} hired</span>{c.hired >= openings && <span className="font-semibold text-emerald-700">Filled ✓</span>}</div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.06]"><div className="h-full rounded-full transition-all" style={{ width: `${Math.min(100, (c.hired / openings) * 100)}%`, background: accent }} /></div>
                    </div>

                    <button onClick={(e) => { e.stopPropagation(); navigate(`/hr/${j.id}/applicants`); }}
                      className="mt-4 flex w-full items-center gap-2 rounded-xl bg-[#FAF8F3] px-3.5 py-2.5 text-left text-sm transition hover:bg-[#F2EEE3]">
                      <Users className="h-4 w-4 text-[#173B2E]" />
                      <span className="flex-1 font-semibold text-[#132A20]">{c.total} applicant{c.total === 1 ? "" : "s"}</span>
                      {c.fresh ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-bold text-sky-700">{c.fresh} new</span> : null}
                      {c.due ? <span className="flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800"><BellRing className="h-3 w-3" />{c.due}</span> : null}
                    </button>
                    {/* Application link + public job board */}
                    <div className="mt-3 space-y-2" onClick={(e) => e.stopPropagation()}>
                      {j.public_token && (
                        <div className="flex items-center gap-1 rounded-xl border border-black/[0.07] p-1">
                          <button onClick={() => copyLink(j)} title={applyUrl(j.public_token)}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-semibold text-[#173B2E] transition hover:bg-[#173B2E]/[0.05]">
                            <Link2 className="h-4 w-4 shrink-0" /><span className="truncate">Copy application link</span>
                          </button>
                          <button onClick={() => window.open(applyUrl(j.public_token), "_blank")} title="Open the form" aria-label="Open the application form"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#132A20]/55 transition hover:bg-black/[0.04] hover:text-[#132A20]"><ExternalLink className="h-4 w-4" /></button>
                          <button onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`We're hiring: ${j.title}${j.location ? ` (${j.location})` : ""}. Apply here: ${applyUrl(j.public_token)}`)}`, "_blank")}
                            title="Share on WhatsApp" aria-label="Share on WhatsApp"
                            className="flex h-8 w-8 items-center justify-center rounded-lg text-green-700 transition hover:bg-green-50"><MessageCircle className="h-4 w-4" /></button>
                        </div>
                      )}
                      <label className={cx("flex items-center gap-2.5 rounded-xl px-3 py-2 transition", canEditJob && "cursor-pointer", j.list_publicly ? "bg-sky-50" : cx("bg-[#FAF8F3]", canEditJob && "hover:bg-[#F2EEE3]"))}>
                        <Globe className={cx("h-4 w-4 shrink-0", j.list_publicly ? "text-sky-700" : "text-[#132A20]/40")} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-[#132A20]">Public job board</span>
                          <span className="block truncate text-xs text-[#132A20]/50">{j.list_publicly ? (j.status === "open" ? "Anyone can find this job" : `Hidden while ${j.status}`) : "Only people with the link"}</span>
                        </span>
                        <Switch checked={j.list_publicly === true} disabled={!canEditJob} onCheckedChange={(v) => setPublic(j, v)} aria-label="Show on the public job board" />
                      </label>
                    </div>

                    <div className="mt-auto flex items-center justify-between pt-3 text-xs text-[#132A20]/40">
                      <span>{j.ref_no || ""}</span><span>{POSTER_TEMPLATES.find((t) => t.value === j.template)?.label ?? "Formal notice"}</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {exporting && <ExportPosterDialog open onOpenChange={(o) => !o && setExporting(null)} initialFormat={exporting.format}
        job={withFormLink(exporting.job)} company={company} template={exporting.job.template} accent={exporting.job.accent} />}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{toDelete?.title}”?</AlertDialogTitle>
            <AlertDialogDescription>This removes the job, its application form and all its applicants for everyone in the company. Posters you already downloaded are not affected.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={remove}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}