-- 📁 invoicenov2/supabase/hr_locations.sql
-- HR × store locations (run AFTER hr_permissions.sql). Safe to run more than once.
--
-- Each job can belong to one of the company's locations (inventory_settings.store_locations),
-- or to none = company-wide. Team members limited to some locations (user_roles.allowed_locations):
--   • see jobs at their locations + company-wide jobs (view only), and those jobs' applicants
--   • can create / edit jobs and manage applicants only at their own locations
-- Owner, admins and anyone without a location limit: every job, as before.

alter table public.hr_jobs add column if not exists store_location text;
create index if not exists idx_hr_jobs_owner_loc on public.hr_jobs (owner_id, store_location);

-- Is this location OK for the signed-in person in this company?  p_write = create / change.
-- allowed_locations is read through to_jsonb() so it works whether the column is text[] or jsonb.
create or replace function public.hr_loc_ok(p_owner uuid, p_loc text, p_write boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when auth.uid() = p_owner then true
    else coalesce((
      select case
        when r.role = 'admin' then true
        when jsonb_typeof(to_jsonb(r.allowed_locations)) is distinct from 'array'
          or jsonb_array_length(to_jsonb(r.allowed_locations)) = 0 then true      -- no limit
        when nullif(btrim(p_loc), '') is null then not p_write                     -- company-wide: view only
        else to_jsonb(r.allowed_locations) ? p_loc
      end
      from public.user_roles r
      where r.user_id = auth.uid() and r.company_owner_id = p_owner
      limit 1
    ), false)
  end;
$$;
revoke all on function public.hr_loc_ok(uuid, text, boolean) from public, anon;
grant execute on function public.hr_loc_ok(uuid, text, boolean) to authenticated;

-- Same, for a job (used by applicants, notes and resumes)
create or replace function public.hr_job_ok(p_job uuid, p_perm text, p_write boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select public.hr_can(j.owner_id, p_perm) and public.hr_loc_ok(j.owner_id, j.store_location, p_write)
    from public.hr_jobs j where j.id = p_job
  ), false);
$$;
revoke all on function public.hr_job_ok(uuid, text, boolean) from public, anon;
grant execute on function public.hr_job_ok(uuid, text, boolean) to authenticated;

create or replace function public.hr_token_job(p_token text)
returns uuid language sql stable security definer set search_path = public as $$
  select j.id from public.hr_jobs j where j.public_token::text = p_token limit 1;
$$;
revoke all on function public.hr_token_job(text) from public, anon;
grant execute on function public.hr_token_job(text) to authenticated;

-- ── Jobs ──────────────────────────────────────────────────────────────────────
drop policy if exists "HR jobs: read"   on public.hr_jobs;
drop policy if exists "HR jobs: add"    on public.hr_jobs;
drop policy if exists "HR jobs: edit"   on public.hr_jobs;
drop policy if exists "HR jobs: delete" on public.hr_jobs;
create policy "HR jobs: read" on public.hr_jobs for select to authenticated
  using ((select public.hr_can(owner_id, 'hr')) and public.hr_loc_ok(owner_id, store_location, false));
create policy "HR jobs: add" on public.hr_jobs for insert to authenticated
  with check ((select public.hr_can(owner_id, 'hr_jobs')) and public.hr_loc_ok(owner_id, store_location, true) and created_by = (select auth.uid()));
create policy "HR jobs: edit" on public.hr_jobs for update to authenticated
  using ((select public.hr_can(owner_id, 'hr_jobs')) and public.hr_loc_ok(owner_id, store_location, true))
  with check ((select public.hr_can(owner_id, 'hr_jobs')) and public.hr_loc_ok(owner_id, store_location, true));
create policy "HR jobs: delete" on public.hr_jobs for delete to authenticated
  using ((select public.hr_can(owner_id, 'hr_jobs')) and public.hr_loc_ok(owner_id, store_location, true));

-- ── Applicants ────────────────────────────────────────────────────────────────
drop policy if exists "HR applicants: team"   on public.hr_applicants;
drop policy if exists "HR applicants: read"   on public.hr_applicants;
drop policy if exists "HR applicants: add"    on public.hr_applicants;
drop policy if exists "HR applicants: edit"   on public.hr_applicants;
drop policy if exists "HR applicants: delete" on public.hr_applicants;
create policy "HR applicants: read" on public.hr_applicants for select to authenticated
  using (public.hr_job_ok(job_id, 'hr', false));
create policy "HR applicants: add" on public.hr_applicants for insert to authenticated
  with check (public.hr_job_ok(job_id, 'hr_applicants', true));
create policy "HR applicants: edit" on public.hr_applicants for update to authenticated
  using (public.hr_job_ok(job_id, 'hr_applicants', true))
  with check (public.hr_job_ok(job_id, 'hr_applicants', true));
create policy "HR applicants: delete" on public.hr_applicants for delete to authenticated
  using (public.hr_job_ok(job_id, 'hr_applicants', true));

-- ── Notes & activity ──────────────────────────────────────────────────────────
drop policy if exists "HR notes: team read" on public.hr_applicant_notes;
drop policy if exists "HR notes: team add" on public.hr_applicant_notes;
drop policy if exists "HR notes: author delete" on public.hr_applicant_notes;
create policy "HR notes: team read" on public.hr_applicant_notes for select to authenticated
  using (public.hr_job_ok((select a.job_id from public.hr_applicants a where a.id = applicant_id), 'hr', false));
create policy "HR notes: team add" on public.hr_applicant_notes for insert to authenticated
  with check (public.hr_job_ok((select a.job_id from public.hr_applicants a where a.id = applicant_id), 'hr_applicants', true) and author_id = (select auth.uid()));
create policy "HR notes: author delete" on public.hr_applicant_notes for delete to authenticated
  using (author_id = (select auth.uid()) and public.hr_job_ok((select a.job_id from public.hr_applicants a where a.id = applicant_id), 'hr_applicants', true));

-- ── Resumes (private bucket; folder = the job's public token) ────────────────
drop policy if exists "HR resumes: team upload" on storage.objects;
drop policy if exists "HR resumes: team read" on storage.objects;
drop policy if exists "HR resumes: team delete" on storage.objects;
create policy "HR resumes: team upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-resumes' and public.hr_job_ok(public.hr_token_job((storage.foldername(name))[1]), 'hr_applicants', true));
create policy "HR resumes: team read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-resumes' and public.hr_job_ok(public.hr_token_job((storage.foldername(name))[1]), 'hr', false));
create policy "HR resumes: team delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-resumes' and public.hr_job_ok(public.hr_token_job((storage.foldername(name))[1]), 'hr_applicants', true));