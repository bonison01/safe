-- 📁 invoicenov2/supabase/customer_summaries.sql
-- Per-customer totals worked out in the database, so the Customers page doesn't have to
-- download every invoice: invoices, billed, paid, due, overdue, last purchase.
-- Run AFTER customer_fields.sql and customer_history_access.sql. Safe to run more than once.
--
-- Runs with the caller's permissions (security invoker), so a team member's history window
-- (the "Team history window" policy on saved_invoices) is applied automatically.
-- An invoice belongs to a customer when their real emails match, or their names match
-- (ignoring capitals and spaces) — the same rule as the app.

create or replace function public.get_customer_summaries(owner_uuid uuid)
returns table (
  customer_id uuid,
  invoice_count bigint,
  billed numeric,
  paid numeric,
  due numeric,
  partial_count bigint,
  overdue numeric,
  overdue_count bigint,
  last_date date
)
language sql stable security invoker set search_path = public
set jit = off
as $$
  with cust as materialized (
    select c.id, lower(trim(c.name)) as nm, public.real_email(c.email) as em, c.payment_terms
    from public.get_customers(owner_uuid) c
  ),
  inv as materialized (
    select i.id, lower(trim(i.customer_name)) as nm, public.real_email(i.customer_email) as em,
           coalesce(i.total, 0)::numeric as total, coalesce(i.payment_status, 'Unpaid') as status,
           coalesce(public.history_safe_date(i.date::text), i.created_at::date) as d, i.number_of_days
    from public.saved_invoices i
    where i.user_id = owner_uuid
  ),
  pairs as (
    select c.id as cid, c.payment_terms, v.* from cust c join inv v on v.nm = c.nm
    union
    select c.id as cid, c.payment_terms, v.* from cust c join inv v on v.em = c.em where c.em is not null
  )
  select
    p.cid,
    count(*),
    sum(p.total),
    sum(p.total) filter (where p.status = 'Paid'),
    sum(p.total) filter (where p.status <> 'Paid'),
    count(*) filter (where p.status = 'Partial'),
    sum(p.total) filter (where p.status <> 'Paid' and coalesce(nullif(p.number_of_days, 0), p.payment_terms, 0) > 0
                           and p.d + coalesce(nullif(p.number_of_days, 0), p.payment_terms) < current_date),
    count(*) filter (where p.status <> 'Paid' and coalesce(nullif(p.number_of_days, 0), p.payment_terms, 0) > 0
                       and p.d + coalesce(nullif(p.number_of_days, 0), p.payment_terms) < current_date),
    max(p.d)
  from pairs p
  group by p.cid
$$;

grant execute on function public.get_customer_summaries(uuid) to authenticated;

-- Helps the name / email lookups on large invoice tables
create index if not exists saved_invoices_user_name_idx on public.saved_invoices (user_id, lower(trim(customer_name)));

notify pgrst, 'reload schema';