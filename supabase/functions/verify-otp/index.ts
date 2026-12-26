// 📁 safesight/supabase/functions/verify-otp/index.ts
// Forgot password, step 2: check the 6-digit code. 5 wrong tries kills the code.
// A correct code returns a one-time reset token (valid 15 minutes) that reset-password requires.
// Needs supabase/security_hardening.sql.
// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": Deno.env.get("ALLOWED_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const clientIp = (req: Request) => (req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim()) || "unknown";
const sha256 = async (s: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");
const MAX_TRIES = 5;
const INVALID = { error: "Invalid or expired code." };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Not allowed." }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const otp = String(body.otp ?? "").replace(/\D/g, "");
    if (!email || otp.length !== 6) return json(INVALID, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const { data: ok } = await db.rpc("rate_limit_hit", { p_key: `verify:${clientIp(req)}`, p_max: 20, p_window_seconds: 600 });
    if (ok !== true) return json({ error: "Too many tries. Please wait 10 minutes." }, 429);

    const { data: row } = await db.from("password_reset_otps")
      .select("id, otp_hash, attempts")
      .eq("email", email).eq("used", false).gte("expires_at", new Date().toISOString())
      .not("otp_hash", "is", null)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!row) return json(INVALID, 400);
    if (row.attempts >= MAX_TRIES) {
      await db.from("password_reset_otps").update({ used: true }).eq("id", row.id);
      return json({ error: "Too many wrong tries. Please ask for a new code." }, 400);
    }

    if ((await sha256(`${email}:${otp}`)) !== row.otp_hash) {
      const attempts = row.attempts + 1;
      await db.from("password_reset_otps").update({ attempts, used: attempts >= MAX_TRIES }).eq("id", row.id);
      return json(attempts >= MAX_TRIES ? { error: "Too many wrong tries. Please ask for a new code." } : INVALID, 400);
    }

    // Correct: the code is used up; hand back a one-time token for setting the new password
    const token = Array.from(crypto.getRandomValues(new Uint8Array(32))).map((b) => b.toString(16).padStart(2, "0")).join("");
    await db.from("password_reset_otps").update({
      used: true, otp_hash: null,
      reset_token_hash: await sha256(token),
      reset_expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    }).eq("id", row.id);
    return json({ success: true, resetToken: token });
  } catch (err) {
    console.error("verify-otp", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});