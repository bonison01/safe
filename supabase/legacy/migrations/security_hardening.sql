-- 📁 invoicenov2/supabase/security_hardening.sql
-- Security fixes for Mateng (web + mobile share this database). Safe to run more than once.
-- Run AFTER all the hr_*.sql files. Then deploy the 3 updated edge functions and the updated web pages
-- (Auth.tsx, PublicStore.tsx, EmployeeOnboarding.tsx) — the old pages stop working once step 5 runs.
--
--   1. Rate limits (per IP address and per company) for everything open to the public
--   2. Password-reset codes: locked table, hashed codes, attempt limits, service-only user lookup
--   3. Job applications + resume uploads: per-IP limits
--   4. Public store / employee onboarding: safe functions that return / accept only what's needed
--   5. Close anonymous access to business_settings, profiles and employees (bank details, phones…)
--   6. business-docs storage: anonymous upload only for onboarding photos, never overwrite / delete

create extension if not exists pgcrypto;
create schema if not exists private;          -- not exposed through the API
revoke all on schema private from public, anon, authenticated;

-- ═══ 1. Rate limits ══════════════════════════════════════════════════════════
create table if not exists private.rate_limits (
  key          text        not null,
  window_start timestamptz not null,
  hits         integer     not null default 0,
  primary key (key, window_start)
);
create index if not exists rate_limits_old on private.rate_limits (window_start);

-- The caller's IP address as seen by Supabase (Cloudflare header first)
create or replace function public.client_ip()
returns text language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif(current_setting('request.headers', true)::json ->> 'cf-connecting-ip', ''),
    nullif(split_part(current_setting('request.headers', true)::json ->> 'x-forwarded-for', ',', 1), ''),
    'unknown');
$$;

-- Counts one hit for `p_key` in the current fixed window; false once `p_max` is passed.
create or replace function public.rate_limit_hit(p_key text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql volatile security definer set search_path = public, private as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  -- Housekeeping now and then
  if random() < 0.01 then delete from private.rate_limits where window_start < now() - interval '2 days'; end if;
  return v_hits <= p_max;
end $$;

-- Only other database functions and the edge functions (service role) may use these
revoke all on function public.client_ip() from public, anon, authenticated;
revoke all on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.client_ip() to service_role;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;

-- ═══ 2. Password-reset codes ═════════════════════════════════════════════════
create table if not exists public.password_reset_otps (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  otp text,
  expires_at timestamptz not null,
  used boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.password_reset_otps add column if not exists otp_hash text;
alter table public.password_reset_otps add column if not exists attempts integer not null default 0;
alter table public.password_reset_otps add column if not exists reset_token_hash text;
alter table public.password_reset_otps add column if not exists reset_expires_at timestamptz;
alter table public.password_reset_otps add column if not exists created_at timestamptz not null default now();
alter table public.password_reset_otps alter column otp drop not null;
-- Old plain-text codes are useless after this; clear them
update public.password_reset_otps set otp = null, used = true where otp is not null;
create index if not exists password_reset_otps_email on public.password_reset_otps (lower(email), created_at desc);

-- Nobody but the edge functions (service role) may touch this table
alter table public.password_reset_otps enable row level security;
do $$ declare p record; begin
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'password_reset_otps' loop
    execute format('drop policy %I on public.password_reset_otps', p.policyname);
  end loop;
end $$;
revoke all on public.password_reset_otps from anon, authenticated;

-- Account lookup by email for the edge functions (replaces listUsers(), which only sees the first 50 users)
create or replace function public.auth_user_id_by_email(p_email text)
returns uuid language sql stable security definer set search_path = public, auth as $$
  select u.id from auth.users u where lower(u.email) = lower(btrim(p_email)) limit 1;
$$;
revoke all on function public.auth_user_id_by_email(text) from public, anon, authenticated;
grant execute on function public.auth_user_id_by_email(text) to service_role;

-- ═══ 3. Job applications & resume uploads ════════════════════════════════════
-- Per IP: 5 applications / 10 min, 20 / day (on top of 60 per job / 10 min and one per email per job)
create or replace function public.hr_applicants_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_ip text := public.client_ip();
begin
  if auth.uid() is null then  -- public form only; the team adding walk-ins isn't limited
    if not public.rate_limit_hit('apply10m:' || v_ip, 5, 600) or not public.rate_limit_hit('apply1d:' || v_ip, 20, 86400) then
      raise exception 'Too many applications from your network. Please try again later.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_hr_applicants_rate_limit on public.hr_applicants;
create trigger trg_hr_applicants_rate_limit before insert on public.hr_applicants
  for each row execute function public.hr_applicants_rate_limit();

-- Resume uploads: job must be taking applications; per IP 10 / 10 min; per job 120 / hour
create or replace function public.hr_resume_upload_ok(p_token text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.hr_token_accepting(p_token) then return false; end if;
  if auth.uid() is null and not public.rate_limit_hit('resume:' || public.client_ip(), 10, 600) then return false; end if;
  return public.rate_limit_hit('resumejob:' || p_token, 120, 3600);
end $$;
revoke all on function public.hr_resume_upload_ok(text) from public;
grant execute on function public.hr_resume_upload_ok(text) to anon, authenticated;

drop policy if exists "HR resumes: applicants upload" on storage.objects;
create policy "HR resumes: applicants upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'hr-resumes' and public.hr_resume_upload_ok((storage.foldername(name))[1]));

-- Internal helper from hr_applicants.sql: Supabase lets everyone run new functions by default; visitors don't need this one
do $$ begin
  if to_regprocedure('public.hr_token_owner(text)') is not null then
    revoke all on function public.hr_token_owner(text) from public, anon;
    grant execute on function public.hr_token_owner(text) to authenticated;
  end if;
end $$;

-- ═══ 4. Public store & employee onboarding ═══════════════════════════════════
-- Only the name / logo / seal — never phone, email, bank details or signatures
create or replace function public.public_business_brand(p_owner uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', coalesce(nullif(btrim(b.business_name), ''), 'Store'),
    'logo', b.logo_url,
    'seal', b.seal_url)
  from public.business_settings b where b.user_id = p_owner;
$$;
revoke all on function public.public_business_brand(uuid) from public;
grant execute on function public.public_business_brand(uuid) to anon, authenticated;

-- Employee self-onboarding: only these fields, checked, rate-limited (per IP 5 / hour, per company 30 / hour)
create or replace function public.employee_onboard_submit(p_owner uuid, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_name  text := nullif(btrim(left(p ->> 'name', 120)), '');
  v_empid text := nullif(btrim(left(p ->> 'employee_id', 40)), '');
  v_email text := nullif(lower(btrim(left(p ->> 'email', 160))), '');
  v_phone text := nullif(btrim(left(p ->> 'phone', 30)), '');
  v_photo text := nullif(btrim(p ->> 'photo_url'), '');
  v_join  date;
  v_id uuid;
begin
  if not exists (select 1 from public.business_settings where user_id = p_owner) and not exists (select 1 from auth.users where id = p_owner) then
    raise exception 'This onboarding link is not valid.';
  end if;
  if not public.rate_limit_hit('onboard:' || public.client_ip(), 5, 3600) or not public.rate_limit_hit('onboardco:' || p_owner, 30, 3600) then
    raise exception 'Too many submissions. Please try again later.';
  end if;
  if v_name is null or v_empid is null then raise exception 'Please enter your name and employee ID.'; end if;
  if v_email is null and v_phone is null then raise exception 'Please enter an email or phone number.'; end if;
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Please enter a valid email address.'; end if;
  -- Photos only from this company's onboarding folder
  if v_photo is not null and position('/business-docs/' || p_owner::text || '/employees/onboard_' in v_photo) = 0 then v_photo := null; end if;
  begin v_join := nullif(p ->> 'date_of_joining', '')::date; exception when others then v_join := null; end;

  insert into public.employees (user_id, name, employee_id, designation, department, email, phone, blood_group,
                                date_of_joining, address, emergency_contact, photo_url, template)
  values (p_owner, v_name, v_empid, nullif(btrim(left(p ->> 'designation', 80)), ''), nullif(btrim(left(p ->> 'department', 80)), ''),
          v_email, v_phone, nullif(left(p ->> 'blood_group', 5), ''), v_join, nullif(btrim(left(p ->> 'address', 400)), ''),
          nullif(btrim(left(p ->> 'emergency_contact', 120)), ''), v_photo, 'classic')
  returning id into v_id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.employee_onboard_submit(uuid, jsonb) from public;
grant execute on function public.employee_onboard_submit(uuid, jsonb) to anon, authenticated;

-- ═══ 5. Close anonymous access to private tables ═════════════════════════════
-- Drops any rule on these tables that lets someone in WITHOUT checking who they are (no auth.uid() in it).
-- Owner / team rules all check auth.uid(), so they stay. Each dropped rule is listed as a NOTICE.
do $$ declare p record; begin
  for p in
    select tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('business_settings', 'profiles', 'employees')
      and coalesce(qual, '') !~ 'uid\(\)' and coalesce(with_check, '') !~ 'uid\(\)'
      and ('anon' = any(roles) or 'public' = any(roles))
  loop
    raise notice 'Dropping open rule "%" on %', p.policyname, p.tablename;
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;
do $$ begin
  if to_regclass('public.business_settings') is not null then revoke all on public.business_settings from anon; end if;
  if to_regclass('public.profiles') is not null then revoke all on public.profiles from anon; end if;
  if to_regclass('public.employees') is not null then revoke all on public.employees from anon; end if;
end $$;

-- ═══ 6. business-docs storage (logos, seals, signatures, employee photos) ═══
-- Drop open rules that let anyone write, overwrite or delete there, then allow only new onboarding photos.
do $$ declare p record; begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ~ 'business-docs' or coalesce(with_check, '') ~ 'business-docs')
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
      and coalesce(qual, '') !~ 'uid\(\)' and coalesce(with_check, '') !~ 'uid\(\)'
      and coalesce(qual, '') !~ '(docs_folder_ok|onboard_photo_upload_ok)' and coalesce(with_check, '') !~ '(docs_folder_ok|onboard_photo_upload_ok)'
  loop
    raise notice 'Dropping open storage rule "%"', p.policyname;
    execute format('drop policy %I on storage.objects', p.policyname);
  end loop;
end $$;

-- Owner and their team: read / write / overwrite / delete only inside their own company's folder ({owner id}/…)
create or replace function public.docs_folder_ok(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select (storage.foldername(p_name))[1] = auth.uid()::text
      or exists (select 1 from public.user_roles r
                 where r.user_id = auth.uid() and r.company_owner_id::text = (storage.foldername(p_name))[1]);
$$;
revoke all on function public.docs_folder_ok(text) from public, anon;
grant execute on function public.docs_folder_ok(text) to authenticated;

drop policy if exists "business-docs: company read"   on storage.objects;
drop policy if exists "business-docs: company add"    on storage.objects;
drop policy if exists "business-docs: company change" on storage.objects;
drop policy if exists "business-docs: company delete" on storage.objects;
create policy "business-docs: company read"   on storage.objects for select to authenticated using (bucket_id = 'business-docs' and public.docs_folder_ok(name));
create policy "business-docs: company add"    on storage.objects for insert to authenticated with check (bucket_id = 'business-docs' and public.docs_folder_ok(name));
create policy "business-docs: company change" on storage.objects for update to authenticated using (bucket_id = 'business-docs' and public.docs_folder_ok(name)) with check (bucket_id = 'business-docs' and public.docs_folder_ok(name));
create policy "business-docs: company delete" on storage.objects for delete to authenticated using (bucket_id = 'business-docs' and public.docs_folder_ok(name));

create or replace function public.onboard_photo_upload_ok(p_name text)
returns boolean language plpgsql volatile security definer set search_path = public as $$
declare v_owner uuid;
begin
  -- {owner id}/employees/onboard_<time>.<jpg|jpeg|png|webp>
  if p_name !~* '^[0-9a-f-]{36}/employees/onboard_[0-9]+\.(jpe?g|png|webp)$' then return false; end if;
  v_owner := split_part(p_name, '/', 1)::uuid;
  if not exists (select 1 from auth.users where id = v_owner) then return false; end if;
  return public.rate_limit_hit('onboardphoto:' || public.client_ip(), 6, 3600);
end $$;
revoke all on function public.onboard_photo_upload_ok(text) from public;
grant execute on function public.onboard_photo_upload_ok(text) to anon, authenticated;

drop policy if exists "Onboarding: new employee photo" on storage.objects;
create policy "Onboarding: new employee photo" on storage.objects for insert to anon
  with check (bucket_id = 'business-docs' and public.onboard_photo_upload_ok(name));

-- ═══ 7. Account requests (login page "request access" — web and mobile) ══════
-- The public can only add a request (rate-limited); nobody can read them through the app.
-- You see them in the Supabase dashboard (Table editor → signup_requests).
do $$ declare p record; begin
  if to_regclass('public.signup_requests') is null then return; end if;
  execute 'alter table public.signup_requests enable row level security';
  for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'signup_requests' loop
    execute format('drop policy %I on public.signup_requests', p.policyname);
  end loop;
  execute 'revoke all on public.signup_requests from anon, authenticated';
  execute 'grant insert on public.signup_requests to anon, authenticated';
  execute $p$create policy "Account requests: anyone can send one" on public.signup_requests for insert to anon, authenticated with check (true)$p$;
end $$;

create or replace function public.signup_requests_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.rate_limit_hit('signupreq:' || public.client_ip(), 3, 3600) then
    raise exception 'Too many requests. Please try again in an hour.';
  end if;
  return new;
end $$;
do $$ begin
  if to_regclass('public.signup_requests') is not null then
    execute 'drop trigger if exists trg_signup_requests_rate_limit on public.signup_requests';
    execute 'create trigger trg_signup_requests_rate_limit before insert on public.signup_requests for each row execute function public.signup_requests_rate_limit()';
  end if;
end $$;