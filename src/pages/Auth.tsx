// 📁 safesight/src/pages/Auth.tsx
// Sign in · Create account · Forgot password.
// A new account can sign in straight away but sees only "Waiting for approval" until the owner or
// an admin approves it in Team access. Password reset uses the send-otp / verify-otp /
// reset-password edge functions.
// One email = one account: signing up with an email that is already used says so and offers sign in.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useCompany } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";

type Mode = "signin" | "signup" | "forgot" | "sent";
type ForgotStep = "email" | "otp" | "newPassword";

const inputCls = "mt-1 h-11 rounded-xl bg-white";
const primaryCls = "h-11 w-full rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]";

type Notice = { title: string; text: string; action?: "exists" | "resend" };
const RESEND_WAIT = 60; // Supabase allows one confirmation email a minute per address

const cleanEmail = (v: string) => v.trim().toLowerCase();

/** Only pages of this app: "//other-site.com" or a full address goes to Home instead */
const safeNext = (v: string | null) => {
  if (!v || !v.startsWith("/") || /[\\\u0000-\u001f]/.test(v)) return "/";
  try {
    const u = new URL(v, window.location.origin);
    return u.origin === window.location.origin && u.pathname !== "/auth" && !u.pathname.startsWith("//") ? u.pathname + u.search + u.hash : "/";
  } catch { return "/"; }
};

/** Supabase's error → what to tell the person */
const explain = (error: { code?: string; message?: string; status?: number; name?: string }): Notice => {
  const code = error.code ?? "", msg = error.message ?? "";
  const is = (codes: string[], re: RegExp) => codes.includes(code) || re.test(msg);
  if (is(["user_already_exists", "email_exists"], /already (been )?registered|already exists/i))
    return { title: "This email already has an account", text: "Sign in instead. If you don't remember the password, set a new one.", action: "exists" };
  if (is(["email_not_confirmed"], /email not confirmed/i))
    return { title: "Confirm your email first", text: "Open the link in the email we sent you. Check Spam too, or get a new link.", action: "resend" };
  if (is(["invalid_credentials"], /invalid login credentials/i))
    return { title: "Wrong email or password", text: "Check both and try again. If you joined with Google, use Continue with Google." };
  if (is(["user_banned"], /banned/i)) return { title: "This account is blocked", text: "Ask the owner or an admin." };
  if (is(["over_email_send_rate_limit"], /email rate limit|only request this after/i)) {
    const secs = msg.match(/after (\d+) seconds?/i)?.[1];
    return { title: "Please wait before trying again", text: secs ? `An email was sent a moment ago. Try again in ${secs} seconds.` : "Too many emails were sent in the last hour. Try again later, or ask the owner." };
  }
  if (error.status === 429 || is(["over_request_rate_limit"], /rate limit/i)) return { title: "Too many tries", text: "Wait a few minutes and try again." };
  if (is(["email_address_not_authorized"], /not authorized|error sending/i))
    return { title: "The confirmation email couldn't be sent", text: "Your account wasn't created. Please tell the owner: the website's email sending needs to be set up." };
  if (is(["email_address_invalid", "validation_failed"], /invalid.*email|email.*invalid|validate email/i)) return { title: "Check the email address", text: "It doesn't look right." };
  if (is(["weak_password"], /password (should|is known|cannot)/i)) return { title: "Choose a stronger password", text: msg || "Use a longer password that you don't use elsewhere." };
  if (is(["signup_disabled", "email_provider_disabled"], /signups? (are )?(not allowed|disabled)/i)) return { title: "New accounts are turned off", text: "Ask the owner or an admin." };
  if (/database error/i.test(msg)) return { title: "The account couldn't be created", text: "The database refused it. Please tell the owner." };
  if (error.name === "AuthRetryableFetchError" || /failed to fetch|network|load failed/i.test(msg)) return { title: "No connection", text: "Check your internet and try again." };
  return { title: "Something went wrong", text: msg && msg !== "{}" ? msg : "Please try again." };
};

/** Supabase sends people back with #error_code=… when an email link or Google sign-in fails */
const readUrlError = (): Notice | null => {
  const q = new URLSearchParams(window.location.hash.replace(/^#/, "")), s = new URLSearchParams(window.location.search);
  const get = (k: string) => q.get(k) ?? s.get(k);
  if (!get("error") && !get("error_code")) return null;
  if (get("error_code") === "otp_expired")
    return { title: "This link has expired or was already used", text: "If you already confirmed your email, just sign in. If not, type your email below and get a new link.", action: "resend" };
  if (/database error/i.test(get("error_description") ?? "")) return explain({ message: "Database error" });
  if (get("error") === "access_denied") return { title: "Sign-in was cancelled", text: "Try again, or use your email and password." };
  return { title: "Couldn't sign you in", text: get("error_description") || "Please try again." };
};

/** public/logo.png, then the logo from Company settings, then the first letter */
const Logo = ({ name, savedLogo }: { name: string; savedLogo: string | null }) => {
  const [failed, setFailed] = useState<string[]>([]);
  const src = (["/logo.png", savedLogo].filter(Boolean) as string[]).find((s) => !failed.includes(s));
  return src
    ? <img src={src} alt={name} className="h-16 max-w-[200px] object-contain" onError={() => setFailed((f) => [...f, src])} />
    : <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#173B2E] text-xl font-bold text-[#F2C14E]">{name.slice(0, 1)}</span>;
};

const NoticeBox = ({ notice, children }: { notice: Notice; children?: ReactNode }) => (
  <div role="alert" className="mt-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-[#132A20]">
    <p className="font-semibold">{notice.title}</p>
    <p className="mt-0.5 text-[#132A20]/75">{notice.text}</p>
    {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
  </div>
);

// Edge functions answer errors with 400 / 429 + { error }
async function callFn(name: string, body: Record<string, unknown>): Promise<{ data: any; message: string | null }> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return { data, message: data?.error ?? null };
  let message = "Something went wrong. Please try again.";
  try { const j = await (error as any).context?.json?.(); if (j?.error) message = j.error; } catch { /* keep default */ }
  return { data: null, message };
}

const PasswordInput = ({ id, value, onChange, autoComplete }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) => {
  // The length rule is for new passwords only: an older, shorter one must still be able to sign in
  const isNew = autoComplete === "new-password";
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete} required minLength={isNew ? 8 : undefined} maxLength={isNew ? 72 : undefined} className={`${inputCls} pr-11`} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#132A20]/50 hover:bg-black/[0.04]">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
};

const Auth = () => {
  const { user, signIn } = useAuth();
  const { name: companyName, logoUrl } = useCompany();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));

  const [mode, setMode] = useState<Mode>("signin");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);   // stops a double tap from creating two requests
  const [notice, setNotice] = useState<Notice | null>(readUrlError);
  const [wait, setWait] = useState(0);
  const [olderSignUp, setOlderSignUp] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [confirm, setConfirm] = useState("");

  const [forgotStep, setForgotStep] = useState<ForgotStep>("email");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");

  useEffect(() => { if (user) navigate(next, { replace: true }); }, [user, navigate, next]);

  // The error is on screen now; take it out of the address so a refresh doesn't show it again
  useEffect(() => {
    if (!readUrlError()) return;
    const q = new URLSearchParams(window.location.search);
    ["error", "error_code", "error_description"].forEach((k) => q.delete(k));
    window.history.replaceState(window.history.state, "", window.location.pathname + (q.size ? `?${q}` : ""));
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // The email stays filled in when moving between sign in, sign up and forgot password
  const switchMode = (m: Mode) => { setMode(m); setNotice(null); setPassword(""); setConfirm(""); setForgotStep("email"); setOtp(""); setResetToken(""); };

  /** One request at a time, and the button always comes back even if the connection drops */
  const run = async (job: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true); setNotice(null);
    try { await job(); }
    catch (e) { setNotice(explain(e as Error)); }
    finally { working.current = false; setBusy(false); }
  };

  const handleSignIn = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const { error } = await signIn(email, password);
      if (error) setNotice(explain(error));
    });
  };

  const handleSignUp = (e: FormEvent) => {
    e.preventDefault();
    const fail = (title: string, text: string) => setNotice({ title, text });
    const digits = phone.replace(/\D/g, "").length;
    if (fullName.trim().length < 2) return fail("Type your full name", "The owner uses it to know who to approve.");
    if (phone.trim() && (digits < 7 || digits > 15 || /[^\d\s+().-]/.test(phone))) return fail("Check the phone number", "Use 7 to 15 digits, or leave it empty.");
    if (password.length < 8) return fail("Password too short", "Use at least 8 characters.");
    if (new TextEncoder().encode(password).length > 72) return fail("Password too long", "Use at most 72 characters.");
    if (password !== confirm) return fail("Passwords don't match", "Type the same password twice.");
    void run(async () => {
      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail(email),
        password,
        options: { emailRedirectTo: `${window.location.origin}/`, data: { full_name: fullName.trim(), phone: phone.trim() } },
      });
      if (error) return setNotice(explain(error));
      // With a session, the effect above takes them in; they'll see "Waiting for approval".
      if (data.session || !data.user) return;
      // Supabase doesn't answer with an error for an email that is taken: it sends back a made-up
      // user with no identities, and no email goes out.
      if (data.user.identities?.length === 0) return setNotice(explain({ code: "user_already_exists" }));
      // Signed up before but never confirmed: a new link goes out, but the FIRST password is kept.
      const made = Date.parse(data.user.created_at), sent = Date.parse(data.user.confirmation_sent_at ?? "");
      switchMode("sent");
      setOlderSignUp(sent - made > 30_000);
      setWait(RESEND_WAIT);
    });
  };

  const handleResend = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setNotice({ title: "Type your email first", text: "Then get a new link.", action: "resend" });
    const before = notice;
    void run(async () => {
      const { error } = await supabase.auth.resend({ type: "signup", email: cleanEmail(email), options: { emailRedirectTo: `${window.location.origin}/` } });
      if (error) {
        const n = explain(error);
        return setNotice(/couldn't be sent/.test(n.title) ? { ...n, text: "Please tell the owner: the website's email sending needs to be set up." } : n);
      }
      setWait(RESEND_WAIT);
      toast({ title: "Check your email", description: `If ${cleanEmail(email)} is waiting to be confirmed, a new link is on its way.` });
      setNotice(before);
    });
  };

  const handleGoogle = () => void run(async () => {
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/` } });
    if (error) setNotice(explain(error));
  });

  const handleForgot = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      if (forgotStep === "email") {
        const { message } = await callFn("send-otp", { email: cleanEmail(email) });
        if (message) return setNotice({ title: "Couldn't send the code", text: message });
        toast({ title: "Check your email", description: `If ${cleanEmail(email)} has an account, a 6-digit code is on its way.` });
        setForgotStep("otp");
      } else if (forgotStep === "otp") {
        const { data, message } = await callFn("verify-otp", { email: cleanEmail(email), otp });
        if (message || !data?.resetToken) return setNotice({ title: "Code not accepted", text: message || "The code is wrong or has expired." });
        setResetToken(data.resetToken);
        setForgotStep("newPassword");
      } else {
        if (password.length < 8) return setNotice({ title: "Password too short", text: "Use at least 8 characters." });
        if (password !== confirm) return setNotice({ title: "Passwords don't match", text: "Type the same password twice." });
        const { message } = await callFn("reset-password", { email: cleanEmail(email), resetToken, newPassword: password });
        if (message) {
          setNotice({ title: "Reset failed", text: message });
          if (/expired|start again/i.test(message)) { setForgotStep("email"); setOtp(""); setResetToken(""); }
          return;
        }
        toast({ title: "Password changed", description: "Sign in with your new password." });
        switchMode("signin");
      }
    });
  };

  const title = mode === "signin" ? "Sign in" : mode === "signup" ? "Create your account" : mode === "sent" ? "Check your email" : "Reset your password";
  const sub = mode === "signin" ? `Welcome to ${companyName}` : mode === "signup"
    ? "After you sign up, the owner or an admin approves your account and chooses what you can use."
    : mode === "sent" ? "One more step and your account is ready for approval."
    : forgotStep === "email" ? "We'll email you a 6-digit code." : forgotStep === "otp" ? `Enter the code sent to ${email}.` : "Choose a new password.";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo name={companyName} savedLogo={logoUrl} />
          <p className="mt-2 text-sm font-semibold text-[#132A20]/70">{companyName}</p>
        </div>

        <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm sm:p-8">
          {(mode === "forgot" || mode === "sent") && (
            <button type="button" onClick={() => switchMode("signin")} className="mb-3 inline-flex items-center gap-1 text-sm text-[#132A20]/60 hover:text-[#132A20]">
              <ArrowLeft className="h-4 w-4" /> Back to sign in
            </button>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">{title}</h1>
          <p className="mt-1 text-sm text-[#132A20]/60">{sub}</p>

          {notice && (
            <NoticeBox notice={notice}>
              {notice.action === "exists" ? (
                <>
                  <Button type="button" size="sm" className="rounded-lg bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]" onClick={() => switchMode("signin")}>Sign in</Button>
                  <Button type="button" size="sm" variant="outline" className="rounded-lg bg-white" onClick={() => switchMode("forgot")}>Set a new password</Button>
                </>
              ) : notice.action === "resend" ? (
                <Button type="button" size="sm" variant="outline" className="rounded-lg bg-white" disabled={busy || wait > 0} onClick={handleResend}>
                  {wait > 0 ? `Send again in ${wait}s` : "Send a new link"}
                </Button>
              ) : null}
            </NoticeBox>
          )}

          {mode === "sent" && (
            <div className="mt-6 space-y-4 text-sm text-[#132A20]/75">
              <div className="flex items-start gap-3 rounded-xl bg-[#FAF8F3] p-4">
                <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#173B2E]" />
                <p>We sent a link to <strong className="break-all text-[#132A20]">{cleanEmail(email)}</strong>. Open it to confirm your email. If you don't see it in a few minutes, look in Spam.</p>
              </div>
              {olderSignUp && <p>You had already signed up with this email, so your <strong>first</strong> password still counts. Don't remember it? Use Forgot password.</p>}
              <Button type="button" variant="outline" className="h-11 w-full rounded-xl" disabled={busy || wait > 0} onClick={handleResend}>
                {wait > 0 ? `Send again in ${wait}s` : "Send the link again"}
              </Button>
              <button type="button" onClick={() => switchMode("signup")} className="w-full text-center font-medium text-[#173B2E] hover:underline">Wrong email? Change it</button>
            </div>
          )}

          {mode === "signin" && (
            <form onSubmit={handleSignIn} className="mt-6 space-y-4">
              <div><Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></div>
              <div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <button type="button" onClick={() => switchMode("forgot")} className="text-xs font-medium text-[#173B2E] hover:underline">Forgot password?</button>
                </div>
                <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="current-password" />
              </div>
              <Button type="submit" disabled={busy} className={primaryCls}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Sign in</Button>
            </form>
          )}

          {mode === "signup" && (
            <form onSubmit={handleSignUp} className="mt-6 space-y-4">
              <div><Label htmlFor="name">Full name</Label>
                <Input id="name" autoComplete="name" required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} /></div>
              <div><Label htmlFor="phone">Phone <span className="text-[#132A20]/40">(optional)</span></Label>
                <Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputCls} /></div>
              <div><Label htmlFor="email">Email</Label>
                <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></div>
              <div><Label htmlFor="password">Password</Label>
                <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" /></div>
              <div><Label htmlFor="confirm">Confirm password</Label>
                <PasswordInput id="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                {confirm && confirm !== password && <p className="mt-1 text-xs text-red-600">Passwords don't match.</p>}</div>
              <Button type="submit" disabled={busy} className={primaryCls}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Create account</Button>
            </form>
          )}

          {mode === "forgot" && (
            <form onSubmit={handleForgot} className="mt-6 space-y-4">
              {forgotStep === "email" && (
                <div><Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} /></div>
              )}
              {forgotStep === "otp" && (
                <div><Label htmlFor="otp">6-digit code</Label>
                  <Input id="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required
                    value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} className={`${inputCls} tracking-[0.4em]`} /></div>
              )}
              {forgotStep === "newPassword" && (
                <>
                  <div><Label htmlFor="password">New password</Label>
                    <PasswordInput id="password" value={password} onChange={setPassword} autoComplete="new-password" /></div>
                  <div><Label htmlFor="confirm">Confirm new password</Label>
                    <PasswordInput id="confirm" value={confirm} onChange={setConfirm} autoComplete="new-password" /></div>
                </>
              )}
              <Button type="submit" disabled={busy} className={primaryCls}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {forgotStep === "email" ? "Send code" : forgotStep === "otp" ? "Check code" : "Change password"}
              </Button>
            </form>
          )}

          {(mode === "signin" || mode === "signup") && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-[#132A20]/40"><span className="h-px flex-1 bg-black/10" />or<span className="h-px flex-1 bg-black/10" /></div>
              <Button type="button" variant="outline" disabled={busy} onClick={handleGoogle} className="h-11 w-full rounded-xl border-black/15">Continue with Google</Button>
              <p className="mt-5 text-center text-sm text-[#132A20]/60">
                {mode === "signin" ? "New to the team? " : "Already have an account? "}
                <button type="button" onClick={() => switchMode(mode === "signin" ? "signup" : "signin")} className="font-semibold text-[#173B2E] hover:underline">
                  {mode === "signin" ? "Create an account" : "Sign in"}
                </button>
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default Auth;