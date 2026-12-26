-- 📁 invoicenov2/supabase/hr_applicants.sql
-- HR module, part 2: a public application form for each job, and the applicants you get from it.
-- Run AFTER hr_jobs.sql. Safe to run more than once.
--
--   • Every job gets a secret link  /apply/<public_token>  — anyone with the link can apply (no login).
--   • Applicants can only: read that job's public details, upload a resume into that job's folder, and submit.
--     They can't see anything else (not even other applicants).
--   • Your team (owner, admins, managers, "HR & hiring" permission) sees applicants, resumes and notes.

-- ── Jobs: link + form settings ───────────────────────────────────────────────
alter table public.hr_jobs add column if not exists public_token uuid not null default gen_random_uuid();
alter table public.hr_jobs add column if not exists accept_applications boolean not null default true;
alter table public.hr_jobs add column if not exists resume_required boolean not null default true;
create unique index if not exists idx_hr_jobs_public_token on public.hr_jobs (public_token);

-- Is this job taking applications right now?
create or replace function public.hr_job_accepting(j public.hr_jobs)
returns boolean language sql stable as $$
  select j.status = 'open' and j.accept_applications and (j.last_date is null or j.last_date >= current_date);
$$;

-- ── Applicants ───────────────────────────────────────────────────────────────
create table if not exists public.hr_applicants (
  id                uuid primary key default gen_random_uuid(),
  job_id            uuid not null references public.hr_jobs(id) on delete cascade,
  owner_id          uuid not null references auth.users(id) on delete cascade,   -- the company (copied from the job)
  full_name         text not null check (length(btrim(full_name)) between 1 and 120),
  email             text check (email is null or length(email) <= 160),
  phone             text check (phone is null or length(phone) <= 30),
  location          text,
  current_title     text,
  current_company   text,
  experience_years  numeric check (experience_years is null or (experience_years >= 0 and experience_years <= 60)),
  current_salary    numeric check (current_salary is null or current_salary >= 0),
  expected_salary   numeric check (expected_salary is null or expected_salary >= 0),
  notice_period     text,
  linkedin          text,
  portfolio         text,
  cover_note        text check (cover_note is null or length(cover_note) <= 4000),
  resume_path       text,
  resume_name       text,
  resume_size       integer,
  status            text not null default 'new'
                    check (status in ('new', 'screening', 'shortlisted', 'interview', 'offered', 'hired', 'rejected', 'on_hold', 'withdrawn')),
  priority          boolean not null default false,
  rating            smallint check (rating is null or rating between 1 and 5),
  follow_up_date    date,
  follow_up_note    text,
  interview_at      timestamptz,
  source            text not null default 'form' check (source in ('form', 'manual', 'referral', 'walk_in', 'other')),
  last_contacted_at timestamptz,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_hr_applicants_job on public.hr_applicants (job_id, created_at desc);
create index if not exists idx_hr_applicants_followup on public.hr_applicants (owner_id, follow_up_date) where follow_up_date is not null;
-- One application per email per job
create unique index if not exists uq_hr_applicants_job_email on public.hr_applicants (job_id, lower(email)) where email is not null;

-- Notes / activity on an applicant (calls, emails, status changes…)
create table if not exists public.hr_applicant_notes (
  id           uuid primary key default gen_random_uuid(),
  applicant_id uuid not null references public.hr_applicants(id) on delete cascade,
  owner_id     uuid not null references auth.users(id) on delete cascade,
  author_id    uuid default auth.uid(),
  kind         text not null default 'note' check (kind in ('note', 'status', 'call', 'email', 'whatsapp', 'follow_up', 'interview', 'priority')),
  body         text not null check (length(body) between 1 and 4000),
  created_at   timestamptz not null default now()
);
create index if not exists idx_hr_notes_applicant on public.hr_applicant_notes (applicant_id, created_at desc);

-- ── Triggers ─────────────────────────────────────────────────────────────────
-- The company always comes from the job; created_at / job can't be changed later
create or replace function public.hr_applicants_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    select j.owner_id into new.owner_id from public.hr_jobs j where j.id = new.job_id;
    if new.owner_id is null then raise exception 'Job not found'; end if;
    new.email := nullif(lower(btrim(new.email)), '');
    return new;
  end if;
  new.owner_id   := old.owner_id;
  new.job_id     := old.job_id;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.email      := nullif(lower(btrim(new.email)), '');
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists trg_hr_applicants_guard on public.hr_applicants;
create trigger trg_hr_applicants_guard before insert or update on public.hr_applicants
  for each row execute function public.hr_applicants_guard();

-- Status / follow-up / priority changes are written to the applicant's activity automatically
create or replace function public.hr_applicants_log()
returns trigger language plpgsql security definer set search_path = public as $$
declare lbl text[] := array['new','New','screening','Screening','shortlisted','Shortlisted','interview','Interview','offered','Offered',
                            'hired','Hired','rejected','Rejected','on_hold','On hold','withdrawn','Withdrawn'];
begin
  if new.status is distinct from old.status then
    insert into public.hr_applicant_notes (applicant_id, owner_id, author_id, kind, body)
    values (new.id, new.owner_id, auth.uid(), 'status',
      'Status: ' || coalesce(lbl[array_position(lbl, old.status) + 1], old.status) || ' → ' || coalesce(lbl[array_position(lbl, new.status) + 1], new.status));
  end if;
  if new.follow_up_date is distinct from old.follow_up_date then
    insert into public.hr_applicant_notes (applicant_id, owner_id, author_id, kind, body)
    values (new.id, new.owner_id, auth.uid(), 'follow_up',
      case when new.follow_up_date is null then 'Follow-up done / cleared'
           else 'Follow-up set for ' || to_char(new.follow_up_date, 'DD Mon YYYY') || coalesce(' — ' || nullif(btrim(new.follow_up_note), ''), '') end);
  end if;
  if new.interview_at is distinct from old.interview_at and new.interview_at is not null then
    insert into public.hr_applicant_notes (applicant_id, owner_id, author_id, kind, body)
    values (new.id, new.owner_id, auth.uid(), 'interview', 'Interview scheduled for ' || to_char(new.interview_at at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM'));
  end if;
  if new.priority is distinct from old.priority then
    insert into public.hr_applicant_notes (applicant_id, owner_id, author_id, kind, body)
    values (new.id, new.owner_id, auth.uid(), 'priority', case when new.priority then 'Marked as priority' else 'Removed from priority' end);
  end if;
  return new;
end $$;
drop trigger if exists trg_hr_applicants_log on public.hr_applicants;
create trigger trg_hr_applicants_log after update on public.hr_applicants
  for each row execute function public.hr_applicants_log();

create or replace function public.hr_notes_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select a.owner_id into new.owner_id from public.hr_applicants a where a.id = new.applicant_id;
  if new.owner_id is null then raise exception 'Applicant not found'; end if;
  return new;
end $$;
drop trigger if exists trg_hr_notes_guard on public.hr_applicant_notes;
create trigger trg_hr_notes_guard before insert on public.hr_applicant_notes
  for each row execute function public.hr_notes_guard();

-- ── Team access (RLS) ────────────────────────────────────────────────────────
alter table public.hr_applicants enable row level security;
alter table public.hr_applicant_notes enable row level security;

drop policy if exists "HR applicants: team" on public.hr_applicants;
create policy "HR applicants: team" on public.hr_applicants for all to authenticated
  using ((select public.can_use_hr(owner_id)))
  with check (public.can_use_hr((select j.owner_id from public.hr_jobs j where j.id = job_id)));

drop policy if exists "HR notes: team read" on public.hr_applicant_notes;
drop policy if exists "HR notes: team add" on public.hr_applicant_notes;
drop policy if exists "HR notes: author delete" on public.hr_applicant_notes;
create policy "HR notes: team read" on public.hr_applicant_notes for select to authenticated using ((select public.can_use_hr(owner_id)));
create policy "HR notes: team add" on public.hr_applicant_notes for insert to authenticated
  with check (public.can_use_hr((select a.owner_id from public.hr_applicants a where a.id = applicant_id)) and author_id = (select auth.uid()));
create policy "HR notes: author delete" on public.hr_applicant_notes for delete to authenticated
  using (author_id = (select auth.uid()) and kind not in ('status', 'follow_up', 'interview', 'priority'));

grant select, insert, update, delete on public.hr_applicants to authenticated;
grant select, insert, delete on public.hr_applicant_notes to authenticated;
revoke all on public.hr_applicants, public.hr_applicant_notes from anon;

-- ── Public form (no login) ───────────────────────────────────────────────────
-- The job's public details + company header, for /apply/<token>
create or replace function public.hr_public_job(p_token uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', j.id, 'title', j.title, 'department', j.department, 'employment_type', j.employment_type, 'work_mode', j.work_mode,
    'location', j.location, 'openings', j.openings,
    'salary_min', case when j.show_salary then j.salary_min end, 'salary_max', case when j.show_salary then j.salary_max end,
    'salary_period', j.salary_period, 'show_salary', j.show_salary,
    'experience', j.experience, 'qualification', j.qualification, 'description', j.description,
    'responsibilities', j.responsibilities, 'requirements', j.requirements, 'benefits', j.benefits, 'skills', j.skills,
    'how_to_apply', j.how_to_apply, 'last_date', j.last_date, 'accent', j.accent, 'ref_no', j.ref_no,
    'resume_required', j.resume_required,
    'accepting', public.hr_job_accepting(j),
    'company', jsonb_build_object('name', b.business_name, 'address', b.business_address, 'phone', b.business_phone,
                                  'email', b.business_email, 'logo', b.logo_url)
  )
  from public.hr_jobs j
  left join public.business_settings b on b.user_id = j.owner_id
  where j.public_token = p_token and j.status <> 'draft';
$$;

-- Submit an application. Returns {"ok": true}. Errors come back as readable messages.
create or replace function public.hr_submit_application(p_token uuid, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  j public.hr_jobs;
  v_email text := nullif(lower(btrim(p ->> 'email')), '');
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  v_name  text := nullif(btrim(p ->> 'full_name'), '');
  v_path  text := nullif(p ->> 'resume_path', '');
  v_id    uuid;
  num     numeric;
begin
  -- Spam trap: real people never fill the hidden "website" box
  if coalesce(p ->> 'website', '') <> '' then return jsonb_build_object('ok', true); end if;

  select * into j from public.hr_jobs where public_token = p_token;
  if not found or j.status = 'draft' then raise exception 'This application link is not valid.'; end if;
  if not public.hr_job_accepting(j) then raise exception 'Sorry — this job is no longer accepting applications.'; end if;

  if v_name is null then raise exception 'Please enter your full name.'; end if;
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Please enter a valid email address.'; end if;
  if v_phone is null or length(regexp_replace(v_phone, '\D', '', 'g')) < 7 then raise exception 'Please enter a valid phone number.'; end if;
  if j.resume_required and v_path is null then raise exception 'Please attach your resume.'; end if;

  -- The resume must be in this job's folder and actually uploaded
  if v_path is not null then
    if split_part(v_path, '/', 1) <> p_token::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-resumes' and o.name = v_path) then
      raise exception 'The resume upload didn''t finish — please attach it again.';
    end if;
  end if;

  if exists (select 1 from public.hr_applicants a where a.job_id = j.id and a.email = v_email) then
    raise exception 'You have already applied for this job with this email.';
  end if;
  -- Flood guard: at most 60 applications per job per 10 minutes
  if (select count(*) from public.hr_applicants a where a.job_id = j.id and a.created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'Too many applications right now — please try again in a few minutes.';
  end if;

  insert into public.hr_applicants (
    job_id, owner_id, full_name, email, phone, location, current_title, current_company,
    experience_years, current_salary, expected_salary, notice_period, linkedin, portfolio, cover_note,
    resume_path, resume_name, resume_size, source, created_by
  ) values (
    j.id, j.owner_id, left(v_name, 120), left(v_email, 160), left(v_phone, 30),
    left(nullif(btrim(p ->> 'location'), ''), 120), left(nullif(btrim(p ->> 'current_title'), ''), 120), left(nullif(btrim(p ->> 'current_company'), ''), 120),
    case when (p ->> 'experience_years') ~ '^\d+(\.\d+)?$' then least((p ->> 'experience_years')::numeric, 60) end,
    case when (p ->> 'current_salary') ~ '^\d+(\.\d+)?$' then (p ->> 'current_salary')::numeric end,
    case when (p ->> 'expected_salary') ~ '^\d+(\.\d+)?$' then (p ->> 'expected_salary')::numeric end,
    left(nullif(btrim(p ->> 'notice_period'), ''), 60), left(nullif(btrim(p ->> 'linkedin'), ''), 300), left(nullif(btrim(p ->> 'portfolio'), ''), 300),
    left(nullif(btrim(p ->> 'cover_note'), ''), 4000),
    v_path, left(nullif(p ->> 'resume_name', ''), 200),
    case when (p ->> 'resume_size') ~ '^\d+$' then (p ->> 'resume_size')::int end,
    'form', null
  ) returning id into v_id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.hr_public_job(uuid) from public;
revoke all on function public.hr_submit_application(uuid, jsonb) from public;
grant execute on function public.hr_public_job(uuid) to anon, authenticated;
grant execute on function public.hr_submit_application(uuid, jsonb) to anon, authenticated;

-- ── Resumes: private storage bucket ──────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-resumes', 'hr-resumes', false, 5242880,
        array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Helpers for the storage rules (folder name = the job's public token)
create or replace function public.hr_token_accepting(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hr_jobs j where j.public_token::text = p_token and public.hr_job_accepting(j));
$$;
create or replace function public.hr_token_owner(p_token text)
returns uuid language sql stable security definer set search_path = public as $$
  select j.owner_id from public.hr_jobs j where j.public_token::text = p_token;
$$;
grant execute on function public.hr_token_accepting(text) to anon, authenticated;
grant execute on function public.hr_token_owner(text) to authenticated;

drop policy if exists "HR resumes: applicants upload" on storage.objects;
drop policy if exists "HR resumes: team upload" on storage.objects;
drop policy if exists "HR resumes: team read" on storage.objects;
drop policy if exists "HR resumes: team delete" on storage.objects;
-- Applicants: upload only (no reading, no overwriting) into a job that's taking applications
create policy "HR resumes: applicants upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'hr-resumes' and public.hr_token_accepting((storage.foldername(name))[1]));
-- Team: add resumes for walk-ins, read and delete
create policy "HR resumes: team upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-resumes' and public.can_use_hr(public.hr_token_owner((storage.foldername(name))[1])));
create policy "HR resumes: team read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-resumes' and public.can_use_hr(public.hr_token_owner((storage.foldername(name))[1])));
create policy "HR resumes: team delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-resumes' and public.can_use_hr(public.hr_token_owner((storage.foldername(name))[1])));