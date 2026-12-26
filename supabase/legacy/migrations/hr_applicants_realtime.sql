-- 📁 invoicenov2/supabase/hr_application_tracking.sql
-- HR module: applicants can track their application and withdraw it themselves (no login).
-- Also fixes "60 yrs" experience on applications. Run AFTER hr_form_builder.sql. Safe to run more than once.
--
--   hr_applicants.track_token   secret link for the applicant: /application/<track_token>
--   hr_applicants.withdrawn_at  when they withdrew
--   hr_applicants.withdraw_reason  why (optional, written by them)
--
--   hr_submit_application(token, p)        → now returns {"ok":true,"track":"<track_token>"}
--   hr_track_application(track_token)      → what the applicant may see (never notes, ratings, salary, other applicants)
--   hr_withdraw_application(track_token, reason)  → status becomes "withdrawn", the team sees it in Activity
--   hr_find_applications(email, phone)     → lost the link? email AND phone must both match
--
-- THE 60 YEARS BUG: the old submit function saved least(experience, 60). In PostgreSQL least() skips empty
-- values, so least(NULL, 60) = 60 — everyone who left Experience empty (or the job didn't ask) got 60 years.

-- ── Columns ──────────────────────────────────────────────────────────────────
alter table public.hr_applicants add column if not exists track_token uuid not null default gen_random_uuid();
alter table public.hr_applicants add column if not exists withdrawn_at timestamptz;
alter table public.hr_applicants add column if not exists withdraw_reason text;
create unique index if not exists uq_hr_applicants_track_token on public.hr_applicants (track_token);
do $$ begin
  alter table public.hr_applicants add constraint hr_applicants_withdraw_reason_len check (withdraw_reason is null or length(withdraw_reason) <= 500);
exception when duplicate_object then null; end $$;

-- ── Clean up the wrong "60 years" on applications that came in through the form ──
-- (A real applicant with 60 years' experience is very unlikely; if you have one, set it again by hand.)
update public.hr_applicants set experience_years = null where source = 'form' and experience_years = 60;

-- ── Submit (same as hr_form_builder.sql, with the experience fix and the tracking link returned) ──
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
  v_track uuid;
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
      if f = 'experience_years' and v::numeric > 60 then raise exception 'Experience looks too high — please enter it in years (for example 2 or 1.5).'; end if;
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
    raise exception 'You have already applied for this job with this email. Use “Track your application” to see where it is.';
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
    (vals ->> 'experience_years')::numeric,                       -- empty stays empty (was least(…, 60) → 60)
    (vals ->> 'current_salary')::numeric, (vals ->> 'expected_salary')::numeric,
    left(vals ->> 'notice_period', 60), left(vals ->> 'linkedin', 300), left(vals ->> 'portfolio', 300), left(vals ->> 'cover_note', 4000),
    v_path, case when v_path is not null then left(nullif(p ->> 'resume_name', ''), 200) end,
    case when v_path is not null and (p ->> 'resume_size') ~ '^\d+$' then (p ->> 'resume_size')::int end,
    answers, 'form', null
  )
  returning track_token into v_track;
  return jsonb_build_object('ok', true, 'track', v_track);
end $$;

-- ── What the applicant sees ──────────────────────────────────────────────────
-- Stages are shown in plain words. "On hold" is shown as "Under review" (it isn't a decision).
create or replace function public.hr_track_application(p_track uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'first_name', split_part(a.full_name, ' ', 1),
    'email', a.email,
    'applied_at', a.created_at,
    'updated_at', a.updated_at,
    'status', a.status,
    'stage', case a.status
               when 'new' then 'received' when 'screening' then 'review' when 'on_hold' then 'review'
               when 'shortlisted' then 'shortlisted' when 'interview' then 'interview' when 'offered' then 'offer'
               when 'hired' then 'hired' when 'rejected' then 'not_selected' when 'withdrawn' then 'withdrawn' end,
    'interview_at', case when a.status = 'interview' then a.interview_at end,
    'withdrawn_at', a.withdrawn_at,
    'can_withdraw', a.status not in ('hired', 'rejected', 'withdrawn'),
    'resume_name', a.resume_name,
    'job', jsonb_build_object('title', j.title, 'location', j.location, 'employment_type', j.employment_type,
                              'ref_no', j.ref_no, 'apply_token', case when j.status <> 'draft' then j.public_token end,
                              'accent', j.accent),
    'company', jsonb_build_object('name', b.business_name, 'logo', b.logo_url, 'phone', b.business_phone, 'email', b.business_email)
  )
  from public.hr_applicants a
  join public.hr_jobs j on j.id = a.job_id
  left join public.business_settings b on b.user_id = a.owner_id
  where a.track_token = p_track;
$$;

-- ── Withdraw ─────────────────────────────────────────────────────────────────
create or replace function public.hr_withdraw_application(p_track uuid, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  a public.hr_applicants;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 500), '');
begin
  select * into a from public.hr_applicants where track_token = p_track for update;
  if not found then raise exception 'We couldn''t find this application. The link may be wrong.'; end if;
  if a.status = 'withdrawn' then return jsonb_build_object('ok', true, 'already', true); end if;
  if a.status = 'hired' then raise exception 'You have already been hired for this job — please contact the company directly.'; end if;
  if a.status = 'rejected' then raise exception 'This application is already closed.'; end if;

  update public.hr_applicants
     set status = 'withdrawn', withdrawn_at = now(), withdraw_reason = v_reason, follow_up_date = null, priority = false
   where id = a.id;
  -- The status change itself is logged by hr_applicants_log(); add who did it and why
  insert into public.hr_applicant_notes (applicant_id, owner_id, author_id, kind, body)
  values (a.id, a.owner_id, null, 'status',
          'The applicant withdrew their application themselves' || coalesce('. Reason: ' || v_reason, '.'));
  return jsonb_build_object('ok', true);
end $$;

-- ── Lost the link? Find applications by email AND phone ────────────────────────
-- Both must match (phone compared on its last 10 digits). Only returns what's needed to open the tracking page.
create or replace function public.hr_find_applications(p_email text, p_phone text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'track', a.track_token, 'applied_at', a.created_at, 'job_title', j.title, 'company', b.business_name,
           'stage', case a.status when 'new' then 'received' when 'screening' then 'review' when 'on_hold' then 'review'
                     when 'shortlisted' then 'shortlisted' when 'interview' then 'interview' when 'offered' then 'offer'
                     when 'hired' then 'hired' when 'rejected' then 'not_selected' when 'withdrawn' then 'withdrawn' end
         ) order by a.created_at desc), '[]'::jsonb)
  from public.hr_applicants a
  join public.hr_jobs j on j.id = a.job_id
  left join public.business_settings b on b.user_id = a.owner_id
  where a.email = nullif(lower(btrim(p_email)), '')
    and length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g')) >= 7
    and right(regexp_replace(coalesce(a.phone, ''), '\D', '', 'g'), 10) = right(regexp_replace(p_phone, '\D', '', 'g'), 10)
    and a.created_at > now() - interval '18 months';
$$;

revoke all on function public.hr_submit_application(uuid, jsonb) from public;
revoke all on function public.hr_track_application(uuid) from public;
revoke all on function public.hr_withdraw_application(uuid, text) from public;
revoke all on function public.hr_find_applications(text, text) from public;
grant execute on function public.hr_submit_application(uuid, jsonb) to anon, authenticated;
grant execute on function public.hr_track_application(uuid) to anon, authenticated;
grant execute on function public.hr_withdraw_application(uuid, text) to anon, authenticated;
grant execute on function public.hr_find_applications(text, text) to anon, authenticated;