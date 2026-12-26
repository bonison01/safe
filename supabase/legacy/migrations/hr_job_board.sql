-- 📁 invoicenov2/supabase/hr_job_board.sql
-- HR module, part 4: the public job board (/jobs) and each company's careers page (/careers/<company>).
-- Run AFTER hr_jobs.sql, hr_applicants.sql and hr_form_builder.sql. Safe to run more than once.
--
--   • A job appears publicly only when the company switches on "Show on the public job board"
--     (hr_jobs.list_publicly) AND the job is taking applications (open, accepting, before the last date).
--   • Visitors (no login) get only public details through the functions below — never the table itself.

alter table public.hr_jobs add column if not exists list_publicly boolean not null default false;
create index if not exists idx_hr_jobs_board on public.hr_jobs (created_at desc) where list_publicly and status = 'open';

-- One job as the board shows it
create or replace function public.hr_board_card(j public.hr_jobs, b public.business_settings)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', j.id, 'token', j.public_token, 'title', j.title, 'department', j.department,
    'employment_type', j.employment_type, 'work_mode', j.work_mode, 'location', j.location, 'openings', j.openings,
    'salary_min', case when j.show_salary then j.salary_min end, 'salary_max', case when j.show_salary then j.salary_max end,
    'salary_period', j.salary_period, 'show_salary', j.show_salary,
    'experience', j.experience, 'qualification', j.qualification, 'skills', j.skills,
    'summary', left(regexp_replace(coalesce(j.description, ''), '\s+', ' ', 'g'), 220),
    'last_date', j.last_date, 'posted_at', j.created_at, 'accent', j.accent,
    'company', jsonb_build_object('id', j.owner_id, 'name', coalesce(nullif(b.business_name, ''), 'Company'),
                                  'logo', b.logo_url, 'address', b.business_address)
  );
$$;

-- Search the board. Returns {"total": n, "jobs": [...]}
create or replace function public.hr_job_board(
  p_q text default null, p_location text default null, p_type text default null, p_mode text default null,
  p_company uuid default null, p_limit int default 30, p_offset int default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  with hits as (
    select j, b
    from public.hr_jobs j
    left join public.business_settings b on b.user_id = j.owner_id
    where j.list_publicly and public.hr_job_accepting(j)
      and (p_company is null or j.owner_id = p_company)
      and (nullif(btrim(p_type), '') is null or j.employment_type = p_type)
      and (nullif(btrim(p_mode), '') is null or j.work_mode = p_mode)
      and (nullif(btrim(p_location), '') is null or position(lower(btrim(p_location)) in lower(coalesce(j.location, ''))) > 0)
      and (nullif(btrim(p_q), '') is null or position(lower(btrim(p_q)) in lower(
            concat_ws(' ', j.title, j.department, j.skills, j.description, j.qualification, b.business_name))) > 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from hits),
    'jobs', coalesce((select jsonb_agg(public.hr_board_card(h.j, h.b) order by (h.j).created_at desc)
                      from (select * from hits order by (j).created_at desc
                            limit least(greatest(coalesce(p_limit, 30), 1), 60) offset greatest(coalesce(p_offset, 0), 0)) h), '[]'::jsonb)
  );
$$;

-- For the board's filters: companies hiring, places, job types
create or replace function public.hr_job_board_meta()
returns jsonb language sql stable security definer set search_path = public as $$
  with live as (
    select j.owner_id, j.location, j.employment_type, j.work_mode
    from public.hr_jobs j where j.list_publicly and public.hr_job_accepting(j)
  )
  select jsonb_build_object(
    'total', (select count(*) from live),
    'companies', coalesce((select jsonb_agg(c order by (c ->> 'jobs')::int desc, c ->> 'name') from (
        select jsonb_build_object('id', l.owner_id, 'name', coalesce(nullif(b.business_name, ''), 'Company'), 'logo', b.logo_url,
                                  'address', b.business_address, 'jobs', count(*)) c
        from live l left join public.business_settings b on b.user_id = l.owner_id
        group by l.owner_id, b.business_name, b.logo_url, b.business_address) x), '[]'::jsonb),
    'locations', coalesce((select jsonb_agg(x order by x.n desc) from (
        select initcap(btrim(location)) as name, count(*) as n from live where nullif(btrim(location), '') is not null
        group by initcap(btrim(location)) order by count(*) desc limit 12) x), '[]'::jsonb),
    'types', coalesce((select jsonb_agg(distinct employment_type) from live where employment_type is not null), '[]'::jsonb)
  );
$$;

-- A company's careers page: its details + its public jobs
create or replace function public.hr_company_careers(p_owner uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'company', jsonb_build_object('id', b.user_id, 'name', coalesce(nullif(b.business_name, ''), 'Company'), 'logo', b.logo_url,
                                  'address', b.business_address, 'phone', b.business_phone, 'email', b.business_email),
    'jobs', coalesce((select jsonb_agg(public.hr_board_card(j, b) order by j.created_at desc)
                      from public.hr_jobs j where j.owner_id = p_owner and j.list_publicly and public.hr_job_accepting(j)), '[]'::jsonb)
  )
  from public.business_settings b
  where b.user_id = p_owner;
$$;

-- The application page also says which company it is, so it can link to "more jobs at …"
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
    'resume_required', public.hr_field_mode(j, 'resume') = 'required',
    'form_fields', (select jsonb_object_agg(k, public.hr_field_mode(j, k)) from unnest(array[
        'phone','location','current_title','current_company','experience_years','notice_period','current_salary','expected_salary',
        'linkedin','portfolio','cover_note','resume']) k),
    'form_questions', j.form_questions,
    'accepting', public.hr_job_accepting(j),
    'listed', j.list_publicly,
    'posted_at', j.created_at,
    'company', jsonb_build_object('id', case when j.list_publicly then j.owner_id end,
                                  'name', b.business_name, 'address', b.business_address, 'phone', b.business_phone,
                                  'email', b.business_email, 'logo', b.logo_url)
  )
  from public.hr_jobs j
  left join public.business_settings b on b.user_id = j.owner_id
  where j.public_token = p_token and j.status <> 'draft';
$$;

revoke all on function public.hr_job_board(text, text, text, text, uuid, int, int) from public;
revoke all on function public.hr_job_board_meta() from public;
revoke all on function public.hr_company_careers(uuid) from public;
revoke all on function public.hr_public_job(uuid) from public;
grant execute on function public.hr_job_board(text, text, text, text, uuid, int, int) to anon, authenticated;
grant execute on function public.hr_job_board_meta() to anon, authenticated;
grant execute on function public.hr_company_careers(uuid) to anon, authenticated;
grant execute on function public.hr_public_job(uuid) to anon, authenticated;