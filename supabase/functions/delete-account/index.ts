// 📁 safesight/supabase/functions/delete-account/index.ts
// Permanently deletes the signed-in person's login (Google Play "account deletion" requirement).
//   POST { confirm: "DELETE", reason?: string }  with the user's own token (Authorization: Bearer …)
// Only the PERSON goes: their profile, attendance records, photo and selfies. Invoices, stock and other
// business records belong to Safesight and stay (the "created by" on them becomes empty).
// The owner account can't be deleted.
// Deploy: supabase functions deploy delete-account
// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function listAll(admin, bucket: string, prefix: string, depth = 0): Promise<string[]> {
  if (depth > 4) return [];
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error || !data?.length) break;
    for (const item of data) {
      const path = `${prefix}/${item.name}`;
      if (item.id === null || item.metadata == null) out.push(...(await listAll(admin, bucket, path, depth + 1)));
      else out.push(path);
    }
    if (data.length < 1000) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Please sign in first." }, 401);
    const { data: who, error: whoErr } = await admin.auth.getUser(token);
    const user = who?.user;
    if (whoErr || !user) return json({ error: "Your sign-in has expired. Sign in again and retry." }, 401);

    const body = await req.json().catch(() => ({}));
    if (String(body?.confirm ?? "").trim().toUpperCase() !== "DELETE") return json({ error: "Type DELETE to confirm." }, 400);
    const reason = String(body?.reason ?? "").slice(0, 500) || null;

    const { data: ok } = await admin.rpc("rate_limit_hit", { p_key: `delete-account:${user.id}`, p_max: 3, p_window_seconds: 3600 });
    if (ok === false) return json({ error: "Too many tries. Please wait an hour and try again." }, 429);

    const { data: row } = await admin.from("app_users").select("role, avatar_url").eq("id", user.id).maybeSingle();
    if (row?.role === "owner") return json({ error: "The owner account can't be deleted. Transfer ownership first (contact support)." }, 400);

    // Personal files: attendance selfies + profile photo
    let filesDeleted = 0;
    const selfies = await listAll(admin, "private-docs", `attendance/${user.id}`);
    for (let i = 0; i < selfies.length; i += 100) {
      const { error } = await admin.storage.from("private-docs").remove(selfies.slice(i, i + 100));
      if (!error) filesDeleted += Math.min(100, selfies.length - i);
    }
    const avatar = row?.avatar_url?.split("/object/public/branding/")[1];
    if (avatar) { const { error } = await admin.storage.from("branding").remove([decodeURIComponent(avatar)]); if (!error) filesDeleted++; }

    const { data: result, error: dataErr } = await admin.rpc("delete_account_data", { p_uid: user.id, p_reason: reason });
    if (dataErr) { console.error("delete_account_data", dataErr); return json({ error: "We couldn't delete your data. Please try again or contact support." }, 500); }

    const { error: delErr } = await admin.auth.admin.deleteUser(user.id);
    if (delErr) { console.error("deleteUser", delErr); return json({ error: "Your data was deleted, but closing the login failed. Please try again." }, 500); }

    return json({ success: true, filesDeleted, rowsDeleted: result?.rows_deleted ?? 0 });
  } catch (e) {
    console.error(e);
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});
