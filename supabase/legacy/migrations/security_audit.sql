-- 📁 invoicenov2/supabase/security_audit.sql
-- READ-ONLY security check. Changes nothing. Paste into Supabase → SQL editor → Run.
-- It returns one list of possible problems. Anything here that isn't meant to be public needs fixing.
--   risk "HIGH"   = anyone on the internet (no login) can read or change data
--   risk "MEDIUM" = any logged-in user of ANY company may reach it, or it's worth a look
--   risk "INFO"   = public on purpose? confirm it shows nothing private

with
-- 1. Tables with row-level security switched OFF (everything in them is open to the API)
no_rls as (
  select 'HIGH' risk, 'Table without row security' issue, c.relname::text thing,
         'Run: alter table public.' || quote_ident(c.relname) || ' enable row level security; then add rules' detail
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
),
-- 2. Rules that don't check who you are (no auth.uid()) — open to everyone they apply to
open_rules as (
  select case when ('anon' = any(p.roles) or 'public' = any(p.roles)) then 'HIGH' else 'MEDIUM' end risk,
         'Rule with no "who are you" check (' || p.cmd || ')' issue,
         p.tablename || ' → "' || p.policyname || '"' thing,
         'roles ' || array_to_string(p.roles, ',') || ' · using: ' || coalesce(left(p.qual, 120), '-') || ' · check: ' || coalesce(left(p.with_check, 120), '-') detail
  from pg_policies p
  where p.schemaname = 'public'
    and coalesce(p.qual, '') !~ 'uid\(\)' and coalesce(p.with_check, '') !~ 'uid\(\)'
    and coalesce(p.qual, '') !~ '(hr_can|hr_job_ok|hr_loc_ok|can_use_hr|docs_folder_ok)'
    and coalesce(p.with_check, '') !~ '(hr_can|hr_job_ok|hr_loc_ok|can_use_hr|docs_folder_ok)'
    and p.tablename not in ('signup_requests')  -- insert-only on purpose (security_hardening.sql)
),
-- 3. Views run as their owner and skip row security unless security_invoker is on
views as (
  select case when has_table_privilege('anon', c.oid, 'select') then 'INFO' else 'MEDIUM' end risk,
         'View that skips row security' issue, c.relname::text thing,
         case when has_table_privilege('anon', c.oid, 'select') then 'Visitors can read it — make sure it only has public columns'
              else 'Logged-in users of every company can read all rows unless the view filters itself. Consider: alter view public.' || quote_ident(c.relname) || ' set (security_invoker = on);' end detail
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm')
    and not coalesce((select bool_or(o = 'security_invoker=on' or o = 'security_invoker=true') from unnest(c.reloptions) o), false)
),
-- 4. Functions that run with full rights and that visitors can call
definer_fns as (
  select 'INFO' risk, 'Function visitors can call (runs with full rights)' issue,
         p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' thing,
         'Check it only returns / changes what a visitor should' detail
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')
    and p.prorettype <> 'trigger'::regtype   -- triggers can't be called through the API
    and p.proname not in ('hr_public_job', 'hr_submit_application', 'hr_job_board', 'hr_job_board_meta', 'hr_company_careers',
                          'hr_token_accepting', 'hr_resume_upload_ok', 'public_business_brand', 'employee_onboard_submit',
                          'onboard_photo_upload_ok', 'my_allowed_locations')
),
-- 5. Storage buckets that anyone can download from by link
buckets as (
  select case when b.id in ('hr-resumes') then 'HIGH' else 'INFO' end risk, 'Public storage bucket' issue, b.id::text thing,
         'Anyone with a file link can download. Size limit: ' || coalesce((b.file_size_limit / 1048576)::text || ' MB', 'none')
         || ' · types: ' || coalesce(array_to_string(b.allowed_mime_types, ','), 'any') detail
  from storage.buckets b where b.public
),
-- 6. Storage rules with no "who are you" check
storage_rules as (
  select case when ('anon' = any(p.roles) or 'public' = any(p.roles)) then 'HIGH' else 'MEDIUM' end risk,
         'Storage rule with no "who are you" check (' || p.cmd || ')' issue, '"' || p.policyname || '"' thing,
         'roles ' || array_to_string(p.roles, ',') || ' · ' || coalesce(left(p.qual, 100), left(p.with_check, 100), '-') detail
  from pg_policies p
  where p.schemaname = 'storage' and p.tablename = 'objects'
    and coalesce(p.qual, '') !~ 'uid\(\)' and coalesce(p.with_check, '') !~ 'uid\(\)'
    and coalesce(p.qual, '') || coalesce(p.with_check, '') !~ '(hr_|docs_folder_ok|onboard_photo_upload_ok)'
),
-- 7. Tables visitors (anon) still have rights on
anon_grants as (
  select 'MEDIUM' risk, 'Visitors have table rights' issue, t.table_name::text thing,
         string_agg(t.privilege_type, ', ') || ' — row security decides what they really get; remove if not needed' detail
  from information_schema.role_table_grants t
  where t.grantee = 'anon' and t.table_schema = 'public' and t.privilege_type in ('SELECT', 'INSERT', 'UPDATE', 'DELETE')
    and t.table_name not in ('signup_requests')
  group by t.table_name
)
select * from (
  select * from no_rls union all select * from open_rules union all select * from views
  union all select * from definer_fns union all select * from buckets union all select * from storage_rules union all select * from anon_grants
) all_findings
order by case risk when 'HIGH' then 1 when 'MEDIUM' then 2 else 3 end, issue, thing;