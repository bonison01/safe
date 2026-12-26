// 📁 invoicenov2/src/pages/TrackApplication.tsx
// Public — applicants track their own job application (no login).
//   /application/:token  one application: where it is (Received → Under review → Shortlisted → Interview → Offer → Hired),
//                        interview date, contact the company, copy the link, and Withdraw (with an optional reason).
//   /application         find your applications: the ones made on this device, or by email + phone.
// The applicant never sees notes, ratings, salary or anything about other applicants (see hr_track_application()).
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle, ArrowRight, Briefcase, CalendarClock, Check, CheckCircle2, Copy, Loader2, Mail, MapPin, Phone, Search, Undo2, XCircle,
} from "lucide-react";
import {
  STAGE_INFO, STEPS, fetchApplication, findApplications, forgetApplication, isUuid, rememberApplication, savedApplications,
  trackPath, trackUrl, withdrawApplication, type FoundApplication, type SavedApplication, type TrackedApplication,
} from "@/lib/applicationTracking";

const INK = "#132A20";
const niceDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
const niceDateTime = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
const waNumber = (p: string) => { let d = p.replace(/\D/g, ""); if (d.length === 10) d = `91${d}`; return d; };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#132A20]">
      <header className="border-b border-[#E7E3D8] bg-white">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-5">
          <Link to="/jobs" className="text-sm font-semibold text-[#132A20]/70 hover:text-[#132A20]">← All jobs</Link>
          <Link to="/application" className="text-sm font-semibold text-[#132A20]/70 hover:text-[#132A20]">Track an application</Link>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8 sm:py-12">{children}</main>
    </div>
  );
}

export default function TrackApplication() {
  const { token } = useParams<{ token?: string }>();
  return token ? <OneApplication token={token} /> : <FindApplications />;
}

// ── One application ──────────────────────────────────────────────────────────
function OneApplication({ token }: { token: string }) {
  const [app, setApp] = useState<TrackedApplication | null>(null);
  const [state, setState] = useState<"loading" | "missing" | "error" | "ready">("loading");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Withdraw
  const [wOpen, setWOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sure, setSure] = useState(false);
  const [wBusy, setWBusy] = useState(false);
  const [wError, setWError] = useState("");

  const load = async () => {
    if (!isUuid(token)) { setState("missing"); return; }
    try {
      const a = await fetchApplication(token);
      if (!a) { setState("missing"); return; }
      setApp(a);
      setState("ready");
      document.title = `Your application — ${a.job.title}`;
      rememberApplication({ track: token, job_title: a.job.title, company: a.company.name, applied_at: a.applied_at });
    } catch (e: any) {
      setError(e?.message ?? "Something went wrong."); setState("error");
    }
  };
  useEffect(() => { setState("loading"); load(); }, [token]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(trackUrl(token)); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* ignore */ }
  };

  const withdraw = async () => {
    if (!sure || wBusy) return;
    setWBusy(true); setWError("");
    try { await withdrawApplication(token, reason); setWOpen(false); await load(); }
    catch (e: any) { setWError(e?.message ?? "Couldn't withdraw. Please try again."); }
    finally { setWBusy(false); }
  };

  if (state === "loading") return <Shell><div className="flex justify-center py-24"><Loader2 className="h-7 w-7 animate-spin text-[#173B2E]" /></div></Shell>;
  if (state !== "ready" || !app) {
    return (
      <Shell>
        <div className="rounded-2xl border border-[#E7E3D8] bg-white p-8 text-center">
          <Search className="mx-auto h-10 w-10 text-[#132A20]/25" />
          <h1 className="mt-4 text-2xl font-bold">{state === "error" ? "Couldn't open this application" : "We couldn't find this application"}</h1>
          <p className="mx-auto mt-2 max-w-sm text-[15px] text-[#132A20]/60">
            {state === "error" ? error : "The link may be incomplete. You can find your application with the email and phone number you applied with."}
          </p>
          <Link to="/application" className="mt-6 inline-flex h-12 items-center gap-2 rounded-lg bg-[#132A20] px-6 font-semibold text-white">
            <Search className="h-4 w-4" />Find my application
          </Link>
        </div>
      </Shell>
    );
  }

  const accent = /^#[0-9a-f]{6}$/i.test(app.job.accent ?? "") ? app.job.accent! : "#173B2E";
  const info = STAGE_INFO[app.stage] ?? STAGE_INFO.received;
  const closed = app.stage === "not_selected" || app.stage === "withdrawn";
  const step = STEPS.findIndex((s) => s.stage === app.stage);
  const co = app.company;

  return (
    <Shell>
      {/* Company + job */}
      <div className="flex items-center gap-3">
        {co.logo ? (
          <img src={co.logo} alt="" className="h-12 w-12 rounded-xl border border-[#E7E3D8] bg-white object-contain p-1" />
        ) : (
          <span className="flex h-12 w-12 items-center justify-center rounded-xl text-lg font-bold text-white" style={{ background: accent }}>
            {(co.name ?? "?").trim().charAt(0).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-[#132A20]/60">{co.name ?? "Company"}</p>
          <p className="text-xs uppercase tracking-[0.12em] text-[#132A20]/45">Your application</p>
        </div>
      </div>
      <h1 className="mt-5 text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl">{app.job.title}</h1>
      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[15px] text-[#132A20]/60">
        {app.job.location && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" />{app.job.location}</span>}
        <span>Applied {niceDate(app.applied_at)}</span>
        {app.job.ref_no && <span>Ref. {app.job.ref_no}</span>}
      </p>

      {/* Where it is */}
      <section className="mt-6 rounded-2xl border border-[#E7E3D8] bg-white p-5 shadow-[0_1px_0_#E7E3D8] sm:p-6">
        <p className="text-sm text-[#132A20]/60">Hi {app.first_name},</p>
        <div className="mt-2 flex items-start gap-3">
          {app.stage === "hired" ? <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            : closed ? <XCircle className="mt-0.5 h-6 w-6 shrink-0 text-[#132A20]/40" />
              : <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: accent, boxShadow: `0 0 0 5px ${accent}22` }} />}
          <div>
            <h2 className="text-xl font-bold">{info.label}</h2>
            <p className="mt-1 text-[15px] leading-relaxed text-[#132A20]/70">{info.text}</p>
          </div>
        </div>

        {app.stage === "interview" && app.interview_at && (
          <p className="mt-4 flex items-center gap-2 rounded-xl px-3.5 py-3 text-[15px] font-semibold" style={{ background: `${accent}12`, color: accent }}>
            <CalendarClock className="h-5 w-5" />Interview: {niceDateTime(app.interview_at)}
          </p>
        )}

        {/* Steps */}
        {!closed && (
          <ol className="mt-6 grid grid-cols-6 gap-1.5" aria-label="Progress">
            {STEPS.map((s, i) => {
              const done = i <= step;
              return (
                <li key={s.stage} className="min-w-0" aria-current={i === step ? "step" : undefined}>
                  <div className="h-1.5 rounded-full" style={{ background: done ? accent : "#E7E3D8" }} />
                  <p className={`mt-2 hidden truncate text-[11px] sm:block ${i === step ? "font-bold text-[#132A20]" : done ? "text-[#132A20]/70" : "text-[#132A20]/40"}`}>{s.label}</p>
                </li>
              );
            })}
          </ol>
        )}
        {!closed && <p className="mt-2 text-xs text-[#132A20]/45 sm:hidden">Step {step + 1} of {STEPS.length}</p>}
        {app.stage === "withdrawn" && app.withdrawn_at && <p className="mt-3 text-xs text-[#132A20]/45">Withdrawn on {niceDate(app.withdrawn_at)}</p>}
        <p className="mt-4 text-xs text-[#132A20]/45">Last updated {niceDateTime(app.updated_at)}</p>
      </section>

      {/* Save the link */}
      <section className="mt-4 rounded-2xl border border-[#E7E3D8] bg-white p-5">
        <p className="font-semibold">Keep this link to check again</p>
        <p className="mt-0.5 text-sm text-[#132A20]/55">Anyone with the link can see this page, so only share it with people you trust.</p>
        <div className="mt-3 flex gap-2">
          <input readOnly value={trackUrl(token)} onFocus={(e) => e.currentTarget.select()} aria-label="Tracking link"
            className="h-11 min-w-0 flex-1 rounded-lg border border-[#D9D4C6] bg-[#FAF8F3] px-3 font-mono text-xs text-[#132A20]/70" />
          <button onClick={copy} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg bg-[#132A20] px-4 text-sm font-semibold text-white" aria-live="polite">
            {copied ? <><Check className="h-4 w-4" />Copied</> : <><Copy className="h-4 w-4" />Copy</>}
          </button>
        </div>
      </section>

      {/* Contact */}
      {(co.phone || co.email) && (
        <section className="mt-4 rounded-2xl border border-[#E7E3D8] bg-white p-5">
          <p className="font-semibold">Questions about your application?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {co.phone && <a href={`tel:${co.phone.replace(/[^\d+]/g, "")}`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#D9D4C6] px-4 text-sm font-semibold hover:border-[#132A20]"><Phone className="h-4 w-4" />Call</a>}
            {co.phone && <a href={`https://wa.me/${waNumber(co.phone)}?text=${encodeURIComponent(`Hello, I applied for ${app.job.title}${app.job.ref_no ? ` (Ref. ${app.job.ref_no})` : ""}.`)}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#D9D4C6] px-4 text-sm font-semibold hover:border-[#132A20]">WhatsApp</a>}
            {co.email && <a href={`mailto:${co.email}?subject=${encodeURIComponent(`My application: ${app.job.title}`)}`} className="inline-flex h-11 items-center gap-2 rounded-lg border border-[#D9D4C6] px-4 text-sm font-semibold hover:border-[#132A20]"><Mail className="h-4 w-4" />Email</a>}
          </div>
        </section>
      )}

      {/* Withdraw */}
      {app.can_withdraw && (
        <section className="mt-4 rounded-2xl border border-[#E7E3D8] bg-white p-5">
          {!wOpen ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-semibold">No longer interested?</p>
                <p className="text-sm text-[#132A20]/55">You can withdraw your application. The company will be told.</p>
              </div>
              <button onClick={() => setWOpen(true)} className="inline-flex h-11 items-center gap-2 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-700 hover:bg-red-50">
                <Undo2 className="h-4 w-4" />Withdraw application
              </button>
            </div>
          ) : (
            <div>
              <p className="flex items-center gap-2 font-semibold text-red-700"><AlertTriangle className="h-5 w-5" />Withdraw your application?</p>
              <p className="mt-1 text-sm text-[#132A20]/65">The company won't consider you for <b>{app.job.title}</b> any more, and you can't apply for this job again with the same email.</p>
              <label htmlFor="w-reason" className="mt-4 block text-sm font-medium">Why are you withdrawing? <span className="font-normal text-[#132A20]/50">(optional — the company will see this)</span></label>
              <textarea id="w-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} disabled={wBusy}
                placeholder="e.g. I took another job"
                className="mt-1.5 w-full rounded-lg border border-[#D9D4C6] px-3 py-2 text-[15px] outline-none focus:border-[#132A20] focus:ring-2 focus:ring-[#132A20]/10" />
              <label className="mt-3 flex items-start gap-2 text-sm">
                <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} disabled={wBusy} className="mt-0.5 h-4 w-4 accent-red-600" />
                I understand this can't be undone.
              </label>
              {wError && <p className="mt-3 text-sm text-red-700" role="alert">{wError}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                <button onClick={withdraw} disabled={!sure || wBusy}
                  className="inline-flex h-11 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40">
                  {wBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}{wBusy ? "Withdrawing…" : "Yes, withdraw"}
                </button>
                <button onClick={() => { setWOpen(false); setSure(false); setWError(""); }} disabled={wBusy}
                  className="h-11 rounded-lg border border-[#D9D4C6] px-4 text-sm font-semibold hover:border-[#132A20]">Keep my application</button>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[15px] font-semibold">
        {app.job.apply_token && <Link to={`/apply/${app.job.apply_token}`} className="inline-flex items-center gap-1.5 underline underline-offset-4"><Briefcase className="h-4 w-4" />View the job</Link>}
        <Link to="/jobs" className="inline-flex items-center gap-1.5 underline underline-offset-4"><Search className="h-4 w-4" />Browse more jobs</Link>
      </div>
    </Shell>
  );
}

// ── Find your applications ───────────────────────────────────────────────────
function FindApplications() {
  const navigate = useNavigate();
  const [saved, setSaved] = useState<SavedApplication[]>(() => savedApplications());
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState<FoundApplication[] | null>(null);
  useEffect(() => { document.title = "Track your job application"; }, []);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const phoneOk = phone.replace(/\D/g, "").length >= 7;

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailOk || !phoneOk || busy) return;
    setBusy(true); setError(""); setFound(null);
    try {
      const list = await findApplications(email, phone);
      if (list.length === 1) { navigate(trackPath(list[0].track)); return; }
      setFound(list);
    } catch (err: any) { setError(err?.message ?? "Something went wrong."); }
    finally { setBusy(false); }
  };

  const Row = ({ to, title, sub, stage, onRemove }: { to: string; title: string; sub: string; stage?: string; onRemove?: () => void }) => (
    <li className="flex items-center gap-3 px-4 py-3.5">
      <Link to={to} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#132A20]/[0.06]"><Briefcase className="h-5 w-5 text-[#173B2E]" /></span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{title}</span>
          <span className="block truncate text-sm text-[#132A20]/55">{sub}</span>
        </span>
        {stage && <span className="hidden shrink-0 rounded-full bg-[#132A20]/[0.06] px-2.5 py-1 text-xs font-semibold sm:inline">{stage}</span>}
        <ArrowRight className="h-4 w-4 shrink-0 text-[#132A20]/40" />
      </Link>
      {onRemove && <button onClick={onRemove} className="shrink-0 text-xs text-[#132A20]/40 hover:text-red-600" aria-label={`Remove ${title} from this device`}>Remove</button>}
    </li>
  );

  return (
    <Shell>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Track your job application</h1>
      <p className="mt-2 text-[15px] text-[#132A20]/60">See where your application is, or withdraw it. No account needed.</p>

      {saved.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-bold uppercase tracking-[0.12em] text-[#132A20]/50">On this device</h2>
          <ul className="mt-2 divide-y divide-[#E7E3D8] overflow-hidden rounded-2xl border border-[#E7E3D8] bg-white">
            {saved.map((s) => (
              <Row key={s.track} to={trackPath(s.track)} title={s.job_title} sub={`${s.company ?? "Company"} · applied ${niceDate(s.applied_at)}`}
                onRemove={() => { forgetApplication(s.track); setSaved(savedApplications()); }} />
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6 rounded-2xl border border-[#E7E3D8] bg-white p-5 sm:p-6">
        <h2 className="text-lg font-bold">Find with your email and phone</h2>
        <p className="mt-1 text-sm text-[#132A20]/55">Use the same email and phone number you applied with.</p>
        <form onSubmit={search} className="mt-4 space-y-3">
          <div>
            <label htmlFor="f-email" className="text-sm font-medium">Email</label>
            <input id="f-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="you@example.com"
              className="mt-1 h-12 w-full rounded-lg border border-[#D9D4C6] px-3 text-[16px] outline-none focus:border-[#132A20] focus:ring-2 focus:ring-[#132A20]/10" />
          </div>
          <div>
            <label htmlFor="f-phone" className="text-sm font-medium">Phone</label>
            <input id="f-phone" type="tel" required value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" inputMode="tel" placeholder="98765 43210"
              className="mt-1 h-12 w-full rounded-lg border border-[#D9D4C6] px-3 text-[16px] outline-none focus:border-[#132A20] focus:ring-2 focus:ring-[#132A20]/10" />
          </div>
          {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
          <button type="submit" disabled={!emailOk || !phoneOk || busy}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#132A20] px-6 font-semibold text-white disabled:opacity-40 sm:w-auto">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}{busy ? "Searching…" : "Find my applications"}
          </button>
        </form>

        {found && (
          found.length === 0 ? (
            <p className="mt-5 rounded-xl bg-[#FAF8F3] px-4 py-3 text-sm text-[#132A20]/70">
              No applications found with that email and phone. Check both are exactly as you entered them when applying — or use the link you got after applying.
            </p>
          ) : (
            <ul className="mt-5 divide-y divide-[#E7E3D8] overflow-hidden rounded-xl border border-[#E7E3D8]">
              {found.map((f) => (
                <Row key={f.track} to={trackPath(f.track)} title={f.job_title} sub={`${f.company ?? "Company"} · applied ${niceDate(f.applied_at)}`}
                  stage={STAGE_INFO[f.stage]?.label} />
              ))}
            </ul>
          )
        )}
      </section>
    </Shell>
  );
}