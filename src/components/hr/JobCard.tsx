// 📁 invoicenov2/src/components/hr/JobCard.tsx
// A job on the public board / careers page / home page: company, title, place, pay, type, posted, deadline.
import { Link } from "react-router-dom";
import { ArrowUpRight, Briefcase, Clock, MapPin, Users } from "lucide-react";
import { salaryText } from "@/lib/jobPoster";
import { closesIn, isFresh, postedAgo, type BoardCompany, type BoardJob } from "@/lib/jobBoard";
import { cx } from "@/components/hr/HrUi";

export function CompanyLogo({ c, size = 44 }: { c: Pick<BoardCompany, "name" | "logo">; size?: number }) {
  return c.logo
    ? <img src={c.logo} alt="" loading="lazy" className="shrink-0 rounded-xl border border-black/[0.06] bg-white object-contain p-0.5" style={{ width: size, height: size }} />
    : <div className="flex shrink-0 items-center justify-center rounded-xl bg-[#173B2E] font-extrabold text-[#F2C14E]" style={{ width: size, height: size, fontSize: size * 0.42 }}>{(c.name || "C").trim().charAt(0).toUpperCase()}</div>;
}

export default function JobCard({ job, showCompany = true, compact }: { job: BoardJob; showCompany?: boolean; compact?: boolean }) {
  const sal = salaryText(job as any);
  const soon = closesIn(job.last_date);
  const accent = /^#[0-9a-f]{6}$/i.test(job.accent ?? "") ? job.accent! : "#173B2E";
  const skills = (job.skills ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean).slice(0, compact ? 2 : 4);
  return (
    <Link to={`/apply/${job.token}`}
      className="group relative flex flex-col rounded-2xl border border-black/[0.07] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:-translate-y-0.5 hover:border-black/[0.12] hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]">
      <span className="absolute left-0 top-5 h-8 w-1 rounded-r-full opacity-0 transition group-hover:opacity-100" style={{ background: accent }} />
      <div className="flex items-start gap-3">
        {showCompany && <CompanyLogo c={job.company} />}
        <div className="min-w-0 flex-1">
          {showCompany && <div className="truncate text-sm font-medium text-[#132A20]/60">{job.company.name}</div>}
          <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-[#132A20] group-hover:text-[#173B2E]">{job.title}</h3>
        </div>
        {isFresh(job.posted_at) && <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">New</span>}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-[#132A20]/65">
        {job.location && <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" />{job.location}{job.work_mode && job.work_mode !== "On-site" ? ` · ${job.work_mode}` : ""}</span>}
        {job.employment_type && <span className="flex items-center gap-1.5"><Briefcase className="h-3.5 w-3.5" />{job.employment_type}</span>}
        {(job.openings ?? 1) > 1 && <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5" />{job.openings} openings</span>}
      </div>

      {sal && <div className="mt-3 text-[15px] font-bold text-[#132A20]">{sal}</div>}
      {!compact && job.summary && <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[#132A20]/60">{job.summary}</p>}
      {skills.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">{skills.map((s) => <span key={s} className="rounded-md bg-[#FAF8F3] px-2 py-0.5 text-xs font-medium text-[#132A20]/70">{s}</span>)}</div>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-4 text-xs text-[#132A20]/45">
        <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{postedAgo(job.posted_at)}</span>
        {soon ? <span className="font-semibold text-amber-700">{soon}</span>
          : <span className={cx("flex items-center gap-0.5 font-semibold text-[#173B2E] transition", "opacity-0 group-hover:opacity-100")}>Apply<ArrowUpRight className="h-3.5 w-3.5" /></span>}
      </div>
    </Link>
  );
}