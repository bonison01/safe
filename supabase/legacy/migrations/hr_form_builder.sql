-- 📁 invoicenov2/supabase/hr_form_builder.sql
-- HR module, part 3: choose what each job's application form asks for.
-- Run AFTER hr_jobs.sql and hr_applicants.sql. Safe to run more than once.
--
--   hr_jobs.form_fields    {"phone":"required","location":"off","resume":"optional",…}  — off / optional / required
--                          (full name and email are always asked and always required)
--   hr_jobs.form_questions [{"id":"q1","label":"Do you have a two-wheeler?","type":"yes_no","required":true,"options":[]}, …]
--                          types: text, paragraph, number, yes_no, choice
--   hr_applicants.answers  [{"id":"q1","q":"Do you have a two-wheeler?","type":"yes_no","a":"Yes"}, …]  (question text kept,
--                          so answers still read right if the question is edited later)

alter table public.hr_jobs add column if not exists form_fields jsonb not null default '{}'::jsonb;
alter table public.hr_jobs add column if not exists form_questions jsonb not null default '[]'::jsonb;
alter table public.hr_applicants add column if not exists answers jsonb not null default '[]'::jsonb;

do $$ begin
  alter table public.hr_jobs add constraint hr_jobs_form_questions_array check (jsonb_typeof(form_questions) = 'array' and jsonb_array_length(form_questions) <= 20);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.hr_jobs add constraint hr_jobs_form_fields_object check (jsonb_typeof(form_fields) = 'object');
exception when duplicate_object then null; end $$;

-- What a field is set to for a job (defaults match the app)
create or replace function public.hr_field_mode(j public.hr_jobs, k text)
returns text language sql stable as $$
  select coalesce(
    nullif(j.form_fields ->> k, ''),
    case k
      when 'phone'  then 'required'
      when 'resume' then case when j.resume_required then 'required' else 'optional' end
      else 'optional'
    end);
$$;

-- Public job details now include the form setup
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
    'company', jsonb_build_object('name', b.business_name, 'address', b.business_address, 'phone', b.business_phone,
                                  'email', b.business_email, 'logo', b.logo_url)
  )
  from public.hr_jobs j
  left join public.business_settings b on b.user_id = j.owner_id
  where j.public_token = p_token and j.status <> 'draft';
$$;

-- Submit: only keeps the fields the job asks for, checks required ones and custom questions
create or replace function public.hr_submit_application(p_token uuid, p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  j public.hr_jobs;
  v_email text := nullif(lower(btrim(p ->> 'email')), '');
  v_name  text := nullif(btrim(p ->> 'full_name'), '');
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'phone', ''), '[^0-9+]', '', 'g'), '');
  v_path  text := nullif(p ->> 'resume_path', '');
  f       text;
  v       text;
  vals    jsonb := '{}'::jsonb;
  labels  jsonb := '{"phone":"Phone","location":"Where you live","current_title":"Current job title","current_company":"Current company",
                    "experience_years":"Experience","notice_period":"Notice period","current_salary":"Current salary","expected_salary":"Expected salary",
                    "linkedin":"LinkedIn","portfolio":"Portfolio / website","cover_note":"Cover note"}';
  q       jsonb;
  a       text;
  answers jsonb := '[]'::jsonb;
begin
  if coalesce(p ->> 'website', '') <> '' then return jsonb_build_object('ok', true); end if;   -- spam trap

  select * into j from public.hr_jobs where public_token = p_token;
  if not found or j.status = 'draft' then raise exception 'This application link is not valid.'; end if;
  if not public.hr_job_accepting(j) then raise exception 'Sorry — this job is no longer accepting applications.'; end if;

  if v_name is null then raise exception 'Please enter your full name.'; end if;
  if v_email is null or v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Please enter a valid email address.'; end if;

  -- Standard fields: off → not kept; required → must be there
  foreach f in array array['phone','location','current_title','current_company','experience_years','notice_period','current_salary',
                           'expected_salary','linkedin','portfolio','cover_note'] loop
    v := nullif(btrim(coalesce(p ->> f, '')), '');
    if f = 'phone' then v := v_phone; end if;
    if public.hr_field_mode(j, f) = 'off' then v := null;
    elsif public.hr_field_mode(j, f) = 'required' and v is null then raise exception 'Please fill in: %', labels ->> f;
    end if;
    if v is not null then
      if f = 'phone' and length(regexp_replace(v, '\D', '', 'g')) < 7 then raise exception 'Please enter a valid phone number.'; end if;
      if f in ('experience_years', 'current_salary', 'expected_salary') and v !~ '^\d+(\.\d+)?$' then
        raise exception 'Please enter a number for: %', labels ->> f;
      end if;
      vals := vals || jsonb_build_object(f, v);
    end if;
  end loop;

  -- Resume
  if public.hr_field_mode(j, 'resume') = 'off' then v_path := null;
  elsif public.hr_field_mode(j, 'resume') = 'required' and v_path is null then raise exception 'Please attach your resume.';
  end if;
  if v_path is not null then
    if split_part(v_path, '/', 1) <> p_token::text
       or not exists (select 1 from storage.objects o where o.bucket_id = 'hr-resumes' and o.name = v_path) then
      raise exception 'The resume upload didn''t finish — please attach it again.';
    end if;
  end if;

  -- Custom questions
  for q in select * from jsonb_array_elements(coalesce(j.form_questions, '[]'::jsonb)) loop
    a := nullif(btrim(coalesce(p -> 'answers' ->> (q ->> 'id'), '')), '');
    if a is null then
      if coalesce((q ->> 'required')::boolean, false) then raise exception 'Please answer: %', q ->> 'label'; end if;
      continue;
    end if;
    if q ->> 'type' = 'number' and a !~ '^-?\d+(\.\d+)?$' then raise exception 'Please enter a number for: %', q ->> 'label'; end if;
    if q ->> 'type' = 'yes_no' and a not in ('Yes', 'No') then raise exception 'Please answer Yes or No: %', q ->> 'label'; end if;
    if q ->> 'type' = 'choice' and not (coalesce(q -> 'options', '[]'::jsonb) ? a) then raise exception 'Please pick one of the options for: %', q ->> 'label'; end if;
    answers := answers || jsonb_build_array(jsonb_build_object('id', q ->> 'id', 'q', q ->> 'label', 'type', q ->> 'type',
      'a', left(a, case when q ->> 'type' = 'paragraph' then 2000 else 500 end)));
  end loop;

  if exists (select 1 from public.hr_applicants x where x.job_id = j.id and x.email = v_email) then
    raise exception 'You have already applied for this job with this email.';
  end if;
  if (select count(*) from public.hr_applicants x where x.job_id = j.id and x.created_at > now() - interval '10 minutes') >= 60 then
    raise exception 'Too many applications right now — please try again in a few minutes.';
  end if;

  insert into public.hr_applicants (
    job_id, owner_id, full_name, email, phone, location, current_title, current_company,
    experience_years, current_salary, expected_salary, notice_period, linkedin, portfolio, cover_note,
    resume_path, resume_name, resume_size, answers, source, created_by
  ) values (
    j.id, j.owner_id, left(v_name, 120), left(v_email, 160), left(vals ->> 'phone', 30),
    left(vals ->> 'location', 120), left(vals ->> 'current_title', 120), left(vals ->> 'current_company', 120),
    least((vals ->> 'experience_years')::numeric, 60), (vals ->> 'current_salary')::numeric, (vals ->> 'expected_salary')::numeric,
    left(vals ->> 'notice_period', 60), left(vals ->> 'linkedin', 300), left(vals ->> 'portfolio', 300), left(vals ->> 'cover_note', 4000),
    v_path, case when v_path is not null then left(nullif(p ->> 'resume_name', ''), 200) end,
    case when v_path is not null and (p ->> 'resume_size') ~ '^\d+$' then (p ->> 'resume_size')::int end,
    answers, 'form', null
  );
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.hr_public_job(uuid) from public;
revoke all on function public.hr_submit_application(uuid, jsonb) from public;
grant execute on function public.hr_public_job(uuid) to anon, authenticated;
grant execute on function public.hr_submit_application(uuid, jsonb) to anon, authenticated;

-- Applicants: the resume rule follows the form setting ("off" means applicants can't upload one)
create or replace function public.hr_token_accepting(p_token text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.hr_jobs j where j.public_token::text = p_token and public.hr_job_accepting(j)
                 and public.hr_field_mode(j, 'resume') <> 'off');
$$;