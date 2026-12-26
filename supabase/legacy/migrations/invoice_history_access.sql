-- 📁 invoicenov2/supabase/invoice_history_access.sql
-- How far back team members can see saved invoices.
--   Owner & admins ........ always everything
--   Managers & custom ..... user_roles.history_access (empty = last 3 months)
--     {"mode":"all"}
--     {"mode":"months","months":3}
--     {"mode":"range","from":"2026-01-01","to":"2026-03-31"}   (either end may be left out)
-- Enforced by the database, so it applies to the web app, the mobile app and any API call.
-- Safe to run more than once.

alter table public.user_roles add column if not exists history_access jsonb;

-- Reads a YYYY-MM-DD date from text without ever failing (bad values → null).
-- Plain SQL (no exception block) so it stays fast on large tables.
create or replace function public.history_safe_date(t text)
returns date language sql immutable as $$
  select case
    when t is null or t !~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])' then null
    else case
      when substr(t, 9, 2)::int <= extract(day from (make_date(substr(t, 1, 4)::int, substr(t, 6, 2)::int, 1) + interval '1 month - 1 day'))::int
        then substr(t, 1, 10)::date
    end
  end
$$;

-- Earliest and latest invoice date the signed-in person may see in a company (null = no limit)
create or replace function public.invoice_history_window(p_owner uuid)
returns table (from_date date, to_date date)
language plpgsql stable security definer set search_path = public as $$
declare
  r record;
  m int;
begin
  if auth.uid() is null or auth.uid() = p_owner then
    return query select null::date, null::date; return;
  end if;

  select ur.role, ur.history_access into r
  from public.user_roles ur
  where ur.user_id = auth.uid() and ur.company_owner_id = p_owner
  limit 1;

  -- Not a member (other policies decide) or an admin: no date limit
  if not found or r.role = 'admin' then
    return query select null::date, null::date; return;
  end if;

  if r.history_access is null then
    return query select (current_date - interval '3 months')::date, null::date; return;
  end if;

  case coalesce(r.history_access->>'mode', 'months')
    when 'all' then
      return query select null::date, null::date;
    when 'range' then
      return query select public.history_safe_date(r.history_access->>'from'), public.history_safe_date(r.history_access->>'to');
    else
      m := greatest(1, least(120, coalesce(nullif(r.history_access->>'months', '')::int, 3)));
      return query select (current_date - make_interval(months => m))::date, null::date;
  end case;
end $$;

create or replace function public.can_see_invoice_date(p_owner uuid, p_date date)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (select (w.from_date is null or p_date >= w.from_date) and (w.to_date is null or p_date <= w.to_date)
     from public.invoice_history_window(p_owner) w),
    true)
$$;

grant execute on function public.invoice_history_window(uuid) to authenticated;
grant execute on function public.can_see_invoice_date(uuid, date) to authenticated;

-- Every company where the signed-in person has a date limit: {"<owner id>": {"from": "...", "to": "..."}}
create or replace function public.my_history_windows()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(ur.company_owner_id::text, jsonb_build_object('from', w.from_date, 'to', w.to_date)), '{}'::jsonb)
  from public.user_roles ur
  cross join lateral public.invoice_history_window(ur.company_owner_id) w
  where ur.user_id = auth.uid() and (w.from_date is not null or w.to_date is not null)
$$;

create or replace function public.history_date_ok(win jsonb, d date)
returns boolean language sql immutable as $$
  select win is null or (
    (win->>'from' is null or d >= (win->>'from')::date)
    and (win->>'to' is null or d <= (win->>'to')::date)
  )
$$;

grant execute on function public.my_history_windows() to authenticated;

-- A RESTRICTIVE policy is added on top of your existing ones: it can only hide rows, never reveal new ones.
-- "(select public.my_history_windows())" runs once per request, not once per invoice.
drop policy if exists "Team history window" on public.saved_invoices;
create policy "Team history window" on public.saved_invoices
  as restrictive for select to authenticated
  using (
    (select auth.uid()) = user_id
    or public.history_date_ok(
      (select public.my_history_windows()) -> (user_id::text),
      coalesce(public.history_safe_date(date::text), created_at::date)
    )
  );

-- Speeds up "this company's invoices, newest first" and date filters
create index if not exists saved_invoices_user_date_idx on public.saved_invoices (user_id, date);

notify pgrst, 'reload schema';