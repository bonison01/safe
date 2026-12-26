// 📁 invoicenov2/src/components/hr/ApplicantBell.tsx
// Bell next to the profile icon: new job applicants for the active company.
//   • Red badge = people who applied since you last opened the bell (per person, per company, on this browser).
//   • The list shows everyone still "New" (not yet reviewed), newest first; ones you haven't seen are marked.
//   • Click someone → their job's applicants page with them opened.
//   • Updates live when someone applies (Supabase Realtime, if hr_applicants is in the realtime publication),
//     every 60 seconds, and when you come back to the tab. Shown only to people with the HR permission.
// Staff limited to some store locations only see applicants for jobs at their locations (same as the HR pages).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, BellRing, Briefcase, CheckCheck, ChevronRight, Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { usePermissions } from "@/hooks/usePermissions";
import { useHrLocations } from "@/hooks/useHrLocations";
import { toast } from "@/hooks/use-toast";
import { Avatar, cx } from "@/components/hr/HrUi";

interface NewApplicant {
  id: string;
  job_id: string;
  full_name: string;
  current_title: string | null;
  location: string | null;
  source: string;
  created_at: string;
}
interface JobLite { id: string; title: string; store_location: string | null }

const LIMIT = 30;
const POLL_MS = 60_000;

const seenKey = (userId: string, ownerId: string) => `mateng:applicants-seen:${userId}:${ownerId}`;
const readSeen = (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const writeSeen = (key: string, iso: string) => { try { localStorage.setItem(key, iso); } catch { /* private mode */ } };

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function ApplicantBell({ open, onOpenChange, compact = false }: {
  /** Controlled by the navbar so only one of its menus is open at a time */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Phone / tablet bar: smaller button, panel spans the screen */
  compact?: boolean;
}) {
  const { user } = useAuth();
  const ownerId = useActiveOwnerId() as string | null;
  const perms = usePermissions();
  const locs = useHrLocations();
  const navigate = useNavigate();
  const canHr = perms.has("hr");

  const [rows, setRows] = useState<NewApplicant[]>([]);
  const [jobs, setJobs] = useState<Record<string, JobLite>>({});
  const [loading, setLoading] = useState(true);
  const [lastSeen, setLastSeen] = useState("");
  // What "seen" was when the panel opened, so unseen rows stay marked while it's open
  const [seenAtOpen, setSeenAtOpen] = useState("");
  const knownIds = useRef<Set<string> | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const key = user && ownerId ? seenKey(user.id, ownerId) : "";
  useEffect(() => { setLastSeen(key ? readSeen(key) : ""); knownIds.current = null; }, [key]);

  // ── Load ──────────────────────────────────────────────────────────────────
  const load = useCallback(async (announce = false) => {
    if (!ownerId || !canHr) return;
    const { data, error } = await (supabase as any)
      .from("hr_applicants")
      .select("id, job_id, full_name, current_title, location, source, created_at")
      .eq("owner_id", ownerId)
      .eq("status", "new")
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    if (error) { setLoading(false); return; }   // e.g. HR not set up in this database yet
    const list = (data ?? []) as NewApplicant[];

    const ids = Array.from(new Set(list.map((a) => a.job_id)));
    let jobMap: Record<string, JobLite> = {};
    if (ids.length) {
      const { data: j } = await (supabase as any).from("hr_jobs").select("id, title, store_location").in("id", ids);
      jobMap = Object.fromEntries(((j ?? []) as JobLite[]).map((x) => [x.id, x]));
    }

    // Tell the person about people who applied while they were here
    if (announce && knownIds.current) {
      const fresh = list.filter((a) => !knownIds.current!.has(a.id) && a.source === "form");
      if (fresh.length === 1) {
        const a = fresh[0];
        toast({ title: "New job applicant", description: `${a.full_name} applied for ${jobMap[a.job_id]?.title ?? "a job"}.` });
      } else if (fresh.length > 1) {
        toast({ title: `${fresh.length} new job applicants`, description: "Open the bell to see them." });
      }
    }
    knownIds.current = new Set(list.map((a) => a.id));
    setRows(list);
    setJobs(jobMap);
    setLoading(false);
  }, [ownerId, canHr]);

  useEffect(() => {
    if (!ownerId || !canHr) return;
    setLoading(true);
    load(false);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") load(true); }, POLL_MS);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    // Live updates (needs: alter publication supabase_realtime add table public.hr_applicants;)
    const channel = supabase
      .channel(`applicant-bell-${ownerId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "hr_applicants", filter: `owner_id=eq.${ownerId}` }, () => load(true))
      .subscribe();
    return () => { window.clearInterval(t); window.removeEventListener("focus", onFocus); supabase.removeChannel(channel); };
  }, [ownerId, canHr, load]);

  // "Seen" changed in another tab
  useEffect(() => {
    if (!key) return;
    const onStorage = (e: StorageEvent) => { if (e.key === key) setLastSeen(e.newValue ?? ""); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);

  // ── What to show ──────────────────────────────────────────────────────────
  // Jobs at locations this person can't work with are left out
  const visible = useMemo(
    () => rows.filter((a) => { const j = jobs[a.job_id]; return !j || locs.canJob(j.store_location, false); }),
    [rows, jobs, locs.canJob],
  );
  const unseen = useMemo(() => visible.filter((a) => !lastSeen || a.created_at > lastSeen).length, [visible, lastSeen]);
  const isUnseen = (a: NewApplicant) => !seenAtOpen || a.created_at > seenAtOpen;

  // Opening the bell marks everything as seen (the badge clears)
  const toggle = () => {
    if (open) { onOpenChange(false); return; }
    setSeenAtOpen(lastSeen);
    const now = new Date().toISOString();
    if (key) writeSeen(key, now);
    setLastSeen(now);
    onOpenChange(true);
  };

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onOpenChange(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onOpenChange(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, onOpenChange]);

  const go = (to: string) => { onOpenChange(false); navigate(to); };

  if (!user || !ownerId || !canHr) return null;

  const badge = unseen > 99 ? "99+" : String(unseen);
  const label = unseen ? `${unseen} new job applicant${unseen === 1 ? "" : "s"}` : "Job applicants";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        className={cx(
          "relative inline-flex items-center justify-center rounded-xl text-[#132A20]/70 transition-colors hover:bg-black/[0.04] hover:text-[#132A20]",
          compact ? "h-10 w-10" : "h-9 w-9",
          open && "bg-black/[0.05] text-[#132A20]",
        )}
      >
        {unseen ? <BellRing className="h-5 w-5 text-[#173B2E]" /> : <Bell className="h-5 w-5" />}
        {unseen > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="New job applicants"
          className={cx(
            "z-50 overflow-hidden rounded-2xl border border-black/[0.08] bg-white shadow-[0_16px_40px_-12px_rgba(19,42,32,0.3)]",
            compact ? "fixed inset-x-2 top-[4.25rem]" : "absolute right-0 mt-2 w-96",
          )}
        >
          <div className="flex items-center gap-2 border-b border-black/[0.06] bg-[#FAF8F3] px-4 py-3">
            <BellRing className="h-4 w-4 text-[#173B2E]" />
            <p className="flex-1 text-sm font-semibold text-[#132A20]">
              New applicants
              {visible.length > 0 && <span className="ml-1.5 font-normal text-[#132A20]/55">· {visible.length === LIMIT ? `${LIMIT}+` : visible.length} to review</span>}
            </p>
            {unseen === 0 && visible.length > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#132A20]/45"><CheckCheck className="h-3.5 w-3.5" />All seen</span>
            )}
          </div>

          <div className={cx("overflow-y-auto", compact ? "max-h-[calc(100dvh-10rem)]" : "max-h-[26rem]")}>
            {loading ? (
              <div className="space-y-3 p-4" aria-busy="true">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="h-9 w-9 animate-pulse rounded-full bg-black/[0.06]" />
                    <div className="flex-1 space-y-1.5"><div className="h-3 w-2/3 animate-pulse rounded bg-black/[0.06]" /><div className="h-2.5 w-1/2 animate-pulse rounded bg-black/[0.04]" /></div>
                  </div>
                ))}
              </div>
            ) : visible.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-10 text-center">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FAF8F3] text-[#173B2E]"><Inbox className="h-5 w-5" /></span>
                <p className="mt-3 text-sm font-semibold text-[#132A20]">No new applicants</p>
                <p className="mt-1 max-w-[16rem] text-xs text-[#132A20]/55">When someone applies for one of your jobs, they'll show up here.</p>
              </div>
            ) : (
              <ul className="divide-y divide-black/[0.05]">
                {visible.map((a) => {
                  const fresh = isUnseen(a);
                  const job = jobs[a.job_id];
                  return (
                    <li key={a.id}>
                      <button
                        type="button"
                        onClick={() => go(`/hr/${a.job_id}/applicants?applicant=${a.id}`)}
                        className={cx("flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAF8F3]", fresh && "bg-sky-50/60")}
                      >
                        <Avatar name={a.full_name} size={36} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-sm font-semibold text-[#132A20]">{a.full_name}</span>
                            {fresh && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" aria-label="Not seen yet" />}
                          </span>
                          <span className="block truncate text-xs text-[#132A20]/60">
                            Applied for <b className="font-medium text-[#132A20]/80">{job?.title ?? "a job"}</b>
                            {job?.store_location ? ` · ${job.store_location}` : ""}
                          </span>
                          {(a.current_title || a.location) && (
                            <span className="block truncate text-[11px] text-[#132A20]/45">{[a.current_title, a.location].filter(Boolean).join(" · ")}</span>
                          )}
                        </span>
                        <span className="shrink-0 text-[11px] text-[#132A20]/45">{ago(a.created_at)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => go("/hr")}
            className="flex w-full items-center gap-2 border-t border-black/[0.06] px-4 py-3 text-left text-sm font-semibold text-[#173B2E] hover:bg-[#FAF8F3]"
          >
            <Briefcase className="h-4 w-4" />
            <span className="flex-1">All job openings</span>
            <ChevronRight className="h-4 w-4 opacity-60" />
          </button>
        </div>
      )}
    </div>
  );
}