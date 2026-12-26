// 📁 invoicenov2/src/pages/CompanyCareers.tsx
// A company's public careers page — /careers/:companyId (no login).
// Company header (logo, name, address, contacts), its open jobs (only those shown publicly), share button,
// and a link to all jobs on the board.
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import { ArrowLeft, Briefcase, Loader2, Mail, MapPin, Phone, Search, Share2 } from "lucide-react";
import JobCard, { CompanyLogo } from "@/components/hr/JobCard";
import { fetchCareers, type BoardCompany, type BoardJob } from "@/lib/jobBoard";

export default function CompanyCareers() {
  const { companyId } = useParams<{ companyId: string }>();
  const [data, setData] = useState<{ company: BoardCompany; jobs: BoardJob[] } | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ready">("loading");
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!companyId || !/^[0-9a-f-]{36}$/i.test(companyId)) { setState("missing"); return; }
    fetchCareers(companyId)
      .then((d) => { if (!d) { setState("missing"); return; } setData(d); setState("ready"); document.title = `Careers — ${d.company.name}`; })
      .catch(() => setState("missing"));
  }, [companyId]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.jobs ?? []).filter((j) => !s || [j.title, j.department, j.location, j.skills].some((v) => (v ?? "").toLowerCase().includes(s)));
  }, [data, q]);
  const departments = useMemo(() => [...new Set((data?.jobs ?? []).map((j) => j.department).filter(Boolean))] as string[], [data]);

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: `Careers at ${data?.company.name}`, url });
      else { await navigator.clipboard.writeText(url); toast({ title: "Link copied" }); }
    } catch { /* cancelled */ }
  };

  if (state === "loading") return <div className="flex min-h-[60vh] items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-[#173B2E]" /></div>;
  if (state === "missing" || !data) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center px-6 text-center">
        <div><Briefcase className="mx-auto h-10 w-10 text-[#132A20]/30" /><h1 className="mt-3 text-xl font-bold text-[#132A20]">Company not found</h1>
          <p className="mt-1 text-sm text-[#132A20]/60">This careers page doesn't exist.</p>
          <Link to="/jobs" className="mt-4 inline-block font-semibold text-[#173B2E] hover:underline">Browse all jobs →</Link></div>
      </div>
    );
  }
  const c = data.company;

  return (
    <div className="bg-[#FAF8F3]">
      <section className="border-b border-black/[0.06] bg-white">
        <div className="mx-auto max-w-5xl px-5 pb-8 pt-6 sm:px-8">
          <Link to="/jobs" className="inline-flex items-center gap-1 text-sm font-medium text-[#132A20]/55 hover:text-[#132A20]"><ArrowLeft className="h-4 w-4" />All jobs</Link>
          <div className="mt-5 flex flex-wrap items-center gap-5">
            <CompanyLogo c={c} size={76} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold uppercase tracking-[0.16em] text-[#173B2E]/60">Careers</div>
              <h1 className="text-3xl font-extrabold tracking-tight text-[#132A20] sm:text-4xl">{c.name}</h1>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#132A20]/60">
                {c.address && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{c.address}</span>}
                {c.phone && <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 hover:text-[#132A20]"><Phone className="h-3.5 w-3.5" />{c.phone}</a>}
                {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 hover:text-[#132A20]"><Mail className="h-3.5 w-3.5" />{c.email}</a>}
              </div>
            </div>
            <Button variant="outline" onClick={share}><Share2 className="mr-1.5 h-4 w-4" />Share</Button>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <h2 className="mr-auto text-xl font-bold text-[#132A20]">{data.jobs.length} open position{data.jobs.length === 1 ? "" : "s"}</h2>
          {data.jobs.length > 3 && (
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/35" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search these jobs" className="h-10 rounded-xl bg-white pl-9" />
            </div>
          )}
        </div>
        {departments.length > 1 && !q && <p className="mb-4 text-sm text-[#132A20]/55">Teams hiring: {departments.join(" · ")}</p>}

        {data.jobs.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-black/[0.08] bg-white/70 px-6 py-16 text-center">
            <Briefcase className="mx-auto h-9 w-9 text-[#132A20]/30" />
            <p className="mt-3 font-semibold text-[#132A20]">No open positions right now</p>
            <p className="mt-1 text-sm text-[#132A20]/55">Please check back later{c.email ? `, or send your resume to ${c.email}` : ""}.</p>
          </div>
        ) : shown.length === 0 ? (
          <p className="rounded-2xl bg-white p-10 text-center text-sm text-[#132A20]/55">No jobs match “{q}”.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">{shown.map((j) => <JobCard key={j.id} job={j} showCompany={false} />)}</div>
        )}

        <div className="mt-10 text-center text-sm text-[#132A20]/50">
          Looking for something else? <Link to="/jobs" className="font-semibold text-[#173B2E] hover:underline">Browse all jobs on Mateng</Link>
        </div>
      </div>
    </div>
  );
}