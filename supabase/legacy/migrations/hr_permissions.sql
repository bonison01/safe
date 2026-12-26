-- 📁 invoicenov2/supabase/hr_permissions.sql
-- HR permissions, split in three (run AFTER hr_jobs.sql, hr_applicants.sql, hr_form_builder.sql, hr_job_board.sql):
--   hr             → see job openings, posters, applicants and resumes (view only)
--   hr_jobs        → create / edit / close / delete jobs, form setup, form on/off, public job board, poster design
--   hr_applicants  → change stage, priority, rating, follow-ups, interviews, notes; add / delete applicants
-- Owner, Admin and Manager get all three. A Custom role needs "hr" for the other two to count
-- (same as Inventory → Edit inventory). Safe to run more than once.

-- Can the signed-in person do this HR thing in this company?
create or replace function public.hr_can(p_owner uuid, p_perm text)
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
            or (
              r.role = 'custom'
              and coalesce(r.custom_permissions ->> 'hr', 'false') = 'true'
              and (p_perm = 'hr' or coalesce(r.custom_permissions ->> p_perm, 'false') = 'true')
            )
          )
      );
$$;
revoke all on function public.hr_can(uuid, text) from public, anon;
grant execute on function public.hr_can(uuid, text) to authenticated;

-- Seeing HR (kept for the read policies and anything else that already uses it)
create or replace function public.can_use_hr(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.hr_can(p_owner, 'hr');
$$;
revoke all on function public.can_use_hr(uuid) from public, anon;
grant execute on function public.can_use_hr(uuid) to authenticated;

-- People who already had "HR & hiring" keep everything they could do before
update public.user_roles
set custom_permissions = coalesce(custom_permissions, '{}'::jsonb) || '{"hr_jobs": true, "hr_applicants": true}'::jsonb
where role = 'custom'
  and coalesce(custom_permissions ->> 'hr', 'false') = 'true'
  and not (coalesce(custom_permissions, '{}'::jsonb) ? 'hr_jobs')
  and not (coalesce(custom_permissions, '{}'::jsonb) ? 'hr_applicants');

-- ── Jobs ──────────────────────────────────────────────────────────────────────
drop policy if exists "HR jobs: read"   on public.hr_jobs;
drop policy if exists "HR jobs: add"    on public.hr_jobs;
drop policy if exists "HR jobs: edit"   on public.hr_jobs;
drop policy if exists "HR jobs: delete" on public.hr_jobs;
create policy "HR jobs: read"   on public.hr_jobs for select to authenticated using ((select public.hr_can(owner_id, 'hr')));
create policy "HR jobs: add"    on public.hr_jobs for insert to authenticated with check ((select public.hr_can(owner_id, 'hr_jobs')) and created_by = (select auth.uid()));
create policy "HR jobs: edit"   on public.hr_jobs for update to authenticated using ((select public.hr_can(owner_id, 'hr_jobs'))) with check ((select public.hr_can(owner_id, 'hr_jobs')));
create policy "HR jobs: delete" on public.hr_jobs for delete to authenticated using ((select public.hr_can(owner_id, 'hr_jobs')));

-- ── Applicants ────────────────────────────────────────────────────────────────
-- (People applying through the public form go through hr_submit_application, which isn't affected.)
drop policy if exists "HR applicants: team"   on public.hr_applicants;
drop policy if exists "HR applicants: read"   on public.hr_applicants;
drop policy if exists "HR applicants: add"    on public.hr_applicants;
drop policy if exists "HR applicants: edit"   on public.hr_applicants;
drop policy if exists "HR applicants: delete" on public.hr_applicants;
create policy "HR applicants: read" on public.hr_applicants for select to authenticated
  using ((select public.hr_can(owner_id, 'hr')));
create policy "HR applicants: add" on public.hr_applicants for insert to authenticated
  with check (public.hr_can((select j.owner_id from public.hr_jobs j where j.id = job_id), 'hr_applicants'));
create policy "HR applicants: edit" on public.hr_applicants for update to authenticated
  using ((select public.hr_can(owner_id, 'hr_applicants')))
  with check (public.hr_can((select j.owner_id from public.hr_jobs j where j.id = job_id), 'hr_applicants'));
create policy "HR applicants: delete" on public.hr_applicants for delete to authenticated
  using ((select public.hr_can(owner_id, 'hr_applicants')));

-- ── Notes & activity ──────────────────────────────────────────────────────────
drop policy if exists "HR notes: team read" on public.hr_applicant_notes;
drop policy if exists "HR notes: team add" on public.hr_applicant_notes;
drop policy if exists "HR notes: author delete" on public.hr_applicant_notes;
create policy "HR notes: team read" on public.hr_applicant_notes for select to authenticated
  using ((select public.hr_can(owner_id, 'hr')));
create policy "HR notes: team add" on public.hr_applicant_notes for insert to authenticated
  with check (public.hr_can((select a.owner_id from public.hr_applicants a where a.id = applicant_id), 'hr_applicants') and author_id = (select auth.uid()));
create policy "HR notes: author delete" on public.hr_applicant_notes for delete to authenticated
  using (author_id = (select auth.uid()) and (select public.hr_can(owner_id, 'hr_applicants')));

-- ── Resumes (private bucket) ──────────────────────────────────────────────────
drop policy if exists "HR resumes: team upload" on storage.objects;
drop policy if exists "HR resumes: team read" on storage.objects;
drop policy if exists "HR resumes: team delete" on storage.objects;
create policy "HR resumes: team upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'hr-resumes' and public.hr_can(public.hr_token_owner((storage.foldername(name))[1]), 'hr_applicants'));
create policy "HR resumes: team read" on storage.objects for select to authenticated
  using (bucket_id = 'hr-resumes' and public.hr_can(public.hr_token_owner((storage.foldername(name))[1]), 'hr'));
create policy "HR resumes: team delete" on storage.objects for delete to authenticated
  using (bucket_id = 'hr-resumes' and public.hr_can(public.hr_token_owner((storage.foldername(name))[1]), 'hr_applicants'));