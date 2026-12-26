// 📁 invoicenov2/src/pages/JobApply.tsx
// Public job application page — /apply/:token (no login).
// Company header, the job (pay, details, requirements), and the application form the company set up
// (fields off / optional / required, custom questions, resume upload). Phones get a sticky "Apply now" bar.
// Also: who to contact about the job (call / WhatsApp / email), a banner + section with more jobs from the
// same company and similar jobs elsewhere (only jobs that are on the public job board).
// After applying: a private tracking link (/application/<token>) to check the application or withdraw it.
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Briefcase, CalendarClock, Check, CheckCircle2, Link2, Loader2, Mail, MapPin, MessageCircle, Phone, Search, Share2 } from "lucide-react";
import JobCard from "@/components/hr/JobCard";
import { fetchRelated, postedAgo, type RelatedJobs } from "@/lib/jobBoard";
import { lines, salaryText } from "@/lib/jobPoster";
import { formConfig, niceDate, todayYmd, uploadResume, type FormQuestion } from "@/lib/hrApplicants";
import ApplyForm, { type ApplyPayload } from "@/components/hr/ApplyForm";
import { rememberApplication, trackPath, trackUrl } from "@/lib/applicationTracking";

type PublicJob = {
  id: string; title: string; department?: string; employment_type?: string; work_mode?: string; location?: string; openings?: number;
  salary_min?: number; salary_max?: number; salary_period?: string; show_salary?: boolean; experience?: string; qualification?: string;
  description?: string; responsibilities?: string; requirements?: string; benefits?: string; skills?: string; how_to_apply?: string;
  last_date?: string; accent?: string; ref_no?: string; resume_required?: boolean; accepting: boolean;
  form_fields?: Record<string, string>; form_questions?: FormQuestion[];
  company: { id?: string | null; name?: string; address?: string; phone?: string; email?: string; logo?: string };
  listed?: boolean;
  contact?: { name?: string | null; phone?: string | null; email?: string | null };
};

// Indian mobiles without a country code get +91 for WhatsApp
const waNumber = (p: string) => { let d = p.replace(/\D/g, ""); if (d.length === 10) d = `91${d}`; else if (d.length === 11 && d.startsWith("0")) d = `91${d.slice(1)}`; return d; };

// Headings use the same system font as the rest of the app (no extra font to load).
const DISPLAY = {} as const;
const GOLD = "#F2C14E";

function List({ title, items, accent }: { title: string; items: string[]; accent: string }) {
  if (!items.length) return null;
  return (
    <section>
      <h2 className="text-xl font-bold text-[#132A20]" style={DISPLAY}>{title}</h2>
      <ul className="mt-3 space-y-2">
        {items.map((i, n) => (
          <li key={n} className="flex gap-3 text-[16px] leading-[1.65] text-[#132A20]/85">
            <span className="mt-[13px] h-[2px] w-3 shrink-0" style={{ background: accent }} />{i}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One fact in the hero row: small plain label, large value */
function Fact({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="min-w-0 py-1 sm:border-l sm:border-white/20 sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
      <dt className="text-[13px] text-white/65">{label}</dt>
      <dd className={`mt-0.5 text-lg font-semibold leading-snug sm:text-xl ${strong ? "text-[#F2C14E]" : "text-white"}`} style={DISPLAY}>{value}</dd>
    </div>
  );
}

export default function JobApply() {
  const { token } = useParams<{ token: string }>();
  const [job, setJob] = useState<PublicJob | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "ready" | "sent">("loading");
  const [firstName, setFirstName] = useState("");
  const [related, setRelated] = useState<RelatedJobs | null>(null);
  const [copied, setCopied] = useState(false);
  const [trackToken, setTrackToken] = useState<string | null>(null);
  const [trackCopied, setTrackCopied] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!token || !/^[0-9a-f-]{36}$/i.test(token)) { setState("missing"); return; }
    // Opening another job from "More jobs" reuses this page: start fresh at the top
    setState("loading"); setRelated(null); window.scrollTo({ top: 0 });
    (async () => {
      const [{ data, error }, rel] = await Promise.all([
        (supabase as any).rpc("hr_public_job", { p_token: token }),
        fetchRelated(token).catch(() => null),
      ]);
      if (error || !data) { setState("missing"); return; }
      setJob(data as PublicJob);
      setRelated(rel);
      document.title = `${data.title} — ${data.company?.name ?? "Careers"}`;
      setState("ready");
    })();
  }, [token]);

  const submit = async (payload: ApplyPayload, file: File | null) => {
    let resume_path: string | null = null;
    if (file) resume_path = await uploadResume(token!, file);
    const { data, error } = await (supabase as any).rpc("hr_submit_application", {
      p_token: token, p: { ...payload, resume_path, resume_name: file?.name ?? null, resume_size: file?.size ?? null },
    });
    if (error) throw new Error(error.message);
    // Private link to check the application later (older databases don't send one)
    const track: string | null = data?.track ?? null;
    setTrackToken(track);
    if (track && job) rememberApplication({ track, job_title: job.title, company: job.company?.name ?? null, applied_at: new Date().toISOString() });
    setFirstName(payload.full_name.split(" ")[0]);
    setState("sent");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (state === "loading") return <div className="flex min-h-screen items-center justify-center bg-white"><Loader2 className="h-7 w-7 animate-spin text-[#173B2E]" /></div>;
  if (state === "missing" || !job) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white px-6 text-center">
        <div className="max-w-sm">
          <Briefcase className="mx-auto h-10 w-10 text-[#132A20]/30" />
          <h1 className="mt-4 text-2xl font-bold text-[#132A20]" style={DISPLAY}>This job link doesn't work</h1>
          <p className="mt-2 text-[15px] text-[#132A20]/60">The job may have been removed. Ask the company for a new link, or look through the jobs that are open now.</p>
          <Link to="/jobs" className="mt-6 inline-flex h-12 items-center gap-2 rounded-lg bg-[#132A20] px-6 font-semibold text-white"><Search className="h-4 w-4" />Browse all jobs</Link>
        </div>
      </div>
    );
  }

  const accent = /^#[0-9a-f]{6}$/i.test(job.accent ?? "") ? job.accent! : "#173B2E";
  const co = job.company ?? {};
  const sal = salaryText(job as any);
  const fields = formConfig({ form_fields: job.form_fields, resume_required: job.resume_required });
  const daysLeft = job.last_date ? Math.round((new Date(`${job.last_date}T00:00:00`).getTime() - new Date(`${todayYmd()}T00:00:00`).getTime()) / 86400000) : null;
  const skills = (job.skills ?? "").split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  const contact = job.contact ?? {};
  const hasContact = !!(contact.phone || contact.email);
  const companyMore = related?.company_total ?? 0, similarMore = related?.similar_total ?? 0;
  const moreCount = companyMore + similarMore;
  const boardTotal = related?.board_total ?? 0;
  const toMore = () => moreRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  // Sharing this job: the phone's share sheet where there is one, otherwise WhatsApp / copy link
  const pageUrl = window.location.href.split("#")[0];
  const shareText = `${co.name ?? "A company"} is hiring: ${job.title}${job.location ? ` in ${job.location}` : ""}${sal ? ` (${sal})` : ""}. Apply here:`;
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const nativeShare = () => navigator.share({ title: job.title, text: shareText, url: pageUrl }).catch(() => {});
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(pageUrl); } catch { window.prompt("Copy this link:", pageUrl); return; }
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const openings = job.openings ?? 1;
  const facts = [
    sal && { label: "Pay", value: sal, strong: true },
    job.location && { label: "Where", value: job.location },
    (job.employment_type || job.work_mode) && { label: "Job type", value: [job.employment_type, job.work_mode].filter(Boolean).join(", ") },
    job.experience && { label: "Experience", value: job.experience },
    job.qualification && { label: "Qualification", value: job.qualification },
    job.last_date && job.accepting && { label: "Apply by", value: `${niceDate(job.last_date)}${daysLeft != null && daysLeft <= 7 ? (daysLeft === 0 ? " (today)" : ` (${daysLeft} day${daysLeft === 1 ? "" : "s"} left)`) : ""}` },
  ].filter(Boolean) as { label: string; value: string; strong?: boolean }[];
  // "Hiring 2 people for Sales, posted 3 days ago"
  const intro = `${openings > 1 ? `Hiring ${openings} people` : "Hiring now"}${job.department ? ` for ${job.department}` : ""}${(job as any).posted_at ? `, posted ${postedAgo((job as any).posted_at)}` : ""}`;

  return (
    <div className="min-h-screen bg-white pb-24 text-[#132A20] lg:pb-0">
      {/* ── Top bar: company, and the way to every other job ── */}
      <div className="border-b border-[#E7E3D8] bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3.5 sm:px-8">
          {co.logo ? <img src={co.logo} alt="" className="h-11 w-11 rounded-lg border border-[#E7E3D8] object-contain p-0.5" />
            : <div className="flex h-11 w-11 items-center justify-center rounded-lg text-lg font-bold text-white" style={{ background: accent, ...DISPLAY }}>{(co.name ?? "C").charAt(0)}</div>}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[17px] font-bold leading-tight" style={DISPLAY}>{co.name ?? "Careers"}</div>
            {co.address && <div className="truncate text-[13px] text-[#132A20]/55">{co.address}</div>}
          </div>
          {moreCount > 0 && (
            <button onClick={toMore} className="hidden h-11 rounded-lg px-4 text-[15px] font-semibold text-[#132A20] underline-offset-4 hover:underline md:block">
              See {moreCount} related job{moreCount === 1 ? "" : "s"}
            </button>
          )}
          {/* Always shown: every job page links to the full job board */}
          <Link to="/jobs" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-lg bg-[#132A20] px-4 text-[15px] font-semibold text-white hover:bg-[#1d3d2f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#132A20] sm:px-5 sm:text-base">
              <Search className="h-[18px] w-[18px]" /><span className="sm:hidden">All jobs</span><span className="hidden sm:inline">Browse all jobs</span>
          </Link>
        </div>
      </div>

      {/* ── Hero: the job, set large, and the facts people decide on ── */}
      <header className="text-white" style={{ background: accent }}>
        <div className="mx-auto max-w-6xl px-5 pb-10 pt-10 sm:px-8 sm:pb-14 sm:pt-16">
          <p className="text-[15px] text-white/75">
            {job.accepting ? intro : "Applications for this job have closed"}
          </p>
          <h1 className="mt-3 max-w-4xl text-[44px] font-extrabold leading-[0.98] tracking-[-0.02em] sm:text-[76px]" style={DISPLAY}>{job.title}</h1>
          {facts.length > 0 && (
            <dl className="mt-9 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/20 pt-6 sm:flex sm:flex-wrap sm:gap-x-6 sm:gap-y-4">
              {facts.map((f) => <Fact key={f.label} {...f} />)}
            </dl>
          )}
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-10 px-5 py-10 sm:px-8 sm:py-14 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-14">
        {/* ── About the job ── */}
        <article className="min-w-0 max-w-[68ch] space-y-9">
          {job.description && <p className="whitespace-pre-line text-[18px] leading-[1.7] text-[#132A20]/90">{job.description}</p>}
          <List title="What you'll do" items={lines(job.responsibilities)} accent={accent} />
          <List title="What you need" items={lines(job.requirements)} accent={accent} />
          {skills.length > 0 && (
            <section>
              <h2 className="text-xl font-bold" style={DISPLAY}>Skills that help</h2>
              <p className="mt-3 text-[16px] leading-[1.7] text-[#132A20]/85">{skills.join(", ")}</p>
            </section>
          )}
          <List title="What we offer" items={lines(job.benefits)} accent={accent} />
          {job.how_to_apply && (
            <section className="border-l-[3px] pl-4" style={{ borderColor: accent }}>
              <h2 className="text-base font-bold" style={DISPLAY}>Before you apply</h2>
              <p className="mt-1 text-[15px] leading-relaxed text-[#132A20]/80">{job.how_to_apply}</p>
            </section>
          )}

          {/* Contact */}
          {hasContact && (
            <section className="border-t border-[#E7E3D8] pt-8">
              <h2 className="text-xl font-bold" style={DISPLAY}>Questions before you apply?</h2>
              <p className="mt-1 text-[15px] text-[#132A20]/65">
                {contact.name ? <><b className="font-semibold text-[#132A20]">{contact.name}</b> at {co.name ?? "the company"} can help.</> : `${co.name ?? "The company"} can help.`}
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                {contact.phone && (
                  <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-12 items-center gap-2.5 rounded-lg border border-[#D9D4C6] px-4 font-semibold hover:border-[#132A20]">
                    <Phone className="h-[18px] w-[18px]" style={{ color: accent }} />Call {contact.phone}
                  </a>
                )}
                {contact.phone && (
                  <a href={`https://wa.me/${waNumber(contact.phone)}?text=${encodeURIComponent(`Hi, I'm interested in the ${job.title} job${co.name ? ` at ${co.name}` : ""}.`)}`} target="_blank" rel="noopener noreferrer"
                    className="inline-flex h-12 items-center gap-2.5 rounded-lg bg-[#1FA855] px-4 font-semibold text-white hover:bg-[#178f47]">
                    <MessageCircle className="h-[18px] w-[18px]" />WhatsApp
                  </a>
                )}
                {contact.email && (
                  <a href={`mailto:${contact.email}?subject=${encodeURIComponent(`About the ${job.title} job${job.ref_no ? ` (${job.ref_no})` : ""}`)}`}
                    className="inline-flex h-12 max-w-full items-center gap-2.5 rounded-lg border border-[#D9D4C6] px-4 font-semibold hover:border-[#132A20]">
                    <Mail className="h-[18px] w-[18px] shrink-0" style={{ color: accent }} /><span className="truncate">{contact.email}</span>
                  </a>
                )}
              </div>
              {co.address && <p className="mt-4 flex items-start gap-2 text-sm text-[#132A20]/55"><MapPin className="mt-0.5 h-4 w-4 shrink-0" />{co.address}</p>}
            </section>
          )}
          {/* Share */}
          <section className={hasContact ? "" : "border-t border-[#E7E3D8] pt-8"}>
            <h2 className="text-xl font-bold" style={DISPLAY}>Share this job</h2>
            <p className="mt-1 text-[15px] text-[#132A20]/65">Know someone who would be good for this? Send them the link.</p>
            <div className="mt-4 flex flex-wrap gap-2.5">
              {canNativeShare && (
                <button onClick={nativeShare} className="inline-flex h-12 items-center gap-2.5 rounded-lg bg-[#132A20] px-4 font-semibold text-white hover:bg-[#1d3d2f]">
                  <Share2 className="h-[18px] w-[18px]" />Share
                </button>
              )}
              <a href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${pageUrl}`)}`} target="_blank" rel="noopener noreferrer"
                className="inline-flex h-12 items-center gap-2.5 rounded-lg border border-[#D9D4C6] px-4 font-semibold hover:border-[#132A20]">
                <MessageCircle className="h-[18px] w-[18px] text-[#1FA855]" />Share on WhatsApp
              </a>
              <button onClick={copyLink} className="inline-flex h-12 items-center gap-2.5 rounded-lg border border-[#D9D4C6] px-4 font-semibold hover:border-[#132A20]" aria-live="polite">
                {copied ? <><Check className="h-[18px] w-[18px] text-emerald-600" />Link copied</> : <><Link2 className="h-[18px] w-[18px]" style={{ color: accent }} />Copy link</>}
              </button>
            </div>
          </section>
          {job.ref_no && <p className="text-xs text-[#132A20]/40">Job reference {job.ref_no}</p>}
        </article>

        {/* ── Apply ── */}
        <aside ref={formRef} className="scroll-mt-6 lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-2xl border border-[#E7E3D8] bg-white p-6 shadow-[0_1px_0_#E7E3D8,0_12px_32px_-12px_rgba(19,42,32,0.18)] sm:p-7">
            {state === "sent" ? (
              <div className="py-4 text-center">
                <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-600" />
                <h2 className="mt-4 text-2xl font-bold" style={DISPLAY}>Application sent</h2>
                <p className="mx-auto mt-2 max-w-xs text-[15px] leading-relaxed text-[#132A20]/65">Thank you, {firstName}. {co.name ?? "The company"} has your application for {job.title} and will contact you if you're shortlisted.</p>
                {trackToken && (
                  <div className="mt-5 rounded-xl border border-[#E7E3D8] bg-[#FAF8F3] p-4 text-left">
                    <p className="text-sm font-semibold">Track your application</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#132A20]/60">Save this link — use it to see where your application is, or to withdraw it.</p>
                    <div className="mt-2.5 flex gap-2">
                      <Link to={trackPath(trackToken)} className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white" style={{ background: accent }}>
                        Open tracking page
                      </Link>
                      <button
                        onClick={async () => { try { await navigator.clipboard.writeText(trackUrl(trackToken)); setTrackCopied(true); setTimeout(() => setTrackCopied(false), 2000); } catch { /* ignore */ } }}
                        className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-[#D9D4C6] bg-white px-3 text-sm font-semibold hover:border-[#132A20]" aria-live="polite">
                        {trackCopied ? <><Check className="h-4 w-4 text-emerald-600" />Copied</> : <><Link2 className="h-4 w-4" />Copy link</>}
                      </button>
                    </div>
                    <a href={`https://wa.me/?text=${encodeURIComponent(`My application for ${job.title} at ${co.name ?? "the company"}: ${trackUrl(trackToken)}`)}`}
                      target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-[#132A20]/70 underline underline-offset-4">
                      <MessageCircle className="h-3.5 w-3.5 text-[#1FA855]" />Send the link to myself on WhatsApp
                    </a>
                  </div>
                )}
                {moreCount > 0 && <button onClick={toMore} className="mt-5 text-[15px] font-semibold underline underline-offset-4">See {moreCount} related job{moreCount === 1 ? "" : "s"}</button>}
              </div>
            ) : !job.accepting ? (
              <div className="py-4 text-center">
                <CalendarClock className="mx-auto h-10 w-10 text-[#132A20]/30" />
                <h2 className="mt-3 text-xl font-bold" style={DISPLAY}>Applications have closed</h2>
                <p className="mt-1 text-sm text-[#132A20]/60">This job isn't taking applications any more.</p>
                <Link to="/jobs" className="mt-5 inline-flex h-11 items-center gap-2 rounded-lg bg-[#132A20] px-5 font-semibold text-white"><Search className="h-4 w-4" />Browse open jobs</Link>
                <p className="mt-4 text-xs text-[#132A20]/55">Already applied? <Link to="/application" className="font-semibold underline underline-offset-2">Track your application</Link></p>
              </div>
            ) : (
              <>
                <h2 className="text-2xl font-bold" style={DISPLAY}>Apply for this job</h2>
                <p className="mb-6 mt-1 text-sm text-[#132A20]/55">Takes about 2 minutes. Fields marked <span className="text-red-500">*</span> are needed.</p>
                <ApplyForm fields={fields} questions={job.form_questions} accent={accent} companyName={co.name} onSubmit={submit}
                  footer={job.last_date ? <p className="text-center text-xs text-[#132A20]/45">Applications close on {niceDate(job.last_date)}</p> : null} />
                <p className="mt-4 text-center text-xs text-[#132A20]/55">
                  Already applied? <Link to="/application" className="font-semibold underline underline-offset-2">Track your application</Link>
                </p>
              </>
            )}
          </div>
        </aside>
      </main>

      {/* ── Related jobs ── */}
      {related && moreCount > 0 && (
        <section ref={moreRef} className="scroll-mt-6 border-t border-[#E7E3D8] bg-[#FAF8F3]">
          <div className="mx-auto max-w-6xl space-y-12 px-5 py-12 sm:px-8 sm:py-16">
            {related.company_jobs.length > 0 && (
              <div>
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-[28px] font-extrabold tracking-tight sm:text-[34px]" style={DISPLAY}>More jobs at {co.name ?? "this company"}</h2>
                  {co.id && companyMore > related.company_jobs.length && <Link to={`/careers/${co.id}`} className="text-[15px] font-semibold underline underline-offset-4">See all {companyMore}</Link>}
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{related.company_jobs.map((j) => <JobCard key={j.id} job={j} showCompany={false} compact />)}</div>
              </div>
            )}
            {related.similar.length > 0 && (
              <div>
                <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-[28px] font-extrabold tracking-tight sm:text-[34px]" style={DISPLAY}>{job.location ? `Similar jobs around ${job.location.split(",")[0]}` : "Similar jobs"}</h2>
                  <Link to={`/jobs${job.location ? `?loc=${encodeURIComponent(job.location.split(",")[0])}` : ""}`} className="text-[15px] font-semibold underline underline-offset-4">More like this</Link>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{related.similar.map((j) => <JobCard key={j.id} job={j} compact />)}</div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── Browse all jobs: the big way out (shown on every job page) ── */}
      {(
        <section className="bg-[#132A20] text-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-14 sm:px-8 sm:py-20 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="text-[40px] font-extrabold leading-[1.02] tracking-[-0.02em] sm:text-[64px]" style={DISPLAY}>Not the right job?</h2>
              <p className="mt-4 text-lg leading-relaxed text-white/70 sm:text-xl">
                {boardTotal > 1
                  ? `${boardTotal} jobs are open right now at shops, offices and businesses near you. Apply to any of them in a couple of minutes.`
                  : "See open jobs at shops, offices and businesses near you. Apply to any of them in a couple of minutes."}
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col lg:items-stretch">
              <Link to="/jobs" className="inline-flex h-16 items-center justify-center gap-3 rounded-xl px-9 text-xl font-bold text-[#132A20] hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F2C14E]" style={{ background: GOLD, ...DISPLAY }}>
                <Search className="h-6 w-6" />Browse all jobs
              </Link>
              {co.id && <Link to={`/careers/${co.id}`} className="inline-flex h-14 items-center justify-center rounded-xl border border-white/30 px-7 text-lg font-semibold hover:border-white/60">All jobs at {co.name ?? "this company"}</Link>}
            </div>
          </div>
        </section>
      )}

      <footer className="border-t border-[#E7E3D8] bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 px-5 py-6 text-sm text-[#132A20]/50 sm:px-8">
          <span>{co.name}{co.address ? `, ${co.address}` : ""}</span>
          <span>Job page made with Mateng</span>
        </div>
      </footer>

      {/* Phones: Apply now bar */}
      {state === "ready" && job.accepting && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E7E3D8] bg-white/95 p-3 backdrop-blur lg:hidden">
          <button onClick={() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="h-12 w-full rounded-lg text-base font-bold text-white" style={{ background: accent }}>Apply now</button>
        </div>
      )}
    </div>
  );
}