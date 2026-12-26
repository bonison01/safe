// 📁 safesight/supabase/functions/reset-password/index.ts
// Forgot password, step 3: set the new password. Requires the one-time token from verify-otp
// (before this fix, anyone could reset any account's password with just the email).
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
const EXPIRED = { error: "This reset link has expired. Please start again." };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Not allowed." }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email ?? "").trim().toLowerCase();
    const token = String(body.resetToken ?? "");
    const newPassword = String(body.newPassword ?? "");
    if (!email || !/^[0-9a-f]{64}$/.test(token)) return json(EXPIRED, 400);
    if (newPassword.length < 8 || newPassword.length > 72) return json({ error: "Use a password of 8 to 72 characters." }, 400);

    const db = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
    const { data: ok } = await db.rpc("rate_limit_hit", { p_key: `reset:${clientIp(req)}`, p_max: 10, p_window_seconds: 600 });
    if (ok !== true) return json({ error: "Too many tries. Please wait 10 minutes." }, 429);

    // The token is single-use: take it in the same step as checking it
    const { data: row } = await db.from("password_reset_otps")
      .update({ reset_token_hash: null, reset_expires_at: null })
      .eq("email", email).eq("reset_token_hash", await sha256(token)).gte("reset_expires_at", new Date().toISOString())
      .select("id").maybeSingle();
    if (!row) return json(EXPIRED, 400);

    const { data: userId } = await db.rpc("auth_user_id_by_email", { p_email: email });
    if (!userId) return json(EXPIRED, 400);
    // The code reached their inbox, so the email is theirs: confirm it too. Otherwise someone who never
    // opened the sign-up link would set a new password and still not be able to sign in.
    const { error } = await db.auth.admin.updateUserById(userId, { password: newPassword, email_confirm: true });
    if (error) return json({ error: /password/i.test(error.message) ? error.message : "Couldn't change the password. Please try again." }, 400);

    return json({ success: true });
  } catch (err) {
    console.error("reset-password", err);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});