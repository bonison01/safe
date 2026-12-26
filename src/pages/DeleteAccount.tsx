// 📁 invoicenov14/src/pages/DeleteAccount.tsx
// Public page for Google Play's "Delete account URL": https://mateng.co.in/delete-account
// Must work WITHOUT signing in (Play reviewers don't have an account), name the app (MBiz) and developer (Mateng),
// list the steps, and say what is deleted, what is kept and for how long.
//   • Signed out → request form (email + optional reason) → public.account_deletion_requests, handled within 7 days
//   • Signed in  → delete straight away (type DELETE) through the `delete-account` edge function
// The route must stay outside ProtectedRoute / Layout in App.tsx.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Loader2, Mail, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { LEGAL } from "@/lib/legalInfo";

const APP = "MBiz";
const DEVELOPER = "Mateng";

const DELETED = [
  "Your login (email, phone and password) and profile",
  "Business settings, logo, seal and signatures",
  "Invoices, customers, products, stock and store locations",
  "Cashbook, cash flow, loans and party balances",
  "Team members, roles, attendance records and punch-in photos",
  "Jobs, applicants, HR records and letters",
  "Every file you uploaded",
];

const KEPT = [
  "A record that an account was deleted and when (no name, email or phone)",
  "Records the law requires us to keep, such as GST invoices for a paid plan, for as long as the law requires",
  "Records you created inside someone else's company stay with that company, with your name removed",
];

const card = "rounded-xl border border-[#132A20]/10 bg-white p-5 sm:p-6";
const input = "mt-1.5 w-full rounded-lg border border-[#132A20]/20 bg-white px-3 py-2 text-sm outline-none focus:border-[#173B2E] focus:ring-2 focus:ring-[#173B2E]/20";
const btnDanger = "inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40";

export default function DeleteAccount() {
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();

  // signed in: instant delete
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleted, setDeleted] = useState(false);

  // signed out: request
  const [reqEmail, setReqEmail] = useState("");
  const [reqReason, setReqReason] = useState("");
  const [reqAgree, setReqAgree] = useState(false);
  const [reqBusy, setReqBusy] = useState(false);
  const [reqError, setReqError] = useState("");
  const [requested, setRequested] = useState(false);

  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reqEmail.trim());

  async function deleteNow() {
    if (confirm.trim().toUpperCase() !== "DELETE" || busy) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: fnError } = await supabase.functions.invoke("delete-account", {
        body: { confirm: "DELETE", reason: reason.trim() || undefined },
      });
      if (fnError || !(data as any)?.success) {
        let msg = (data as any)?.error as string | undefined;
        try { const ctx = (fnError as any)?.context; if (!msg && ctx?.json) msg = (await ctx.json())?.error; } catch { /* ignore */ }
        throw new Error(msg || "We couldn't delete your account. Please try again.");
      }
      setDeleted(true);
      try { await signOut(); } catch { /* the login no longer exists */ }
      try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignore */ }
    } catch (e: any) {
      setError(e?.message || "We couldn't delete your account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function sendRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!emailOk || !reqAgree || reqBusy) return;
    setReqBusy(true);
    setReqError("");
    const { error: insErr } = await (supabase as any)
      .from("account_deletion_requests")
      .insert({ email: reqEmail.trim().toLowerCase(), reason: reqReason.trim() || null });
    setReqBusy(false);
    if (insErr) {
      setReqError(`We couldn't send your request. Please email ${LEGAL.supportEmail} instead.`);
      return;
    }
    setRequested(true);
  }

  const mailHref = `mailto:${LEGAL.supportEmail}?subject=${encodeURIComponent(`Delete my ${APP} account`)}&body=${encodeURIComponent(
    `Please delete my ${APP} account and all its data.\n\nEmail I sign in with: \n`,
  )}`;

  return (
    <div className="min-h-screen bg-[#FAF8F3] text-[#132A20]">
      <div className="mx-auto max-w-2xl px-5 py-10 sm:py-14">
        <p className="text-sm font-medium text-[#173B2E]">{APP} by {DEVELOPER}</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">Delete your {APP} account</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#132A20]/75">
          You can ask us to delete your {APP} account and its data at any time. You don't need the app installed,
          and you don't need to sign in.
        </p>

        {/* How to */}
        <section className={`mt-8 ${card}`}>
          <h2 className="text-lg font-semibold">How to delete your account</h2>
          <div className="mt-3 grid gap-4 text-sm leading-relaxed text-[#132A20]/80 sm:grid-cols-2">
            <div>
              <p className="font-medium text-[#132A20]">Without signing in</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                <li>Fill in the request form below with the email you use for {APP}.</li>
                <li>We confirm by email and delete your account within 7 days.</li>
              </ol>
            </div>
            <div>
              <p className="font-medium text-[#132A20]">In the app or signed in</p>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5">
                <li>Open {APP} and go to <strong>More → Delete account</strong> (or the profile menu on the web).</li>
                <li>Type DELETE to confirm. Your account is deleted straight away.</li>
              </ol>
            </div>
          </div>
        </section>

        {/* What happens to data */}
        <section className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className={card}>
            <h2 className="font-semibold">What gets deleted</h2>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-[#132A20]/80">
              {DELETED.map((t) => <li key={t} className="flex gap-2"><span className="text-red-600">✕</span>{t}</li>)}
            </ul>
          </div>
          <div className={card}>
            <h2 className="font-semibold">What we keep, and for how long</h2>
            <ul className="mt-3 space-y-1.5 text-sm leading-relaxed text-[#132A20]/80">
              {KEPT.map((t) => <li key={t} className="flex gap-2"><span className="text-[#173B2E]">•</span>{t}</li>)}
            </ul>
            <p className="mt-3 text-sm text-[#132A20]/70">Deleted data is removed from our backups within 30 days.</p>
          </div>
        </section>

        <div className="mt-4 flex gap-3 rounded-xl border border-[#F2C14E] bg-[#F2C14E]/15 p-4 text-sm leading-relaxed">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#8a6300]" />
          <p>
            <strong>Deletion is permanent.</strong> If you own a business account, everything in it is deleted and your
            team loses access, so download any invoices or reports you need first. If you're a team member, only your
            own login is removed.
          </p>
        </div>

        {/* Action */}
        {loading ? (
          <div className="mt-8 flex items-center gap-2 text-sm text-[#132A20]/70"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
        ) : deleted ? (
          <section className={`mt-8 ${card}`}>
            <CheckCircle2 className="h-7 w-7 text-[#173B2E]" />
            <h2 className="mt-3 text-xl font-semibold">Your account has been deleted</h2>
            <p className="mt-2 text-sm text-[#132A20]/75">Your login, data and files have been removed, and you've been signed out.</p>
          </section>
        ) : user ? (
          <section className={`mt-8 border-red-200 ${card}`}>
            <h2 className="text-lg font-semibold">Delete this account now</h2>
            <p className="mt-1 text-sm text-[#132A20]/70">Signed in as <strong>{user.email || user.phone || "you"}</strong></p>
            <label className="mt-5 block text-sm font-medium" htmlFor="del-reason">
              Why are you leaving? <span className="font-normal text-[#132A20]/60">(optional)</span>
            </label>
            <textarea id="del-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} disabled={busy} className={input} />
            <label className="mt-4 block text-sm font-medium" htmlFor="del-confirm">
              Type <span className="font-mono font-semibold text-red-700">DELETE</span> to confirm
            </label>
            <input id="del-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoCapitalize="characters" disabled={busy} className={input} />
            {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" onClick={deleteNow} disabled={confirm.trim().toUpperCase() !== "DELETE" || busy} className={btnDanger}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {busy ? "Deleting…" : "Delete my account"}
              </button>
              <button type="button" onClick={() => navigate("/")} disabled={busy} className="rounded-lg border border-[#132A20]/20 px-4 py-2.5 text-sm font-medium hover:bg-[#132A20]/5">
                Keep my account
              </button>
            </div>
          </section>
        ) : requested ? (
          <section className={`mt-8 ${card}`}>
            <CheckCircle2 className="h-7 w-7 text-[#173B2E]" />
            <h2 className="mt-3 text-xl font-semibold">Request received</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#132A20]/75">
              We'll delete the {APP} account for <strong>{reqEmail.trim()}</strong> within 7 days and email you when it's done.
              Questions? Write to <a className="underline" href={`mailto:${LEGAL.supportEmail}`}>{LEGAL.supportEmail}</a>.
            </p>
          </section>
        ) : (
          <section className={`mt-8 ${card}`}>
            <h2 className="text-lg font-semibold">Request account deletion</h2>
            <form onSubmit={sendRequest} className="mt-2">
              <label className="mt-3 block text-sm font-medium" htmlFor="req-email">Email you use for {APP}</label>
              <input id="req-email" type="email" required value={reqEmail} onChange={(e) => setReqEmail(e.target.value)} autoComplete="email" disabled={reqBusy} className={input} placeholder="you@example.com" />
              <label className="mt-4 block text-sm font-medium" htmlFor="req-reason">
                Why are you leaving? <span className="font-normal text-[#132A20]/60">(optional)</span>
              </label>
              <textarea id="req-reason" value={reqReason} onChange={(e) => setReqReason(e.target.value)} maxLength={500} rows={3} disabled={reqBusy} className={input} />
              <label className="mt-4 flex items-start gap-2 text-sm text-[#132A20]/80">
                <input type="checkbox" checked={reqAgree} onChange={(e) => setReqAgree(e.target.checked)} disabled={reqBusy} className="mt-0.5 h-4 w-4 accent-red-600" />
                I understand my account and its data will be permanently deleted.
              </label>
              {reqError && <p className="mt-3 text-sm text-red-700" role="alert">{reqError}</p>}
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button type="submit" disabled={!emailOk || !reqAgree || reqBusy} className={btnDanger}>
                  {reqBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  {reqBusy ? "Sending…" : "Request deletion"}
                </button>
                <Link to="/auth" className="text-sm font-medium text-[#173B2E] underline underline-offset-4">Sign in to delete now instead</Link>
              </div>
            </form>
            <p className="mt-5 flex items-center gap-2 text-sm text-[#132A20]/70">
              <Mail className="h-4 w-4" /> Or email <a className="underline" href={mailHref}>{LEGAL.supportEmail}</a> from the address on your account.
            </p>
          </section>
        )}

        <p className="mt-8 text-xs leading-relaxed text-[#132A20]/60">
          {APP} is made by {DEVELOPER} (mateng.co.in). See our{" "}
          <Link to="/privacy" className="underline underline-offset-2">privacy policy</Link> for how we handle your data.
        </p>
      </div>
    </div>
  );
}