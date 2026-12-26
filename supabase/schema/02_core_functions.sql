-- 📁 safesight/supabase/schema/02_core_functions.sql
-- Core functions used by the app and the edge functions. Run after 01_schema.sql.
-- Module functions (inventory, invoices, HR public pages, store) live in the later 1x_*.sql files.

-- ── Document numbers: INV-2026-0001 style, never repeats ──────────────────
create or replace function public.next_doc_number(p_type text, p_year int default extract(year from current_date)::int)
returns integer language plpgsql volatile security definer set search_path = public as $$
declare v int;
begin
  if not public.is_active_user() then raise exception 'Not allowed'; end if;
  insert into public.document_counters as c (doc_type, year, last_number) values (p_type, p_year, 1)
  on conflict (doc_type, year) do update set last_number = c.last_number + 1
  returning last_number into v;
  return v;
end $$;

-- ── Me: everything the app needs about the signed-in person in one call ──
create or replace function public.me()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', u.id, 'email', u.email, 'full_name', u.full_name, 'phone', u.phone, 'avatar_url', u.avatar_url,
    'status', u.status, 'role', u.role, 'permissions', u.permissions,
    'allowed_location_ids', coalesce(to_jsonb(u.allowed_location_ids), '[]'::jsonb),
    'history_access', u.history_access, 'attendance_exempt', u.attendance_exempt,
    'history_from', public.history_from(), 'history_to', public.history_to())
  from public.app_users u where u.id = auth.uid();
$$;

create or replace function public.touch_last_seen()
returns void language sql volatile security definer set search_path = public as $$
  update public.app_users set last_seen_at = now()
  where id = auth.uid() and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
$$;

-- ── Rate limits (edge functions and public forms) ─────────────────────────
create or replace function public.client_ip()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(current_setting('request.headers', true)::json ->> 'cf-connecting-ip', ''),
    nullif(split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1), ''),
    'unknown');
$$;

create or replace function public.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql volatile security definer set search_path = public, private as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if random() < 0.01 then delete from private.rate_limits where window_start < now() - interval '2 days'; end if;
  return v_hits <= p_max;
end $$;

create or replace function public.auth_user_id_by_email(p_email text)
returns uuid language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
$$;

-- ── Public branding (store page, job pages, onboarding) — no private fields ──
create or replace function public.public_brand()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', name, 'tagline', tagline, 'logo', logo_url, 'seal', seal_url,
                            'website', website, 'address', address)
  from public.company_settings;
$$;

-- ── Bank details for printing an invoice (bank_accounts itself is admin-only) ──
create or replace function public.invoice_bank_details()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.has_perm('invoices') then (
    select to_jsonb(b) - 'created_at' from public.bank_accounts b
    where b.show_on_invoice order by b.is_default desc, b.created_at limit 1) end;
$$;

-- ── Team: look up a signed-up person by email (to approve them) ────────────
create or replace function public.find_user_by_email(p_email text)
returns table (id uuid, email citext, full_name text, status user_status, role user_role)
language sql stable security definer set search_path = public as $$
  select u.id, u.email, u.full_name, u.status, u.role from public.app_users u
  where public.has_perm('team_settings') and u.email = lower(btrim(p_email));
$$;

-- ── Account deletion (called by the delete-account edge function, service role) ──
-- Business records stay (they belong to Safesight); only the person's login and profile go.
create or replace function public.delete_account_data(p_uid uuid, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare v_role user_role; v_rows int := 0; n int;
begin
  select role into v_role from public.app_users where id = p_uid;
  if v_role = 'owner' then raise exception 'The owner account cannot be deleted'; end if;
  delete from public.attendance where user_id = p_uid;  get diagnostics n = row_count; v_rows := v_rows + n;
  delete from public.app_users  where id = p_uid;       get diagnostics n = row_count; v_rows := v_rows + n;
  insert into public.account_deletions (user_id, reason) values (p_uid, left(p_reason, 500));
  return jsonb_build_object('ok', true, 'rows_deleted', v_rows);
end $$;

-- ── Who may call what ──────────────────────────────────────────────────────
do $$ declare f text; begin
  foreach f in array array['my_role()','is_active_user()','is_admin()','is_owner()','has_perm(text)',
                           'location_ok(uuid)','history_from()','history_to()','next_doc_number(text,integer)',
                           'me()','touch_last_seen()','invoice_bank_details()','find_user_by_email(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['client_ip()','rate_limit_hit(text,integer,integer)','auth_user_id_by_email(text)',
                           'delete_account_data(uuid,text)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  execute 'revoke all on function public.public_brand() from public';
  execute 'grant execute on function public.public_brand() to anon, authenticated';
end $$;

notify pgrst, 'reload schema';
