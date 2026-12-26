// 📁 safesight/supabase/functions/send-otp/index.ts
// Forgot password, step 1: email a 6-digit code (valid 10 minutes).
// Security: random code from crypto, stored only as a hash, rate-limited per email and per IP,
// and the answer is the same whether or not an account exists (no email lookups for attackers).
// Needs supabase/security_hardening.sql.
// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
// nodemailer works on Supabase's Deno 2 runtime (deno.land/x/smtp crashes there: "Deno.writeAll is not a function").
// Gmail over port 465 — Supabase blocks outgoing ports 25 and 587.
import nodemailer from "npm:nodemailer@6.9.16";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clientIp = (req: Request) => (req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim()) || "unknown";
const sha256 = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const SENT = { success: true, message: "If an account exists for this email, a 6-digit code has been sent." };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Not allowed." }, 405);
  // Which step failed is shown as a short code (no private details) so problems are quick to find;
  // the full reason is in Supabase → Edge Functions → send-otp → Logs.
  let step = "START";
  try {
    const { email: raw } = await req.json().catch(() => ({}));
    const email = String(raw ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "Please enter a valid email address." }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const hit = async (key: string, max: number, seconds: number) => {
      const { data, error } = await db.rpc("rate_limit_hit", { p_key: key, p_max: max, p_window_seconds: seconds });
      if (error) throw error;   // e.g. security_hardening.sql not run yet → shows as code LIMITS
      return data === true;
    };
    const ip = clientIp(req);
    step = "LIMITS";
    // Per email: 1 a minute, 5 an hour. Per IP: 10 an hour (stops email bombing and Gmail getting blocked).
    if (!(await hit(`otp1m:${email}`, 1, 60))) return json({ error: "Please wait a minute before asking for another code." }, 429);
    if (!(await hit(`otp1h:${email}`, 5, 3600)) || !(await hit(`otpip:${ip}`, 10, 3600)))
      return json({ error: "Too many requests. Please try again in an hour." }, 429);

    step = "LOOKUP";
    const { data: userId, error: lookupError } = await db.rpc("auth_user_id_by_email", { p_email: email });
    if (lookupError) throw lookupError;
    if (!userId) return json(SENT);   // same answer as success

    step = "SAVE";
    const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000;
    const otp = String(n).padStart(6, "0");
    await db.from("password_reset_otps").update({ used: true }).eq("email", email).eq("used", false);
    const { error: insertError } = await db.from("password_reset_otps").insert({
      email, otp: null, otp_hash: await sha256(`${email}:${otp}`), attempts: 0,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) throw insertError;

    step = "EMAIL";
    const mailer = nodemailer.createTransport({
      host: "smtp.gmail.com", port: 465, secure: true,
      auth: { user: Deno.env.get("GMAIL_USER"), pass: (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, "") },
    });
    await mailer.sendMail({
      from: `"Safesight" <${Deno.env.get("GMAIL_USER")}>`,
      to: email,
      subject: "Your Safesight password reset code",
      text: `Your Safesight password reset code is ${otp}. It expires in 10 minutes. Never share this code.`,
      html: `
        <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #e5e7eb;border-radius:12px;">
          <h2 style="color:#173B2E;">Password reset</h2>
          <p style="color:#374151;">Use this code to reset your password. It expires in <strong>10 minutes</strong>.</p>
          <div style="background:#FAF8F3;border-radius:8px;padding:20px;text-align:center;margin:24px 0;">
            <span style="font-size:36px;font-weight:bold;letter-spacing:10px;color:#132A20;">${otp}</span>
          </div>
          <p style="color:#6b7280;font-size:13px;">Never share this code. If you didn't ask for it, ignore this email — your password stays the same.</p>
        </div>`,
    });
    return json(SENT);
  } catch (err) {
    console.error("send-otp failed at", step, err);
    return json({ error: `Couldn't send the code right now. Please try again. (code: ${step})` }, 500);
  }
});