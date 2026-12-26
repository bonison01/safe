// 📁 invoicenov2/src/pages/HrApplicants.tsx
// HR → one job's applicants (/hr/:id/applicants).
//   • Header: the job at a glance (status, location, openings, deadline) + form link / export / add.
//   • Summary: applicants, new to review, interviews, hired of openings, follow-ups due.
//   • Two views: List (select many → change status / priority / export / delete) and Board (drag cards between stages).
//   • Stage tabs, search, quick filters (priority, follow-ups due, has resume), sorting.
//   • Applicant panel: stage tracker, prev / next to review quickly, call / WhatsApp / email with ready messages,
//     Profile (details, answers, resume), Follow-up & interview, Activity (notes + automatic history).
//   • ?applicant=<id> opens that applicant straight away (used by the new-applicant bell in the top bar).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useHrLocations } from "@/hooks/useHrLocations";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "@/hooks/use-toast";
import {
  ArrowLeft, BellRing, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, FileText, Inbox, Kanban,
  Linkedin, Link2, List, Loader2, Lock, Mail, MapPin, MessageCircle, MoreHorizontal, Phone, Plus, Search, Star, Trash2, Trophy, UserPlus, Users, X,
} from "lucide-react";
import {
  APPLICANT_STATUSES, NOTE_KINDS, NOTICE_PERIODS, RESUME_ACCEPT, SOURCES, applicantsCsv, applyUrl, followUpState, fmtSize, inr, isActive,
  mailLink, niceDate, niceDateTime, resumeLink, resumeProblem, statusInfo, telLink, todayYmd, uploadResume, waLink,
  type Applicant, type ApplicantNote, type ApplicantStatus,
} from "@/lib/hrApplicants";
import type { JobPost } from "@/lib/jobPoster";
import { Avatar, EmptyState, Pill, StatTile, cx } from "@/components/hr/HrUi";

type Sort = "newest" | "oldest" | "rating" | "experience" | "follow_up" | "name";
type StageFilter = "all" | ApplicantStatus;
type View = "list" | "board";
type Patch = (a: Applicant, p: Partial<Applicant>, quiet?: boolean) => Promise<boolean>;

/** The main path a candidate moves along (the stage tracker); the rest are side exits */
const PIPELINE: ApplicantStatus[] = ["new", "screening", "shortlisted", "interview", "offered", "hired"];
const EXITS: ApplicantStatus[] = ["on_hold", "rejected", "withdrawn"];
const VIEW_KEY = "hr-applicants-view";

// ── Helpers ──────────────────────────────────────────────────────────────────
function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return niceDate(iso);
}
/** "20 Nov" this year, "20 Nov 2025" otherwise */
const shortDate = (ymd: string) => {
  const d = new Date(`${ymd.slice(0, 10)}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
};
const ymdPlus = (days: number) => { const t = new Date(); t.setDate(t.getDate() + days); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const toLocalInput = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const brief = (a: Applicant) => [
  a.experience_years != null ? (Number(a.experience_years) === 0 ? "Fresher" : `${a.experience_years} yr${Number(a.experience_years) === 1 ? "" : "s"}`) : null,
  a.expected_salary ? `${inr(a.expected_salary)} expected` : null,
  a.notice_period ? (a.notice_period === "Immediate" ? "Can join now" : `${a.notice_period} notice`) : null,
].filter(Boolean).join(" · ");
const subtitle = (a: Applicant) => [[a.current_title, a.current_company].filter(Boolean).join(" @ "), a.location].filter(Boolean).join(" · ");

/** Ready-made messages for WhatsApp / email */
function templates(a: Applicant, job: JobPost, company: string) {
  const first = a.full_name.trim().split(/\s+/)[0];
  const when = a.interview_at ? new Date(a.interview_at).toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "[day & time]";
  return [
    { key: "hello", label: "Say hello", subject: `Your application for ${job.title}`, body: `Hi ${first}, this is ${company} regarding your application for ${job.title}. Is this a good time to talk?` },
    { key: "shortlisted", label: "You're shortlisted", subject: `Shortlisted — ${job.title}`, body: `Hi ${first}, good news! You've been shortlisted for ${job.title} at ${company}. We'll be in touch about the next step soon.` },
    { key: "interview", label: "Interview invite", subject: `Interview — ${job.title}`, body: `Hi ${first}, we'd like to invite you for an interview for ${job.title} at ${company} on ${when}${job.location ? ` at our ${job.location} office` : ""}. Please reply to confirm.` },
    { key: "documents", label: "Ask for documents", subject: `Documents needed — ${job.title}`, body: `Hi ${first}, to move ahead with your application for ${job.title}, please share your updated resume, ID proof and recent photo.` },
    { key: "offer", label: "Offer", subject: `Offer — ${job.title}`, body: `Hi ${first}, congratulations! ${company} is happy to offer you the role of ${job.title}. We'll share the details shortly.` },
    { key: "regret", label: "Not selected", subject: `Your application for ${job.title}`, body: `Hi ${first}, thank you for applying for ${job.title} at ${company}. After careful review we won't be moving ahead this time. We wish you all the best.` },
  ];
}

// ── Small pieces ─────────────────────────────────────────────────────────────
function Stars({ value, onChange, size = 16 }: { value: number | null; onChange?: (n: number | null) => void; size?: number }) {
  return (
    <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" disabled={!onChange} aria-label={`${n} star${n > 1 ? "s" : ""}`}
          onClick={() => onChange?.(value === n ? null : n)} className="p-0.5 transition hover:scale-110 disabled:cursor-default disabled:hover:scale-100">
          <Star style={{ width: size, height: size }} className={(value ?? 0) >= n ? "fill-[#F2C14E] text-[#F2C14E]" : "text-black/15"} />
        </button>
      ))}
    </div>
  );
}

/** Status badge that opens a menu to change the stage */
function StatusMenu({ a, onPatch, align = "start", readOnly }: { a: Applicant; onPatch: Patch; align?: "start" | "end"; readOnly?: boolean }) {
  const i = statusInfo(a.status);
  if (readOnly) return <span className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold", i.cls)}><span className={cx("h-1.5 w-1.5 rounded-full", i.dot)} />{i.label}</span>;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
        <button className={cx("inline-flex items-center gap-1.5 rounded-full border py-1 pl-2.5 pr-1.5 text-xs font-semibold transition hover:brightness-95", i.cls)}>
          <span className={cx("h-1.5 w-1.5 rounded-full", i.dot)} />{i.label}<ChevronDown className="h-3 w-3 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-44" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel className="text-xs text-muted-foreground">Move to</DropdownMenuLabel>
        {APPLICANT_STATUSES.map((s, n) => (
          <div key={s.value}>
            {n === PIPELINE.length && <DropdownMenuSeparator />}
            <DropdownMenuItem onClick={() => a.status !== s.value && onPatch(a, { status: s.value }, true)}>
              <span className={cx("mr-2 h-2 w-2 rounded-full", s.dot)} />{s.label}{a.status === s.value && <Check className="ml-auto h-4 w-4" />}
            </DropdownMenuItem>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FollowUp({ a, compact }: { a: Applicant; compact?: boolean }) {
  const st = followUpState(a);
  if (!st) return compact ? null : <span className="text-xs text-black/25">—</span>;
  const cls = st === "overdue" ? "bg-red-50 text-red-700" : st === "today" ? "bg-amber-50 text-amber-800" : "bg-black/[0.04] text-[#132A20]/70";
  return (
    <span title={a.follow_up_note ?? undefined} className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold", cls)}>
      <BellRing className="h-3 w-3 shrink-0" /><span className="whitespace-nowrap">{st === "today" ? "Today" : st === "overdue" ? `Overdue · ${shortDate(a.follow_up_date!)}` : shortDate(a.follow_up_date!)}</span>
    </span>
  );
}

function ContactButtons({ a, onLog }: { a: Applicant; onLog: (kind: "call" | "email" | "whatsapp", href: string) => void }) {
  const btn = "flex h-8 w-8 items-center justify-center rounded-lg text-[#132A20]/55 transition hover:bg-white hover:text-[#173B2E] hover:shadow-sm";
  return (
    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
      {a.phone && <button className={btn} title={`Call ${a.phone}`} onClick={() => onLog("call", telLink(a.phone))}><Phone className="h-4 w-4" /></button>}
      {a.phone && <button className={cx(btn, "hover:text-green-700")} title="WhatsApp" onClick={() => onLog("whatsapp", waLink(a.phone))}><MessageCircle className="h-4 w-4" /></button>}
      {a.email && <button className={btn} title={`Email ${a.email}`} onClick={() => onLog("email", mailLink(a.email))}><Mail className="h-4 w-4" /></button>}
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────────
export default function HrApplicants() {
  const { id: jobId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const activeOwnerId = useActiveOwnerId();
  const ownerId: string | undefined = (activeOwnerId as any) ?? user?.id;
  const perms = usePermissions();
  // "Manage applicants": change stage, priority, rating, follow-ups, interviews, notes; add / delete. Without it: view only.
  // …and only for jobs at a location they may work with (company-wide jobs are view-only for location-limited people)
  const locs = useHrLocations();
  const [jobLoc, setJobLoc] = useState<string | null>(null);
  const canManage = perms.has("hr_applicants") && locs.canJob(jobLoc, true);

  const [job, setJob] = useState<JobPost | null>(null);
  const [company, setCompany] = useState("our company");
  const [list, setList] = useState<Applicant[]>([]);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === "board" ? "board" : "list"));
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<StageFilter>("all");
  const [onlyPriority, setOnlyPriority] = useState(false);
  const [onlyDue, setOnlyDue] = useState(false);
  const [onlyResume, setOnlyResume] = useState(false);
  const [sort, setSort] = useState<Sort>("newest");
  const [openId, setOpenId] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [addOpen, setAddOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<ApplicantStatus | null>(null);
  const dragRef = useRef<string | null>(null); // read during the drag (state can lag behind a quick drag)

  useEffect(() => { try { localStorage.setItem(VIEW_KEY, view); } catch { /* fine */ } }, [view]);

  const load = useCallback(async () => {
    if (!jobId) return;
    const [{ data: j }, { data: a, error }] = await Promise.all([
      (supabase as any).from("hr_jobs").select("*").eq("id", jobId).maybeSingle(),
      (supabase as any).from("hr_applicants").select("*").eq("job_id", jobId).order("created_at", { ascending: false }).limit(2000),
    ]);
    if (!j) { toast({ title: "Job not found", variant: "destructive" }); navigate("/hr"); return; }
    if (error) toast({ title: "Couldn't load applicants", description: /hr_applicants/.test(error.message) ? "Run supabase/hr_applicants.sql in Supabase first." : error.message, variant: "destructive" });
    setJob(j as JobPost);
    setJobLoc((j as JobPost).store_location ?? null);
    setList((a ?? []) as Applicant[]);
    setLoading(false);
    const { data: b } = await (supabase as any).from("business_settings").select("business_name").eq("user_id", (j as any).owner_id).maybeSingle();
    if (b?.business_name) setCompany(b.business_name);
  }, [jobId]);
  useEffect(() => { if (perms.has("hr")) load(); }, [load, perms.loading]);

  // Opened from the new-applicant bell (?applicant=<id>): show that person, then tidy the address
  const wantApplicant = searchParams.get("applicant");
  useEffect(() => {
    if (!wantApplicant || loading) return;
    if (list.some((x) => x.id === wantApplicant)) { setStage("all"); setOpenId(wantApplicant); }
    else toast({ title: "Applicant not found", description: "They may have been removed.", variant: "destructive" });
    const next = new URLSearchParams(searchParams);
    next.delete("applicant");
    setSearchParams(next, { replace: true });
  }, [wantApplicant, loading, list]);

  const patch: Patch = useCallback(async (a, p, quiet = false) => {
    setList((l) => l.map((x) => (x.id === a.id ? { ...x, ...p } : x)));
    const { error } = await (supabase as any).from("hr_applicants").update(p).eq("id", a.id);
    if (error) {
      setList((l) => l.map((x) => (x.id === a.id ? a : x)));
      toast({ title: "Couldn't save", description: error.message, variant: "destructive" });
      return false;
    }
    if (p.status && p.status !== a.status) toast({ title: `${a.full_name.split(" ")[0]} → ${statusInfo(p.status).label}` });
    else if (!quiet) toast({ title: "Saved" });
    return true;
  }, []);

  // Contacting someone logs it and marks them as contacted
  const contact = useCallback(async (a: Applicant, kind: "call" | "email" | "whatsapp", href: string, body?: string) => {
    window.open(href, kind === "call" ? "_self" : "_blank");
    if (!canManage) return;  // view-only: contact them, but nothing is written
    const label = body ? `${kind === "email" ? "Emailed" : "WhatsApp"}: “${body.length > 90 ? `${body.slice(0, 90)}…` : body}”`
      : kind === "call" ? `Called ${a.phone}` : kind === "email" ? `Emailed ${a.email}` : `WhatsApp to ${a.phone}`;
    setList((l) => l.map((x) => (x.id === a.id ? { ...x, last_contacted_at: new Date().toISOString() } : x)));
    await (supabase as any).from("hr_applicants").update({ last_contacted_at: new Date().toISOString() }).eq("id", a.id);
    await (supabase as any).from("hr_applicant_notes").insert({ applicant_id: a.id, kind, body: label, author_id: user?.id });
  }, [user?.id, canManage]);

  // ── Derived ──
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: list.length };
    APPLICANT_STATUSES.forEach((s) => { c[s.value] = list.filter((a) => a.status === s.value).length; });
    return c;
  }, [list]);
  const dueCount = list.filter((a) => ["today", "overdue"].includes(followUpState(a) ?? "")).length;
  const priorityCount = list.filter((a) => a.priority).length;
  const resumeCount = list.filter((a) => a.resume_path).length;
  const last7 = list.filter((a) => Date.now() - new Date(a.created_at).getTime() < 7 * 86400000).length;

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    const out = list.filter((a) =>
      (!onlyPriority || a.priority) && (!onlyResume || a.resume_path)
      && (!onlyDue || ["today", "overdue"].includes(followUpState(a) ?? ""))
      && (!s || [a.full_name, a.email, a.phone, a.location, a.current_title, a.current_company, ...(a.answers ?? []).map((x) => x.a)]
        .some((v) => (v ?? "").toLowerCase().includes(s))));
    const by: Record<Sort, (x: Applicant, y: Applicant) => number> = {
      newest: (x, y) => y.created_at.localeCompare(x.created_at),
      oldest: (x, y) => x.created_at.localeCompare(y.created_at),
      rating: (x, y) => (y.rating ?? 0) - (x.rating ?? 0) || y.created_at.localeCompare(x.created_at),
      experience: (x, y) => (Number(y.experience_years) || 0) - (Number(x.experience_years) || 0),
      follow_up: (x, y) => (x.follow_up_date ?? "9999").localeCompare(y.follow_up_date ?? "9999"),
      name: (x, y) => x.full_name.localeCompare(y.full_name),
    };
    return out.sort((x, y) => Number(y.priority) - Number(x.priority) || by[sort](x, y));
  }, [list, q, onlyPriority, onlyDue, onlyResume, sort]);
  const shown = useMemo(() => (stage === "all" ? filtered : filtered.filter((a) => a.status === stage)), [filtered, stage]);

  const open = list.find((a) => a.id === openId) ?? null;
  const openIndex = open ? shown.findIndex((a) => a.id === open.id) : -1;
  const link = applyUrl(job?.public_token);
  const pickedList = shown.filter((a) => picked.has(a.id));
  const allPicked = shown.length > 0 && pickedList.length === shown.length;
  const anyFilter = !!q || onlyPriority || onlyDue || onlyResume;

  // ── Bulk ──
  const bulk = async (p: Partial<Applicant>, label: string) => {
    const ids = pickedList.map((a) => a.id);
    if (!ids.length) return;
    setList((l) => l.map((x) => (ids.includes(x.id) ? { ...x, ...p } : x)));
    const { error } = await (supabase as any).from("hr_applicants").update(p).in("id", ids);
    if (error) { toast({ title: "Couldn't update", description: error.message, variant: "destructive" }); load(); return; }
    toast({ title: `${ids.length} applicant${ids.length === 1 ? "" : "s"} ${label}` });
    setPicked(new Set());
  };
  const bulkDelete = async () => {
    setConfirmBulkDelete(false);
    const rows = pickedList;
    const paths = rows.map((a) => a.resume_path).filter(Boolean) as string[];
    if (paths.length) await supabase.storage.from("hr-resumes").remove(paths).catch(() => null);
    const { error } = await (supabase as any).from("hr_applicants").delete().in("id", rows.map((a) => a.id));
    if (error) return toast({ title: "Couldn't delete", description: error.message, variant: "destructive" });
    setList((l) => l.filter((x) => !picked.has(x.id)));
    setPicked(new Set());
    toast({ title: `${rows.length} deleted` });
  };
  const togglePick = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });

  if (!perms.loading && !perms.has("hr")) {
    return <div className="mx-auto max-w-lg px-4 py-20 text-center"><Lock className="mx-auto h-10 w-10 text-muted-foreground" /><h1 className="mt-3 text-lg font-semibold">No access to HR</h1></div>;
  }
  if (loading || !job) return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]" /></div>;

  const daysLeft = job.last_date ? Math.round((new Date(`${job.last_date}T00:00:00`).getTime() - new Date(`${todayYmd()}T00:00:00`).getTime()) / 86400000) : null;
  const openings = Number(job.openings) || 1;
  const STAGE_TABS: { value: StageFilter; label: string }[] = [{ value: "all", label: "All" }, ...APPLICANT_STATUSES.map((s) => ({ value: s.value, label: s.label }))];

  return (
    <div className="min-h-full bg-[#FAF8F3]/60">
      <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">

        {/* ── Header ── */}
        <div className="mb-6 flex flex-wrap items-start gap-4">
          <Button variant="ghost" size="icon" className="mt-1 rounded-xl" onClick={() => navigate(`/hr/${job.id}`)} aria-label="Back to job"><ArrowLeft className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold uppercase tracking-[0.14em] text-[#132A20]/45">Applicants</div>
            <h1 className="truncate text-2xl font-bold tracking-tight text-[#132A20]">{job.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[#132A20]/60">
              <Pill className={job.status === "open" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : job.status === "closed" ? "border-red-200 bg-red-50 text-red-600" : "border-gray-200 bg-gray-100 text-gray-600"}>
                <span className="capitalize">{job.status}</span>
              </Pill>
              {job.location && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{job.location}</span>}
              <span className="flex items-center gap-1"><Users className="h-3.5 w-3.5" />{openings} opening{openings === 1 ? "" : "s"}</span>
              {daysLeft != null && <span className={cx("flex items-center gap-1", daysLeft < 0 ? "text-red-600" : daysLeft <= 3 && "font-semibold text-amber-700")}>
                <CalendarClock className="h-3.5 w-3.5" />{daysLeft < 0 ? `Closed ${niceDate(job.last_date)}` : daysLeft === 0 ? "Last day today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"} left to apply`}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {link && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" className="bg-white"><Link2 className="mr-1.5 h-4 w-4" />Form link<ChevronDown className="ml-1 h-3.5 w-3.5 opacity-60" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(link); toast({ title: "Form link copied" }); }}><Copy className="mr-2 h-4 w-4" />Copy link</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => window.open(link, "_blank")}><ExternalLink className="mr-2 h-4 w-4" />Open the form</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`We're hiring: ${job.title}. Apply here: ${link}`)}`, "_blank")}><MessageCircle className="mr-2 h-4 w-4" />Share on WhatsApp</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <Button variant="outline" className="bg-white" disabled={!list.length} onClick={() => applicantsCsv(shown, job.title)}><Download className="mr-1.5 h-4 w-4" />Export</Button>
            {canManage
              ? <Button className="bg-[#173B2E] shadow-sm hover:bg-[#132A20]" onClick={() => setAddOpen(true)}><UserPlus className="mr-1.5 h-4 w-4" />Add applicant</Button>
              : <Pill className="border-gray-200 bg-gray-100 py-1.5 text-gray-600"><Lock className="h-3 w-3" />View only</Pill>}
          </div>
        </div>

        {/* ── Summary ── */}
        <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="Applicants" value={list.length} icon={Users} hint={last7 ? `+${last7} this week` : "None this week"} />
          <StatTile label="New to review" value={counts.new ?? 0} icon={Inbox} tone={counts.new ? "sky" : "default"} onClick={() => setStage("new")} active={stage === "new"} hint={counts.new ? "Tap to review" : "All reviewed"} />
          <StatTile label="Follow-ups due" value={dueCount} icon={BellRing} tone={dueCount ? "amber" : "default"} onClick={() => setOnlyDue((v) => !v)} active={onlyDue} hint={dueCount ? "Today or overdue" : "All caught up"} />
          <StatTile label="Hired" value={<span>{counts.hired ?? 0}<span className="text-base font-semibold opacity-50"> / {openings}</span></span>} icon={Trophy} tone={(counts.hired ?? 0) >= openings ? "green" : "default"}
            hint={<div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[0.07]"><div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(100, ((counts.hired ?? 0) / openings) * 100)}%` }} /></div>} />
        </div>

        {/* ── Toolbar ── */}
        <div className="rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          {view === "list" && (
            <div className="flex gap-1 overflow-x-auto border-b border-black/[0.05] px-3 pt-2">
              {STAGE_TABS.map((t) => {
                const n = t.value === "all" ? filtered.length : filtered.filter((a) => a.status === t.value).length;
                const on = stage === t.value;
                return (
                  <button key={t.value} onClick={() => setStage(t.value)}
                    className={cx("relative flex shrink-0 items-center gap-1.5 px-3 pb-2.5 pt-1.5 text-sm font-semibold transition",
                      on ? "text-[#132A20]" : "text-[#132A20]/45 hover:text-[#132A20]/80", !n && !on && "opacity-50")}>
                    {t.value !== "all" && <span className={cx("h-1.5 w-1.5 rounded-full", statusInfo(t.value).dot)} />}
                    {t.label}
                    <span className={cx("rounded-full px-1.5 text-[11px] tabular-nums", on ? "bg-[#173B2E] text-white" : "bg-black/[0.05]")}>{n}</span>
                    {on && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#173B2E]" />}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 p-3">
            <div className="relative min-w-[220px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/35" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email, place, company, answers…" className="h-9 rounded-lg border-black/10 pl-9" />
              {q && <button onClick={() => setQ("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#132A20]/40 hover:text-[#132A20]" aria-label="Clear search"><X className="h-4 w-4" /></button>}
            </div>
            {[
              { on: onlyPriority, set: setOnlyPriority, icon: Star, label: "Priority", n: priorityCount, cls: "border-[#F2C14E] bg-[#F2C14E]/15 text-[#132A20]" },
              { on: onlyDue, set: setOnlyDue, icon: BellRing, label: "Follow-ups due", n: dueCount, cls: "border-amber-300 bg-amber-50 text-amber-800" },
              { on: onlyResume, set: setOnlyResume, icon: FileText, label: "Has resume", n: resumeCount, cls: "border-sky-300 bg-sky-50 text-sky-800" },
            ].map((f) => (
              <button key={f.label} onClick={() => f.set((v: boolean) => !v)}
                className={cx("flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium transition", f.on ? f.cls : "border-black/10 text-[#132A20]/70 hover:bg-black/[0.02]")}>
                <f.icon className={cx("h-3.5 w-3.5", f.on && f.label === "Priority" && "fill-[#F2C14E] text-[#F2C14E]")} />{f.label}<span className="text-xs opacity-60">{f.n}</span>
              </button>
            ))}
            <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
              <SelectTrigger className="h-9 w-[150px] rounded-lg border-black/10"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest first</SelectItem><SelectItem value="oldest">Oldest first</SelectItem>
                <SelectItem value="rating">Top rated</SelectItem><SelectItem value="experience">Most experience</SelectItem>
                <SelectItem value="follow_up">Follow-up date</SelectItem><SelectItem value="name">Name A–Z</SelectItem>
              </SelectContent>
            </Select>
            <div className="flex rounded-lg border border-black/10 p-0.5">
              {([["list", List, "List"], ["board", Kanban, "Board"]] as const).map(([v, I, l]) => (
                <button key={v} onClick={() => { setView(v); setPicked(new Set()); }} title={`${l} view`}
                  className={cx("flex h-8 items-center gap-1.5 rounded-md px-2.5 text-sm font-semibold transition", view === v ? "bg-[#173B2E] text-white" : "text-[#132A20]/55 hover:text-[#132A20]")}>
                  <I className="h-4 w-4" /><span className="hidden sm:inline">{l}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Bulk bar */}
          {view === "list" && pickedList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.05] bg-[#173B2E] px-4 py-2.5 text-white">
              <span className="mr-2 text-sm font-semibold">{pickedList.length} selected</span>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button size="sm" variant="secondary" className="h-8">Move to<ChevronDown className="ml-1 h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
                <DropdownMenuContent>{APPLICANT_STATUSES.map((s) => <DropdownMenuItem key={s.value} onClick={() => bulk({ status: s.value }, `moved to ${s.label}`)}><span className={cx("mr-2 h-2 w-2 rounded-full", s.dot)} />{s.label}</DropdownMenuItem>)}</DropdownMenuContent>
              </DropdownMenu>
              <Button size="sm" variant="secondary" className="h-8" onClick={() => bulk({ priority: true }, "marked priority")}><Star className="mr-1 h-3.5 w-3.5" />Priority</Button>
              <Button size="sm" variant="secondary" className="h-8" onClick={() => applicantsCsv(pickedList, job.title)}><Download className="mr-1 h-3.5 w-3.5" />Export</Button>
              <Button size="sm" variant="secondary" className="h-8 text-red-700" onClick={() => setConfirmBulkDelete(true)}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete</Button>
              <button className="ml-auto text-sm text-white/70 hover:text-white" onClick={() => setPicked(new Set())}>Clear</button>
            </div>
          )}

          {/* ── Body ── */}
          {list.length === 0 ? (
            <div className="p-4"><EmptyState icon={Users} title="No applicants yet" text="Share the application form link — new applications show up here the moment they're sent."
              action={link && <Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={() => { navigator.clipboard.writeText(link); toast({ title: "Form link copied" }); }}><Copy className="mr-1.5 h-4 w-4" />Copy form link</Button>} /></div>
          ) : view === "list" ? (
            shown.length === 0 ? (
              <div className="px-6 py-14 text-center text-sm text-[#132A20]/55">
                No one matches{stage !== "all" ? ` in ${statusInfo(stage).label}` : ""}.
                {(anyFilter || stage !== "all") && <button className="ml-1 font-semibold text-[#173B2E] underline-offset-2 hover:underline" onClick={() => { setQ(""); setOnlyDue(false); setOnlyPriority(false); setOnlyResume(false); setStage("all"); }}>Clear filters</button>}
              </div>
            ) : (
              <div>
                <div className="hidden grid-cols-[36px_minmax(0,2.4fr)_minmax(0,1.6fr)_130px_110px_150px_92px] items-center gap-3 border-b border-black/[0.05] bg-[#FAF8F3]/70 px-4 py-2 text-[11px] font-bold uppercase tracking-[0.08em] text-[#132A20]/45 lg:grid">
                  {canManage && <Checkbox checked={allPicked} onCheckedChange={(v) => setPicked(v ? new Set(shown.map((a) => a.id)) : new Set())} aria-label="Select all" />}
                  <span>Applicant</span><span>Experience & pay</span><span>Stage</span><span>Rating</span><span>Follow-up</span><span className="text-right">Applied</span>
                </div>
                <ul className="divide-y divide-black/[0.05]">
                  {shown.map((a) => (
                    <li key={a.id} onClick={() => setOpenId(a.id)}
                      className={cx("group grid cursor-pointer grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition hover:bg-[#FAF8F3] lg:grid-cols-[36px_minmax(0,2.4fr)_minmax(0,1.6fr)_130px_110px_150px_92px]",
                        picked.has(a.id) && "bg-[#173B2E]/[0.04]", a.priority && "shadow-[inset_3px_0_0_#F2C14E]")}>
                      <div onClick={(e) => e.stopPropagation()}>{canManage && <Checkbox checked={picked.has(a.id)} onCheckedChange={() => togglePick(a.id)} aria-label={`Select ${a.full_name}`} />}</div>
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={a.full_name} size={38} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-[#132A20]">{a.full_name}</span>
                            <button onClick={(e) => { e.stopPropagation(); patch(a, { priority: !a.priority }, true); }} aria-label={a.priority ? "Remove priority" : "Mark priority"}
                              className={cx("shrink-0 transition", a.priority ? "" : "opacity-0 group-hover:opacity-100")}>
                              <Star className={cx("h-3.5 w-3.5", a.priority ? "fill-[#F2C14E] text-[#F2C14E]" : "text-black/25 hover:text-black/50")} />
                            </button>
                            {a.resume_path && <FileText className="h-3.5 w-3.5 shrink-0 text-[#132A20]/30" aria-label="Has resume" />}
                            {a.status === "new" && Date.now() - new Date(a.created_at).getTime() < 2 * 86400000 && <span className="shrink-0 rounded bg-sky-500 px-1 text-[10px] font-bold uppercase text-white">New</span>}
                          </div>
                          <div className="truncate text-xs text-[#132A20]/55">{subtitle(a) || a.phone || a.email}</div>
                        </div>
                        <div className="ml-auto hidden xl:block"><div className="opacity-0 transition group-hover:opacity-100"><ContactButtons a={a} onLog={(k, h) => contact(a, k, h)} /></div></div>
                      </div>
                      <div className="hidden min-w-0 text-sm text-[#132A20]/75 lg:block"><span className="line-clamp-2">{brief(a) || <span className="text-black/25">—</span>}</span></div>
                      <div className="lg:block"><StatusMenu a={a} onPatch={patch} readOnly={!canManage} /></div>
                      <div className="hidden lg:block"><Stars value={a.rating} onChange={canManage ? (n) => patch(a, { rating: n }, true) : undefined} size={14} /></div>
                      <div className="hidden lg:block"><FollowUp a={a} /></div>
                      <div className="hidden text-right text-xs text-[#132A20]/50 lg:block" title={niceDateTime(a.created_at)}>{ago(a.created_at)}</div>
                    </li>
                  ))}
                </ul>
              </div>
            )
          ) : (
            /* ── Board ── */
            <div className="flex gap-3 overflow-x-auto p-3">
              {APPLICANT_STATUSES.map((s) => {
                const cards = filtered.filter((a) => a.status === s.value);
                const exit = EXITS.includes(s.value);
                return (
                  <div key={s.value}
                    onDragOver={(e) => { if (!canManage) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (dropOn !== s.value) setDropOn(s.value); }}
                    onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn((d) => (d === s.value ? null : d)); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = dragRef.current ?? e.dataTransfer.getData("text/plain");
                      const a = list.find((x) => x.id === id);
                      dragRef.current = null; setDropOn(null); setDragId(null);
                      if (canManage && a && a.status !== s.value) patch(a, { status: s.value }, true);
                    }}
                    className={cx("flex w-[260px] shrink-0 flex-col rounded-xl transition", exit ? "bg-black/[0.025]" : "bg-[#FAF8F3]", dropOn === s.value && "ring-2 ring-[#173B2E] ring-offset-1")}>
                    <div className="flex items-center gap-2 px-3 pb-2 pt-3">
                      <span className={cx("h-2 w-2 rounded-full", s.dot)} />
                      <span className="text-sm font-bold text-[#132A20]">{s.label}</span>
                      <span className="rounded-full bg-black/[0.06] px-1.5 text-[11px] font-semibold tabular-nums text-[#132A20]/60">{cards.length}</span>
                    </div>
                    <div className="flex min-h-[120px] flex-1 flex-col gap-2 px-2 pb-2">
                      {cards.map((a) => (
                        <div key={a.id} draggable={canManage}
                          onDragStart={(e) => { dragRef.current = a.id; setDragId(a.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", a.id); }}
                          onDragEnd={() => { dragRef.current = null; setDragId(null); setDropOn(null); }}
                          onClick={() => setOpenId(a.id)}
                          className={cx("rounded-xl border bg-white p-3 shadow-sm transition hover:shadow-md", canManage ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                            a.priority ? "border-[#F2C14E]" : "border-black/[0.06]", dragId === a.id && "opacity-40")}>
                          <div className="flex items-start gap-2.5">
                            <Avatar name={a.full_name} size={30} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1"><span className="truncate text-sm font-semibold text-[#132A20]">{a.full_name}</span>{a.priority && <Star className="h-3 w-3 shrink-0 fill-[#F2C14E] text-[#F2C14E]" />}</div>
                              <div className="truncate text-xs text-[#132A20]/55">{a.current_title || a.location || a.phone}</div>
                            </div>
                          </div>
                          {brief(a) && <div className="mt-2 line-clamp-2 text-xs text-[#132A20]/65">{brief(a)}</div>}
                          <div className="mt-2 flex items-center justify-between gap-2">
                            <Stars value={a.rating} size={11} />
                            <FollowUp a={a} compact />
                          </div>
                        </div>
                      ))}
                      {cards.length === 0 && <div className="flex flex-1 items-center justify-center rounded-lg border-2 border-dashed border-black/[0.07] py-6 text-xs text-[#132A20]/35">{dragId ? "Drop here" : "Empty"}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {view === "board" && list.length > 0 && <p className="mt-2 text-center text-xs text-[#132A20]/45">{canManage ? "Drag a card to another stage to move the applicant. Tap a card to open it." : "Tap a card to open it."}</p>}
      </div>

      {open && (
        <ApplicantSheet key={open.id} a={open} job={job} company={company} me={user?.id} canManage={canManage} onClose={() => setOpenId(null)} onPatch={patch}
          onContact={(k, h, body) => contact(open, k, h, body)}
          position={openIndex >= 0 ? { n: openIndex + 1, of: shown.length } : null}
          onPrev={openIndex > 0 ? () => setOpenId(shown[openIndex - 1].id) : undefined}
          onNext={openIndex >= 0 && openIndex < shown.length - 1 ? () => setOpenId(shown[openIndex + 1].id) : undefined}
          onDeleted={() => { setList((l) => l.filter((x) => x.id !== open.id)); setOpenId(null); }} />
      )}
      <AddApplicant open={addOpen} onClose={() => setAddOpen(false)} job={job}
        onAdded={(a) => { setList((l) => [a, ...l]); setAddOpen(false); setOpenId(a.id); }} />
      <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete {pickedList.length} applicant{pickedList.length === 1 ? "" : "s"}?</AlertDialogTitle>
            <AlertDialogDescription>Their details, resumes and notes will be removed for good. To keep a record, move them to Rejected instead.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={bulkDelete}>Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ── Applicant panel ──────────────────────────────────────────────────────────
type PanelTab = "profile" | "follow" | "activity";

function ApplicantSheet({ a, job, company, me, canManage, onClose, onPatch, onContact, onDeleted, position, onPrev, onNext }: {
  a: Applicant; job: JobPost; company: string; me?: string; canManage: boolean; onClose: () => void; onPatch: Patch;
  onContact: (kind: "call" | "email" | "whatsapp", href: string, body?: string) => Promise<void>; onDeleted: () => void;
  position: { n: number; of: number } | null; onPrev?: () => void; onNext?: () => void;
}) {
  const [tab, setTab] = useState<PanelTab>("profile");
  const [notes, setNotes] = useState<ApplicantNote[] | null>(null);
  const [noteText, setNoteText] = useState("");
  const [noteKind, setNoteKind] = useState("note");
  const [fu, setFu] = useState({ date: a.follow_up_date ?? "", note: a.follow_up_note ?? "" });
  const [interview, setInterview] = useState(toLocalInput(a.interview_at));
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadNotes = useCallback(async () => {
    const { data } = await (supabase as any).from("hr_applicant_notes").select("*").eq("applicant_id", a.id).order("created_at", { ascending: false }).limit(200);
    setNotes((data ?? []) as ApplicantNote[]);
  }, [a.id]);
  useEffect(() => { loadNotes(); }, [loadNotes, a.status, a.follow_up_date, a.priority, a.interview_at, a.last_contacted_at]);

  // ← / → to move between applicants
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, [contenteditable]")) return;
      if (e.key === "ArrowLeft" && onPrev) onPrev();
      if (e.key === "ArrowRight" && onNext) onNext();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onPrev, onNext]);

  const addNote = async (kind: string, body: string) => {
    const { error } = await (supabase as any).from("hr_applicant_notes").insert({ applicant_id: a.id, kind, body, author_id: me });
    if (error) { toast({ title: "Couldn't add note", description: error.message, variant: "destructive" }); return false; }
    await loadNotes();
    return true;
  };
  const openResume = async (download: boolean) => {
    if (!a.resume_path) return;
    setBusy(download ? "dl" : "view");
    try { window.open(await resumeLink(a.resume_path, download ? a.resume_name ?? "resume" : undefined), "_blank"); }
    catch (e: any) { toast({ title: "Couldn't open the resume", description: e?.message, variant: "destructive" }); }
    finally { setBusy(null); }
  };
  const remove = async () => {
    setConfirmDelete(false);
    if (a.resume_path) await supabase.storage.from("hr-resumes").remove([a.resume_path]).catch(() => null);
    const { error } = await (supabase as any).from("hr_applicants").delete().eq("id", a.id);
    if (error) return toast({ title: "Couldn't delete", description: error.message, variant: "destructive" });
    toast({ title: "Applicant deleted" });
    onDeleted();
  };

  const msgs = templates(a, job, company);
  const step = PIPELINE.indexOf(a.status);
  const exited = EXITS.includes(a.status);
  const details: [string, React.ReactNode][] = [
    ["Experience", a.experience_years != null ? (Number(a.experience_years) === 0 ? "Fresher" : `${a.experience_years} years`) : null],
    ["Notice period", a.notice_period], ["Current salary", a.current_salary ? `${inr(a.current_salary)} / month` : null],
    ["Expected salary", a.expected_salary ? `${inr(a.expected_salary)} / month` : null], ["Location", a.location],
    ["Current role", [a.current_title, a.current_company].filter(Boolean).join(" @ ")],
    ["Applied", `${niceDate(a.created_at)} · ${SOURCES.find((s) => s.value === a.source)?.label ?? a.source}`],
    ["Last contacted", a.last_contacted_at ? niceDateTime(a.last_contacted_at) : "Not yet"],
  ];
  const TabBtn = ({ v, label, n }: { v: PanelTab; label: string; n?: number }) => (
    <button onClick={() => setTab(v)} className={cx("relative px-1 pb-3 pt-1 text-sm font-semibold transition", tab === v ? "text-[#132A20]" : "text-[#132A20]/45 hover:text-[#132A20]/80")}>
      {label}{n ? <span className="ml-1.5 rounded-full bg-black/[0.06] px-1.5 text-[11px]">{n}</span> : null}
      {tab === v && <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#173B2E]" />}
    </button>
  );

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-[560px] [&>button]:hidden">
        {/* Top bar */}
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-4 py-2.5">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onPrev} disabled={!onPrev} aria-label="Previous applicant"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onNext} disabled={!onNext} aria-label="Next applicant"><ChevronRight className="h-4 w-4" /></Button>
          {position && <span className="text-xs text-[#132A20]/50">{position.n} of {position.of}</span>}
          <div className="flex-1" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label="More"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {a.email && <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(a.email!); toast({ title: "Email copied" }); }}><Copy className="mr-2 h-4 w-4" />Copy email</DropdownMenuItem>}
              {a.phone && <DropdownMenuItem onClick={() => { navigator.clipboard.writeText(a.phone!); toast({ title: "Phone copied" }); }}><Copy className="mr-2 h-4 w-4" />Copy phone</DropdownMenuItem>}
              {canManage && <DropdownMenuSeparator />}
              {canManage && <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => setConfirmDelete(true)}><Trash2 className="mr-2 h-4 w-4" />Delete applicant</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></Button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {/* Identity */}
          <div className="px-6 pb-4 pt-5">
            <div className="flex items-start gap-4">
              <Avatar name={a.full_name} size={56} />
              <div className="min-w-0 flex-1">
                <SheetTitle className="text-xl leading-tight">{a.full_name}</SheetTitle>
                <p className="mt-0.5 text-sm text-[#132A20]/60">{subtitle(a) || "Applicant"}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Stars value={a.rating} onChange={canManage ? (n) => onPatch(a, { rating: n }, true) : undefined} size={18} />
                  {!canManage && a.priority && <Pill className="border-[#F2C14E] bg-[#F2C14E]/20 text-[#132A20]"><Star className="h-3 w-3 fill-[#F2C14E] text-[#F2C14E]" />Priority</Pill>}
                  {canManage && <button onClick={() => onPatch(a, { priority: !a.priority }, true)}
                    className={cx("flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold transition",
                      a.priority ? "border-[#F2C14E] bg-[#F2C14E]/20 text-[#132A20]" : "border-black/10 text-[#132A20]/55 hover:bg-black/[0.03]")}>
                    <Star className={cx("h-3 w-3", a.priority && "fill-[#F2C14E] text-[#F2C14E]")} />{a.priority ? "Priority" : "Mark priority"}
                  </button>}
                  <FollowUp a={a} compact />
                </div>
              </div>
            </div>

            {/* Contact */}
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {a.phone && <Button variant="outline" className="h-10" onClick={() => onContact("call", telLink(a.phone))}><Phone className="mr-1.5 h-4 w-4" />Call</Button>}
              {a.phone && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" className="h-10 text-green-700"><MessageCircle className="mr-1.5 h-4 w-4" />WhatsApp<ChevronDown className="ml-1 h-3 w-3 opacity-60" /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent className="w-56"><DropdownMenuLabel className="text-xs text-muted-foreground">Send a message</DropdownMenuLabel>
                    {msgs.map((m) => <DropdownMenuItem key={m.key} onClick={() => onContact("whatsapp", waLink(a.phone, m.body), m.body)}>{m.label}</DropdownMenuItem>)}
                    <DropdownMenuSeparator /><DropdownMenuItem onClick={() => onContact("whatsapp", waLink(a.phone))}>Open chat (no message)</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {a.email && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild><Button variant="outline" className="h-10"><Mail className="mr-1.5 h-4 w-4" />Email<ChevronDown className="ml-1 h-3 w-3 opacity-60" /></Button></DropdownMenuTrigger>
                  <DropdownMenuContent className="w-56"><DropdownMenuLabel className="text-xs text-muted-foreground">Write an email</DropdownMenuLabel>
                    {msgs.map((m) => <DropdownMenuItem key={m.key} onClick={() => onContact("email", `mailto:${a.email}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`, m.body)}>{m.label}</DropdownMenuItem>)}
                    <DropdownMenuSeparator /><DropdownMenuItem onClick={() => onContact("email", mailLink(a.email, `Your application for ${job.title}`))}>Blank email</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {a.resume_path && <Button variant="outline" className="h-10" onClick={() => openResume(false)} disabled={!!busy}>{busy === "view" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <FileText className="mr-1.5 h-4 w-4" />}Resume</Button>}
            </div>
          </div>

          {/* Stage tracker */}
          <div className="mx-6 rounded-2xl border border-black/[0.06] bg-[#FAF8F3] p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Stage</span>
              {exited && <Pill className={statusInfo(a.status).cls}>{statusInfo(a.status).label}</Pill>}
            </div>
            <div className="flex items-center">
              {PIPELINE.map((s, n) => {
                const done = !exited && n <= step;
                const current = !exited && n === step;
                return (
                  <div key={s} className="flex flex-1 items-center last:flex-none">
                    <button disabled={!canManage} onClick={() => a.status !== s && onPatch(a, { status: s }, true)} title={canManage ? `Move to ${statusInfo(s).label}` : statusInfo(s).label} className="group flex flex-col items-center gap-1.5 disabled:cursor-default">
                      <span className={cx("flex h-7 w-7 items-center justify-center rounded-full border-2 text-[11px] font-bold transition",
                        current ? "border-[#173B2E] bg-[#173B2E] text-[#F2C14E] shadow-md" : done ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/15 bg-white text-[#132A20]/40 group-hover:border-[#173B2E]/50")}>
                        {done && !current ? <Check className="h-3.5 w-3.5" /> : n + 1}
                      </span>
                      <span className={cx("text-[10.5px] font-semibold", current ? "text-[#132A20]" : "text-[#132A20]/45")}>{statusInfo(s).label}</span>
                    </button>
                    {n < PIPELINE.length - 1 && <span className={cx("mx-1 mb-5 h-0.5 flex-1 rounded-full", !exited && n < step ? "bg-[#173B2E]" : "bg-black/10")} />}
                  </div>
                );
              })}
            </div>
            {canManage && <div className="mt-3 flex flex-wrap gap-2 border-t border-black/[0.05] pt-3">
              {!exited && step < PIPELINE.length - 1 && (
                <Button size="sm" className="h-8 bg-[#173B2E] hover:bg-[#132A20]" onClick={() => onPatch(a, { status: PIPELINE[step + 1] }, true)}>
                  Move to {statusInfo(PIPELINE[step + 1]).label}<ChevronRight className="ml-1 h-3.5 w-3.5" />
                </Button>
              )}
              {exited && <Button size="sm" variant="outline" className="h-8" onClick={() => onPatch(a, { status: "screening" }, true)}>Back to Screening</Button>}
              {EXITS.filter((s) => s !== a.status).map((s) => (
                <Button key={s} size="sm" variant="ghost" className={cx("h-8", s === "rejected" && "text-red-600 hover:bg-red-50 hover:text-red-700")} onClick={() => onPatch(a, { status: s }, true)}>
                  {s === "rejected" ? "Reject" : statusInfo(s).label}
                </Button>
              ))}
            </div>}
          </div>

          {/* Tabs */}
          <div className="sticky top-0 z-10 mt-4 flex gap-5 border-b border-black/[0.06] bg-white px-6 pt-1">
            <TabBtn v="profile" label="Profile" />
            <TabBtn v="follow" label="Follow-up & interview" />
            <TabBtn v="activity" label="Activity" n={notes?.length} />
          </div>

          <div className="space-y-6 px-6 py-5">
            {tab === "profile" && (
              <>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
                  {details.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-xs text-[#132A20]/50">{k}</dt><dd className="mt-0.5 font-medium text-[#132A20]">{v}</dd></div>)}
                </dl>
                <div className="space-y-1.5 rounded-xl border border-black/[0.06] p-3.5 text-sm">
                  {a.phone && <div className="flex items-center gap-2.5"><Phone className="h-3.5 w-3.5 text-[#132A20]/40" /><span className="flex-1">{a.phone}</span></div>}
                  {a.email && <div className="flex items-center gap-2.5 break-all"><Mail className="h-3.5 w-3.5 text-[#132A20]/40" /><span className="flex-1">{a.email}</span></div>}
                  {a.linkedin && <a href={/^https?:/.test(a.linkedin) ? a.linkedin : `https://${a.linkedin}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 break-all text-blue-700 hover:underline"><Linkedin className="h-3.5 w-3.5" />{a.linkedin}</a>}
                  {a.portfolio && <a href={/^https?:/.test(a.portfolio) ? a.portfolio : `https://${a.portfolio}`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 break-all text-blue-700 hover:underline"><ExternalLink className="h-3.5 w-3.5" />{a.portfolio}</a>}
                </div>
                {(a.answers ?? []).length > 0 && (
                  <div>
                    <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Answers</h4>
                    <dl className="divide-y divide-black/[0.05] overflow-hidden rounded-xl border border-black/[0.07]">
                      {(a.answers ?? []).map((x) => (
                        <div key={x.id} className="flex items-start justify-between gap-4 px-3.5 py-2.5">
                          <dt className="text-sm text-[#132A20]/65">{x.q}</dt>
                          <dd className={cx("max-w-[55%] whitespace-pre-line text-right text-sm font-semibold", x.type === "yes_no" ? (x.a === "Yes" ? "text-emerald-700" : "text-red-600") : "text-[#132A20]")}>{x.a}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                {a.cover_note && <div><h4 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Cover note</h4><p className="whitespace-pre-line rounded-xl bg-[#FAF8F3] p-4 text-sm leading-relaxed text-[#132A20]/85">{a.cover_note}</p></div>}
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Resume</h4>
                  {a.resume_path ? (
                    <div className="flex items-center gap-3 rounded-xl border border-black/[0.07] p-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-red-50"><FileText className="h-5 w-5 text-red-600" /></div>
                      <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{a.resume_name ?? "Resume"}</div><div className="text-xs text-[#132A20]/50">{fmtSize(a.resume_size)}</div></div>
                      <Button size="sm" variant="outline" onClick={() => openResume(false)} disabled={!!busy}>{busy === "view" ? <Loader2 className="h-4 w-4 animate-spin" /> : "View"}</Button>
                      <Button size="icon" variant="ghost" className="h-9 w-9" onClick={() => openResume(true)} disabled={!!busy} aria-label="Download resume">{busy === "dl" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}</Button>
                    </div>
                  ) : <p className="rounded-xl bg-[#FAF8F3] p-3 text-sm text-[#132A20]/55">No resume attached.</p>}
                </div>
              </>
            )}

            {tab === "follow" && !canManage && (
              <div className="space-y-3">
                <div className="rounded-2xl border border-black/[0.07] p-4 text-sm">
                  <div className="mb-1 flex items-center gap-2 font-bold text-[#132A20]"><BellRing className="h-4 w-4 text-amber-600" />Follow-up</div>
                  {a.follow_up_date ? <p>{niceDate(a.follow_up_date)}{a.follow_up_note ? ` — ${a.follow_up_note}` : ""}</p> : <p className="text-[#132A20]/55">None set.</p>}
                </div>
                <div className="rounded-2xl border border-black/[0.07] p-4 text-sm">
                  <div className="mb-1 flex items-center gap-2 font-bold text-[#132A20]"><CalendarClock className="h-4 w-4 text-[#173B2E]" />Interview</div>
                  {a.interview_at ? <p>{niceDateTime(a.interview_at)}</p> : <p className="text-[#132A20]/55">Not scheduled.</p>}
                </div>
                <p className="flex items-center gap-1.5 text-xs text-[#132A20]/50"><Lock className="h-3 w-3" />View only — ask an admin for “Manage applicants” to set follow-ups and interviews.</p>
              </div>
            )}

            {tab === "follow" && canManage && (
              <>
                <div className="space-y-3 rounded-2xl border border-black/[0.07] p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#132A20]"><BellRing className="h-4 w-4 text-amber-600" />Follow-up reminder</div>
                  <div className="flex flex-wrap gap-1.5">
                    {[["Tomorrow", 1], ["In 3 days", 3], ["Next week", 7], ["In 2 weeks", 14]].map(([l, d]) => (
                      <button key={l} type="button" onClick={() => setFu((x) => ({ ...x, date: ymdPlus(d as number) }))}
                        className={cx("rounded-full border px-3 py-1 text-xs font-semibold transition", fu.date === ymdPlus(d as number) ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 hover:bg-black/[0.03]")}>{l}</button>
                    ))}
                  </div>
                  <div className="grid grid-cols-[150px_1fr] gap-2">
                    <Input type="date" value={fu.date} onChange={(e) => setFu((x) => ({ ...x, date: e.target.value }))} />
                    <Input value={fu.note} onChange={(e) => setFu((x) => ({ ...x, note: e.target.value }))} placeholder="What to do, e.g. call about interview slot" />
                  </div>
                  <div className="flex items-center gap-2">
                    {followUpState(a) === "overdue" && <span className="text-xs font-semibold text-red-600">Overdue since {niceDate(a.follow_up_date)}</span>}
                    <div className="flex-1" />
                    {a.follow_up_date && <Button size="sm" variant="outline" onClick={async () => { if (await onPatch(a, { follow_up_date: null, follow_up_note: null })) setFu({ date: "", note: "" }); }}><Check className="mr-1 h-3.5 w-3.5" />Mark done</Button>}
                    <Button size="sm" className="bg-[#173B2E] hover:bg-[#132A20]" disabled={!fu.date || (fu.date === (a.follow_up_date ?? "") && fu.note === (a.follow_up_note ?? ""))}
                      onClick={() => onPatch(a, { follow_up_date: fu.date || null, follow_up_note: fu.note.trim() || null })}>Save reminder</Button>
                  </div>
                </div>
                <div className="space-y-3 rounded-2xl border border-black/[0.07] p-4">
                  <div className="flex items-center gap-2 text-sm font-bold text-[#132A20]"><CalendarClock className="h-4 w-4 text-[#173B2E]" />Interview</div>
                  {a.interview_at && <p className="rounded-xl bg-[#FAF8F3] px-3 py-2 text-sm">Scheduled for <b>{niceDateTime(a.interview_at)}</b></p>}
                  <div className="flex gap-2">
                    <Input type="datetime-local" value={interview} onChange={(e) => setInterview(e.target.value)} />
                    <Button variant="outline" disabled={!interview || toLocalInput(a.interview_at) === interview}
                      onClick={() => onPatch(a, { interview_at: new Date(interview).toISOString(), ...(["new", "screening", "shortlisted"].includes(a.status) ? { status: "interview" as ApplicantStatus } : {}) })}>
                      {a.interview_at ? "Reschedule" : "Schedule"}
                    </Button>
                  </div>
                  {a.interview_at && a.phone && <Button size="sm" variant="ghost" className="text-green-700" onClick={() => { const m = msgs.find((x) => x.key === "interview")!; onContact("whatsapp", waLink(a.phone, m.body), m.body); }}><MessageCircle className="mr-1.5 h-4 w-4" />Send the invite on WhatsApp</Button>}
                  <p className="text-xs text-[#132A20]/45">Scheduling moves New, Screening or Shortlisted applicants to Interview.</p>
                </div>
              </>
            )}

            {tab === "activity" && (
              <>
                {canManage && <div className="space-y-2 rounded-2xl border border-black/[0.07] p-3">
                  <Textarea rows={2} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note — e.g. spoke on phone, good communication" className="resize-none border-0 p-1 shadow-none focus-visible:ring-0" />
                  <div className="flex items-center gap-2">
                    <div className="flex gap-1">
                      {NOTE_KINDS.filter((k) => ["note", "call", "email", "whatsapp"].includes(k.value)).map((k) => (
                        <button key={k.value} type="button" onClick={() => setNoteKind(k.value)}
                          className={cx("rounded-full px-2.5 py-1 text-xs font-semibold transition", noteKind === k.value ? "bg-[#173B2E] text-white" : "bg-black/[0.04] text-[#132A20]/65 hover:bg-black/[0.07]")}>{k.icon} {k.label}</button>
                      ))}
                    </div>
                    <div className="flex-1" />
                    <Button size="sm" className="bg-[#173B2E] hover:bg-[#132A20]" disabled={!noteText.trim()} onClick={async () => { if (await addNote(noteKind, noteText.trim())) setNoteText(""); }}><Plus className="mr-1 h-4 w-4" />Add</Button>
                  </div>
                </div>}
                <ol className="relative space-y-5 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-black/[0.08]">
                  {notes === null ? <li className="pl-10 text-sm text-[#132A20]/50">Loading…</li>
                    : notes.length === 0 ? <li className="pl-10 text-sm text-[#132A20]/50">Nothing yet. Stage changes, follow-ups, calls and messages are recorded here.</li>
                      : notes.map((n) => (
                        <li key={n.id} className="relative flex gap-3">
                          <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-black/[0.06] bg-white text-sm shadow-sm">{NOTE_KINDS.find((k) => k.value === n.kind)?.icon ?? "📝"}</span>
                          <div className="min-w-0 flex-1 pt-1">
                            <p className="whitespace-pre-line text-sm text-[#132A20]">{n.body}</p>
                            <p className="mt-0.5 text-xs text-[#132A20]/45">{ago(n.created_at)} · {n.author_id === me ? "You" : n.author_id ? "Team member" : "Applicant"}</p>
                          </div>
                        </li>
                      ))}
                </ol>
              </>
            )}
          </div>
        </div>

        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Delete {a.full_name}?</AlertDialogTitle>
              <AlertDialogDescription>Their details, resume and notes will be removed for good. To keep a record, move them to Rejected instead.</AlertDialogDescription></AlertDialogHeader>
            <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-red-600 hover:bg-red-700" onClick={remove}>Delete</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

// ── Add an applicant by hand (walk-in, referral, phone call) ─────────────────
function AddApplicant({ open, onClose, job, onAdded }: { open: boolean; onClose: () => void; job: JobPost; onAdded: (a: Applicant) => void }) {
  const empty = { full_name: "", phone: "", email: "", location: "", current_title: "", experience_years: "", expected_salary: "", notice_period: "", source: "walk_in", note: "" };
  const [f, setF] = useState(empty);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) { setF(empty); setFile(null); } }, [open]);
  const set = (k: keyof typeof empty, v: string) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    if (!f.full_name.trim()) return toast({ title: "Enter the applicant's name", variant: "destructive" });
    if (!f.phone.trim() && !f.email.trim()) return toast({ title: "Add a phone number or email", variant: "destructive" });
    if (file) { const bad = resumeProblem(file); if (bad) return toast({ title: bad, variant: "destructive" }); }
    setSaving(true);
    try {
      const resume_path = file && job.public_token ? await uploadResume(job.public_token, file) : null;
      const row = {
        job_id: job.id, full_name: f.full_name.trim(), phone: f.phone.trim() || null, email: f.email.trim().toLowerCase() || null,
        location: f.location.trim() || null, current_title: f.current_title.trim() || null,
        experience_years: f.experience_years ? Number(f.experience_years) : null, expected_salary: f.expected_salary ? Number(f.expected_salary) : null,
        notice_period: f.notice_period || null, source: f.source, resume_path, resume_name: file?.name ?? null, resume_size: file?.size ?? null,
      };
      const { data, error } = await (supabase as any).from("hr_applicants").insert(row).select("*").single();
      if (error) throw new Error(error.code === "23505" ? "Someone with this email has already applied for this job." : error.message);
      if (f.note.trim()) await (supabase as any).from("hr_applicant_notes").insert({ applicant_id: data.id, kind: "note", body: f.note.trim() });
      toast({ title: "Applicant added" });
      onAdded(data as Applicant);
    } catch (e: any) {
      toast({ title: "Couldn't add", description: e?.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle className="flex items-center gap-2"><UserPlus className="h-5 w-5" />Add applicant</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div><Label>Full name *</Label><Input value={f.full_name} onChange={(e) => set("full_name", e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Phone</Label><Input type="tel" value={f.phone} onChange={(e) => set("phone", e.target.value)} /></div>
            <div><Label>Email</Label><Input type="email" value={f.email} onChange={(e) => set("email", e.target.value)} /></div>
            <div><Label>Location</Label><Input value={f.location} onChange={(e) => set("location", e.target.value)} /></div>
            <div><Label>Current role</Label><Input value={f.current_title} onChange={(e) => set("current_title", e.target.value)} /></div>
            <div><Label>Experience (years)</Label><Input inputMode="decimal" value={f.experience_years} onChange={(e) => set("experience_years", e.target.value.replace(/[^\d.]/g, ""))} /></div>
            <div><Label>Expected salary (₹/month)</Label><Input inputMode="numeric" value={f.expected_salary} onChange={(e) => set("expected_salary", e.target.value.replace(/\D/g, ""))} /></div>
            <div><Label>Notice period</Label>
              <Select value={f.notice_period} onValueChange={(v) => set("notice_period", v)}><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                <SelectContent>{NOTICE_PERIODS.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Came from</Label>
              <Select value={f.source} onValueChange={(v) => set("source", v)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{SOURCES.filter((s) => s.value !== "form").map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent></Select></div>
          </div>
          <div><Label>Resume (optional)</Label><Input type="file" accept={RESUME_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></div>
          <div><Label>Note (optional)</Label><Textarea rows={2} value={f.note} onChange={(e) => set("note", e.target.value)} placeholder="e.g. Referred by Ravi from the warehouse" /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={saving} className="bg-[#173B2E] hover:bg-[#132A20]">{saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Add applicant</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}