-- 📁 invoicenov2/supabase/hr_job_contact_related.sql
-- The shared job link (/apply/:token) now shows:
--   • contact details — the job's contact person / phone / email, or the company's when the job has none
--   • related jobs — other jobs from the same company, then similar jobs elsewhere (same town, department or title words)
-- Only jobs that are switched on for the public job board AND taking applications are ever shown,
-- so private jobs never leak. Run AFTER hr_job_board.sql (and security_hardening.sql). Safe to run more than once.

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
    -- Who to contact about this job: the job's own contact, otherwise the company's
    'contact', jsonb_build_object(
        'name',  nullif(btrim(j.contact_name), ''),
        'phone', coalesce(nullif(btrim(j.contact_phone), ''), nullif(btrim(b.business_phone), '')),
        'email', coalesce(nullif(btrim(j.contact_email), ''), nullif(btrim(b.business_email), ''))),
    -- The careers-page id is shared only when the company has jobs on the public job board
    'company', jsonb_build_object(
        'id', case when exists (select 1 from public.hr_jobs x where x.owner_id = j.owner_id and x.list_publicly and public.hr_job_accepting(x))
                   then j.owner_id end,
        'name', b.business_name, 'address', b.business_address, 'phone', b.business_phone,
        'email', b.business_email, 'logo', b.logo_url)
  )
  from public.hr_jobs j
  left join public.business_settings b on b.user_id = j.owner_id
  where j.public_token = p_token and j.status <> 'draft';
$$;

-- Related jobs for a shared job link
create or replace function public.hr_related_jobs(p_token uuid, p_limit int default 6)
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (
    select j.* from public.hr_jobs j where j.public_token = p_token and j.status <> 'draft'
  ),
  live as (   -- every job anyone may see: on the public board and taking applications, except this one
    select j, b
    from public.hr_jobs j
    left join public.business_settings b on b.user_id = j.owner_id
    where j.list_publicly and public.hr_job_accepting(j) and j.public_token <> p_token
  ),
  words as (  -- meaningful words of this job's title ("sales", "executive"…)
    select distinct w from me, regexp_split_to_table(lower(coalesce(me.title, '')), '[^a-z0-9]+') w where length(w) >= 4
  ),
  scored as (
    select l.j, l.b,
           (l.j).owner_id = me.owner_id as same_company,
             (case when nullif(btrim(me.location), '') is not null
                    and position(lower(split_part(btrim(me.location), ',', 1)) in lower(coalesce((l.j).location, ''))) > 0 then 3 else 0 end)
           + (case when nullif(btrim(me.department), '') is not null and lower((l.j).department) = lower(me.department) then 2 else 0 end)
           + (select count(*)::int * 2 from words where position(words.w in lower(coalesce((l.j).title, ''))) > 0)
           + (case when (l.j).employment_type = me.employment_type then 1 else 0 end) as score
    from live l, me
  ),
  lim as (select least(greatest(coalesce(p_limit, 6), 1), 12) as n)
  select jsonb_build_object(
    'company_total', (select count(*) from scored where same_company),
    'company_jobs', coalesce((select jsonb_agg(public.hr_board_card(s.j, s.b) order by (s.j).created_at desc)
                              from (select * from scored where same_company order by (j).created_at desc limit (select n from lim)) s), '[]'::jsonb),
    'similar_total', (select count(*) from scored where not same_company and score >= 2),
    'similar', coalesce((select jsonb_agg(public.hr_board_card(s.j, s.b) order by s.score desc, (s.j).created_at desc)
                         from (select * from scored where not same_company and score >= 2
                               order by score desc, (j).created_at desc limit (select n from lim)) s), '[]'::jsonb),
    'board_total', (select count(*) from live)
  )
  from me;
$$;

revoke all on function public.hr_public_job(uuid) from public;
revoke all on function public.hr_related_jobs(uuid, int) from public;
grant execute on function public.hr_public_job(uuid) to anon, authenticated;
grant execute on function public.hr_related_jobs(uuid, int) to anon, authenticated;