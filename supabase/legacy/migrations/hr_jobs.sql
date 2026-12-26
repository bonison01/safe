-- 📁 invoicenov2/supabase/hr_jobs.sql
-- HR module: job openings a company posts (used by the web app and the mobile app).
-- Who can use it: the company owner, admins, managers, and custom-role members with the "hr" permission.
-- Safe to run more than once.

create table if not exists public.hr_jobs (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users(id) on delete cascade,  -- the company
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  ref_no           text,
  title            text not null check (length(btrim(title)) > 0),
  department       text,
  employment_type  text default 'Full-time',
  work_mode        text default 'On-site',
  location         text,
  openings         integer not null default 1 check (openings > 0),
  salary_min       numeric check (salary_min is null or salary_min >= 0),
  salary_max       numeric check (salary_max is null or salary_max >= 0),
  salary_period    text default 'month' check (salary_period in ('month', 'year', 'day', 'hour')),
  show_salary      boolean not null default true,
  experience       text,
  qualification    text,
  description      text,
  responsibilities text,
  requirements     text,
  benefits         text,
  skills           text,
  how_to_apply     text,
  contact_name     text,
  contact_email    text,
  contact_phone    text,
  apply_link       text,
  last_date        date,
  status           text not null default 'open' check (status in ('draft', 'open', 'closed')),
  template         text not null default 'notice' check (template in ('notice', 'bold', 'modern', 'minimal')),
  accent           text check (accent is null or accent ~* '^#[0-9a-f]{6}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists idx_hr_jobs_owner on public.hr_jobs (owner_id, created_at desc);

-- Can the signed-in person use HR for this company?
create or replace function public.can_use_hr(p_owner uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() = p_owner
      or exists (
        select 1 from public.user_roles r
        where r.user_id = auth.uid()
          and r.company_owner_id = p_owner
          and (
            r.role in ('admin', 'manager')
            or (r.role = 'custom' and coalesce(r.custom_permissions ->> 'hr', 'false') = 'true')
          )
      );
$$;
revoke all on function public.can_use_hr(uuid) from public, anon;
grant execute on function public.can_use_hr(uuid) to authenticated;

-- Keep updated_at fresh
create or replace function public.hr_jobs_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.owner_id := old.owner_id;      -- a job can't be moved to another company
  new.created_by := old.created_by;
  return new;
end $$;
drop trigger if exists trg_hr_jobs_touch on public.hr_jobs;
create trigger trg_hr_jobs_touch before update on public.hr_jobs
  for each row execute function public.hr_jobs_touch();

alter table public.hr_jobs enable row level security;

drop policy if exists "HR jobs: read"   on public.hr_jobs;
drop policy if exists "HR jobs: add"    on public.hr_jobs;
drop policy if exists "HR jobs: edit"   on public.hr_jobs;
drop policy if exists "HR jobs: delete" on public.hr_jobs;

create policy "HR jobs: read"   on public.hr_jobs for select to authenticated using ((select public.can_use_hr(owner_id)));
create policy "HR jobs: add"    on public.hr_jobs for insert to authenticated with check ((select public.can_use_hr(owner_id)) and created_by = (select auth.uid()));
create policy "HR jobs: edit"   on public.hr_jobs for update to authenticated using ((select public.can_use_hr(owner_id))) with check ((select public.can_use_hr(owner_id)));
create policy "HR jobs: delete" on public.hr_jobs for delete to authenticated using ((select public.can_use_hr(owner_id)));

grant select, insert, update, delete on public.hr_jobs to authenticated;
revoke all on public.hr_jobs from anon;