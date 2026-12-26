// 📁 safesight/src/pages/Auth.tsx
// Sign in · Create account · Forgot password.
// A new account can sign in straight away but sees only "Waiting for approval" until the owner or
// an admin approves it in Team access. Password reset uses the send-otp / verify-otp /
// reset-password edge functions.
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { useCompany } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";

type Mode = "signin" | "signup" | "forgot";
type ForgotStep = "email" | "otp" | "newPassword";

const inputCls = "mt-1 h-11 rounded-xl bg-white";
const primaryCls = "h-11 w-full rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]";

// Edge functions answer errors with 400 / 429 + { error }
async function callFn(name: string, body: Record<string, unknown>): Promise<{ data: any; message: string | null }> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return { data, message: data?.error ?? null };
  let message = "Something went wrong. Please try again.";
  try { const j = await (error as any).context?.json?.(); if (j?.error) message = j.error; } catch { /* keep default */ }
  return { data: null, message };
}

const PasswordInput = ({ id, value, onChange, autoComplete }: { id: string; value: string; onChange: (v: string) => void; autoComplete: string }) => {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <Input id={id} type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete} required minLength={8} className={`${inputCls} pr-11`} />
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
  const next = params.get("next") || "/";

  const [mode, setMode] = useState<Mode>("signin");
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [confirm, setConfirm] = useState("");

  const [forgotStep, setForgotStep] = useState<ForgotStep>("email");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");

  useEffect(() => { if (user) navigate(next.startsWith("/") ? next : "/", { replace: true }); }, [user, navigate, next]);

  const switchMode = (m: Mode) => { setMode(m); setPassword(""); setConfirm(""); setForgotStep("email"); setOtp(""); setResetToken(""); };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await signIn(email.trim(), password);
    setBusy(false);
    if (error) toast({ title: "Couldn't sign in", description: error.message, variant: "destructive" });
  };

  const handleSignUp = async (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return toast({ title: "Password too short", description: "Use at least 8 characters.", variant: "destructive" });
    if (password !== confirm) return toast({ title: "Passwords don't match", variant: "destructive" });
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: `${window.location.origin}/`, data: { full_name: fullName.trim(), phone: phone.trim() } },
    });
    setBusy(false);
    if (error) return toast({ title: "Couldn't create the account", description: error.message, variant: "destructive" });
    if (data.user && !data.session) {
      toast({ title: "Check your email", description: "Open the link we sent to confirm your email. Then sign in and wait for approval." });
      switchMode("signin");
    }
    // With a session, the effect above takes them in; they'll see "Waiting for approval".
  };

  const handleGoogle = async () => {
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/` } });
    if (error) toast({ title: "Google sign-in failed", description: error.message, variant: "destructive" });
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (forgotStep === "email") {
        const { message } = await callFn("send-otp", { email: email.trim() });
        if (message) return void toast({ title: "Couldn't send the code", description: message, variant: "destructive" });
        toast({ title: "Check your email", description: `If ${email.trim()} has an account, a 6-digit code is on its way.` });
        setForgotStep("otp");
      } else if (forgotStep === "otp") {
        const { data, message } = await callFn("verify-otp", { email: email.trim(), otp });
        if (message || !data?.resetToken) return void toast({ title: "Code not accepted", description: message || "The code is wrong or has expired.", variant: "destructive" });
        setResetToken(data.resetToken);
        setForgotStep("newPassword");
      } else {
        if (password.length < 8) return void toast({ title: "Password too short", description: "Use at least 8 characters.", variant: "destructive" });
        if (password !== confirm) return void toast({ title: "Passwords don't match", variant: "destructive" });
        const { message } = await callFn("reset-password", { email: email.trim(), resetToken, newPassword: password });
        if (message) {
          toast({ title: "Reset failed", description: message, variant: "destructive" });
          if (/expired|start again/i.test(message)) { setForgotStep("email"); setOtp(""); setResetToken(""); }
          return;
        }
        toast({ title: "Password changed", description: "Sign in with your new password." });
        switchMode("signin");
      }
    } finally {
      setBusy(false);
    }
  };

  const title = mode === "signin" ? "Sign in" : mode === "signup" ? "Create your account" : "Reset your password";
  const sub = mode === "signin" ? `Welcome to ${companyName}` : mode === "signup"
    ? "After you sign up, the owner or an admin approves your account and chooses what you can use."
    : forgotStep === "email" ? "We'll email you a 6-digit code." : forgotStep === "otp" ? `Enter the code sent to ${email}.` : "Choose a new password.";

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF8F3] px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex flex-col items-center text-center">
          {logoUrl
            ? <img src={logoUrl} alt={companyName} className="h-14 max-w-[180px] object-contain" />
            : <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#173B2E] text-xl font-bold text-[#F2C14E]">{companyName.slice(0, 1)}</span>}
          <p className="mt-2 text-sm font-semibold text-[#132A20]/70">{companyName}</p>
        </div>

        <div className="rounded-2xl border border-black/[0.08] bg-white p-6 shadow-sm sm:p-8">
          {mode === "forgot" && (
            <button type="button" onClick={() => switchMode("signin")} className="mb-3 inline-flex items-center gap-1 text-sm text-[#132A20]/60 hover:text-[#132A20]">
              <ArrowLeft className="h-4 w-4" /> Back to sign in
            </button>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">{title}</h1>
          <p className="mt-1 text-sm text-[#132A20]/60">{sub}</p>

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

          {mode !== "forgot" && (
            <>
              <div className="my-5 flex items-center gap-3 text-xs text-[#132A20]/40"><span className="h-px flex-1 bg-black/10" />or<span className="h-px flex-1 bg-black/10" /></div>
              <Button type="button" variant="outline" onClick={handleGoogle} className="h-11 w-full rounded-xl border-black/15">Continue with Google</Button>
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
