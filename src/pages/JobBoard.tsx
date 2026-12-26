// 📁 invoicenov2/src/pages/JobBoard.tsx
// Public job board — /jobs (no login). Every company's open jobs that they chose to show publicly.
// Search (title, skills, company), place, job type and work mode — kept in the address so a search can be shared —
// companies hiring, and "Load more". Each job opens its application page (/apply/:token).
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArrowRight, Briefcase, Building2, ClipboardCheck, Loader2, MapPin, Megaphone, Search, SlidersHorizontal, X } from "lucide-react";
import JobCard, { CompanyLogo } from "@/components/hr/JobCard";
import { EMPLOYMENT_TYPES, WORK_MODES } from "@/lib/jobPoster";
import { PAGE_SIZE, fetchBoard, fetchBoardMeta, type BoardJob, type BoardMeta } from "@/lib/jobBoard";
import { cx } from "@/components/hr/HrUi";
import { savedApplications } from "@/lib/applicationTracking";

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      className={cx("rounded-full border px-3 py-1.5 text-sm font-medium transition", on ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white text-[#132A20]/75 hover:border-black/25")}>
      {children}
    </button>
  );
}

export default function JobBoard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "", loc = params.get("loc") ?? "", type = params.get("type") ?? "", mode = params.get("mode") ?? "", company = params.get("company") ?? "";
  const [qInput, setQInput] = useState(q);
  const [locInput, setLocInput] = useState(loc);
  const [meta, setMeta] = useState<BoardMeta | null>(null);
  const [jobs, setJobs] = useState<BoardJob[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };

  useEffect(() => { document.title = "Jobs — Mateng"; fetchBoardMeta().then(setMeta).catch(() => setMeta({ total: 0, companies: [], locations: [], types: [] })); }, []);
  // Typing searches after a short pause
  useEffect(() => { const t = setTimeout(() => { if (qInput !== q) setParam({ q: qInput.trim() }); }, 350); return () => clearTimeout(t); }, [qInput]);
  useEffect(() => { const t = setTimeout(() => { if (locInput !== loc) setParam({ loc: locInput.trim() }); }, 350); return () => clearTimeout(t); }, [locInput]);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError(null);
    fetchBoard({ q, location: loc, type, mode, company, limit: PAGE_SIZE, offset: 0 })
      .then((r) => { if (alive) { setJobs(r.jobs); setTotal(r.total); } })
      .catch((e) => { if (alive) setError(e.message); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [q, loc, type, mode, company]);

  const loadMore = async () => {
    setMore(true);
    try { const r = await fetchBoard({ q, location: loc, type, mode, company, limit: PAGE_SIZE, offset: jobs.length }); setJobs((j) => [...j, ...r.jobs]); }
    finally { setMore(false); }
  };

  const activeCompany = meta?.companies.find((c) => c.id === company);
  const filtersOn = [q, loc, type, mode, company].filter(Boolean).length;
  const types = useMemo(() => EMPLOYMENT_TYPES.filter((t) => !meta || meta.types.includes(t)), [meta]);
  const clearAll = () => { setParams(new URLSearchParams(), { replace: true }); setQInput(""); setLocInput(""); };

  const Filters = (
    <div className="space-y-6">
      <div>
        <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Job type</div>
        <div className="flex flex-wrap gap-2">{types.map((t) => <Chip key={t} on={type === t} onClick={() => setParam({ type: type === t ? "" : t })}>{t}</Chip>)}</div>
      </div>
      <div>
        <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Work mode</div>
        <div className="flex flex-wrap gap-2">{WORK_MODES.map((m) => <Chip key={m} on={mode === m} onClick={() => setParam({ mode: mode === m ? "" : m })}>{m}</Chip>)}</div>
      </div>
      {meta && meta.locations.length > 0 && (
        <div>
          <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Popular places</div>
          <div className="flex flex-wrap gap-2">{meta.locations.map((l) => (
            <Chip key={l.name} on={loc.toLowerCase() === l.name.toLowerCase()} onClick={() => { const v = loc.toLowerCase() === l.name.toLowerCase() ? "" : l.name; setLocInput(v); setParam({ loc: v }); }}>
              {l.name} <span className="opacity-50">{l.n}</span>
            </Chip>
          ))}</div>
        </div>
      )}
      {meta && meta.companies.length > 0 && (
        <div>
          <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/50">Companies hiring</div>
          <div className="space-y-1">
            {meta.companies.slice(0, 12).map((c) => (
              <button key={c.id} onClick={() => setParam({ company: company === c.id ? "" : c.id })}
                className={cx("flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition", company === c.id ? "bg-[#173B2E]/[0.07] ring-1 ring-[#173B2E]/30" : "hover:bg-black/[0.03]")}>
                <CompanyLogo c={c} size={30} />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#132A20]">{c.name}</span>
                <span className="text-xs text-[#132A20]/45">{c.jobs}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const myApps = useMemo(() => savedApplications().length, []);

  return (
    <div className="bg-[#FAF8F3]">
      {/* ── Hero ── */}
      <section className="relative overflow-hidden bg-[#173B2E] text-white">
        <div className="pointer-events-none absolute -right-20 -top-28 h-80 w-80 rounded-full bg-white/[0.06]" />
        <div className="pointer-events-none absolute -bottom-36 left-10 h-72 w-72 rounded-full bg-[#F2C14E]/[0.10]" />
        <div className="relative mx-auto max-w-6xl px-5 pb-14 pt-12 sm:px-8 sm:pt-16">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-[#F2C14E] ring-1 ring-white/15">
            <Briefcase className="h-3.5 w-3.5" />{meta ? `${meta.total} open job${meta.total === 1 ? "" : "s"}` : "Jobs"}{meta?.companies.length ? ` · ${meta.companies.length} compan${meta.companies.length === 1 ? "y" : "ies"} hiring` : ""}
          </div>
          <h1 className="mt-4 max-w-2xl text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">Find your next job <span className="text-[#F2C14E]">near you</span></h1>
          <p className="mt-3 max-w-xl text-white/70">Jobs from local shops and businesses. Apply in two minutes — no account needed.</p>

          <div className="mt-8 flex flex-col gap-2 rounded-2xl bg-white p-2 shadow-2xl sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#132A20]/35" />
              <Input value={qInput} onChange={(e) => setQInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && setParam({ q: qInput.trim() })}
                placeholder="Job title, skill or company" className="h-12 border-0 pl-12 text-base text-[#132A20] shadow-none focus-visible:ring-0" />
            </div>
            <div className="relative flex-1 border-t border-black/[0.06] sm:border-l sm:border-t-0">
              <MapPin className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-[#132A20]/35" />
              <Input value={locInput} onChange={(e) => setLocInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && setParam({ loc: locInput.trim() })}
                placeholder="City or area" className="h-12 border-0 pl-12 text-base text-[#132A20] shadow-none focus-visible:ring-0" />
            </div>
            <Button onClick={() => setParam({ q: qInput.trim(), loc: locInput.trim() })} className="h-12 rounded-xl bg-[#F2C14E] px-7 text-base font-bold text-[#132A20] hover:bg-[#e9b53a]">Search</Button>
          </div>

          {/* Track an application someone already sent */}
          <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <span className="text-white/60">Already applied?</span>
            <Link to="/application" className="group inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/15">
              <ClipboardCheck className="h-4 w-4 text-[#F2C14E]" />
              Track my application
              {myApps > 0 && <span className="rounded-full bg-[#F2C14E] px-2 py-0.5 text-xs font-bold text-[#132A20]">{myApps}</span>}
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </Link>
            <span className="text-white/45">Check your status or withdraw.</span>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
        <div className="grid gap-8 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* Filters (desktop) */}
          <aside className="hidden lg:block"><div className="sticky top-24">{Filters}</div></aside>

          <main>
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <h2 className="mr-auto text-lg font-bold text-[#132A20]">
                {loading ? "Searching…" : `${total} job${total === 1 ? "" : "s"}`}{activeCompany ? ` at ${activeCompany.name}` : ""}{loc ? ` in ${loc}` : ""}
              </h2>
              <Button variant="outline" size="sm" className="bg-white lg:hidden" onClick={() => setFiltersOpen((v) => !v)}>
                <SlidersHorizontal className="mr-1.5 h-4 w-4" />Filters{filtersOn ? ` · ${filtersOn}` : ""}
              </Button>
              {filtersOn > 0 && <button onClick={clearAll} className="flex items-center gap-1 text-sm font-semibold text-[#173B2E] hover:underline"><X className="h-3.5 w-3.5" />Clear all</button>}
            </div>
            {filtersOpen && <div className="mb-5 rounded-2xl border border-black/[0.06] bg-white p-5 lg:hidden">{Filters}</div>}

            {activeCompany && (
              <Link to={`/careers/${activeCompany.id}`} className="mb-4 flex items-center gap-3 rounded-2xl border border-black/[0.06] bg-white p-4 transition hover:shadow-md">
                <CompanyLogo c={activeCompany} size={40} />
                <div className="min-w-0 flex-1"><div className="font-semibold text-[#132A20]">{activeCompany.name}</div>{activeCompany.address && <div className="truncate text-xs text-[#132A20]/55">{activeCompany.address}</div>}</div>
                <span className="flex items-center gap-1 text-sm font-semibold text-[#173B2E]">Careers page<ArrowRight className="h-4 w-4" /></span>
              </Link>
            )}

            {error ? (
              <div className="rounded-2xl bg-white p-10 text-center text-sm text-[#132A20]/60">{error}</div>
            ) : loading ? (
              <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-48 animate-pulse rounded-2xl bg-white" />)}</div>
            ) : jobs.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-black/[0.08] bg-white/70 px-6 py-16 text-center">
                <Search className="mx-auto h-9 w-9 text-[#132A20]/30" />
                <p className="mt-3 font-semibold text-[#132A20]">{filtersOn ? "No jobs match your search" : "No jobs posted yet"}</p>
                <p className="mt-1 text-sm text-[#132A20]/55">{filtersOn ? "Try a different word or place." : "Check back soon — new jobs appear here as companies post them."}</p>
                {filtersOn > 0 && <Button variant="outline" className="mt-4" onClick={clearAll}>Show all jobs</Button>}
              </div>
            ) : (
              <>
                <div className="grid gap-4 md:grid-cols-2">{jobs.map((j) => <JobCard key={j.id} job={j} />)}</div>
                {jobs.length < total && (
                  <div className="mt-6 text-center">
                    <Button variant="outline" className="h-11 rounded-xl bg-white px-6" onClick={loadMore} disabled={more}>
                      {more ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Show more jobs ({total - jobs.length} more)
                    </Button>
                  </div>
                )}
              </>
            )}

            {/* For employers */}
            <div className="mt-10 flex flex-col items-start gap-4 rounded-3xl bg-white p-6 ring-1 ring-black/[0.05] sm:flex-row sm:items-center">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#F2C14E]/25"><Megaphone className="h-6 w-6 text-[#173B2E]" /></div>
              <div className="flex-1">
                <div className="font-bold text-[#132A20]">Hiring for your business?</div>
                <p className="text-sm text-[#132A20]/60">Post a job free with Mateng — get an application form, a poster to share, and a list to track applicants.</p>
              </div>
              <Button onClick={() => navigate(user ? "/hr/new" : "/auth")} className="h-11 rounded-xl bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]">
                <Building2 className="mr-1.5 h-4 w-4" />Post a job
              </Button>
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}