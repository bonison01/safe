-- 📁 invoicenov2/supabase/customer_history_access.sql
-- Applies each team member's "Invoice history" window to customers too.
-- A limited member (manager / custom) sees a customer only if the customer was
--   • added inside their window, or
--   • has an invoice dated inside their window.
-- Owner and admins still see every customer.
--
-- Run AFTER invoice_history_access.sql. Safe to run more than once.
-- Placeholder emails ("NA", "-", "none") never link a customer to invoices; the name is used instead.
-- How: your existing get_customers() is kept (renamed to get_customers_unfiltered, callable only by the
-- database itself), and a new get_customers() with the same name and parameter filters its result.
-- The web and mobile apps keep calling get_customers() — no app change needed.

do $$
begin
  if to_regprocedure('public.get_customers_unfiltered(uuid)') is null
     and to_regprocedure('public.get_customers(uuid)') is not null then
    alter function public.get_customers(uuid) rename to get_customers_unfiltered;
  end if;
end $$;

revoke execute on function public.get_customers_unfiltered(uuid) from public, anon, authenticated;

-- A real email address, or null for blanks and placeholders like "NA", "-", "none", "na@na.com"
create or replace function public.real_email(e text)
returns text language sql immutable as $$
  select case
    when lower(trim(coalesce(e, ''))) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]{2,}$' then null
    when split_part(lower(trim(e)), '@', 1) ~ '^(na|n/a|nil|none|no|null|test|abc|xyz|example|noemail|no-?mail)$' then null
    when split_part(split_part(lower(trim(e)), '@', 2), '.', 1) ~ '^(na|n/a|nil|none|no|null|test|abc|xyz|example|noemail|no-?mail)$' then null
    else lower(trim(e))
  end
$$;

create or replace function public.get_customers(owner_uuid uuid)
returns setof public.customers
language sql stable security definer set search_path = public
set jit = off  -- compiling this query took longer than running it
as $$
  with w as materialized (
    select from_date, to_date, (from_date is null and to_date is null) as open
    from public.invoice_history_window(owner_uuid)
  ),
  allowed as materialized (
    -- your original access check (owner / team member with Customers permission)
    select u.id from public.get_customers_unfiltered(owner_uuid) u
  ),
  -- who bought inside the window (only worked out when there is a window)
  buyers as materialized (
    select distinct public.real_email(i.customer_email) as em, lower(trim(i.customer_name)) as nm
    from public.saved_invoices i, w
    where not w.open
      and i.user_id = owner_uuid
      and (w.from_date is null or coalesce(public.history_safe_date(i.date::text), i.created_at::date) >= w.from_date)
      and (w.to_date is null or coalesce(public.history_safe_date(i.date::text), i.created_at::date) <= w.to_date)
  ),
  matched as materialized (
    select c.id from public.customers c join buyers b on b.nm = lower(trim(c.name)) where c.user_id = owner_uuid
    union
    select c.id from public.customers c join buyers b on b.em = public.real_email(c.email)
    where c.user_id = owner_uuid and b.em is not null
  )
  select c.*
  from public.customers c
  join allowed a on a.id = c.id
  cross join w
  where w.open
     or ((w.from_date is null or c.created_at::date >= w.from_date)       -- added inside the window
         and (w.to_date is null or c.created_at::date <= w.to_date))
     or c.id in (select id from matched)                                  -- bought inside the window
  order by c.created_at desc
$$;

grant execute on function public.get_customers(uuid) to authenticated;

notify pgrst, 'reload schema';