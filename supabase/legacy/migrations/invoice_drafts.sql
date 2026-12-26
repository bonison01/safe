-- 📁 invoicenov2/supabase/migrations/invoice_drafts.sql
-- Draft invoices: an invoice that's still being worked on.
--   • Kept in their own table, so drafts never show up in sales totals, cashflow,
--     customer dues or stock — nothing that reads saved_invoices sees them.
--   • No stock is checked or deducted for a draft. That happens when it's saved as a final invoice
--     (the app inserts into saved_invoices and then deletes the draft).
--   • Drafts can be edited, but the apps don't let you download, print or share them.
-- Who can use it: the owner, admins, managers, and custom roles with the "invoices" permission
-- (same people who can make invoices). Shared by the web app and the mobile app. Safe to run more than once.

create or replace function public.invoice_drafts_can(p_owner uuid)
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
          and (r.role in ('admin', 'manager')
               or (r.role = 'custom' and coalesce(r.custom_permissions ->> 'invoices', 'false') = 'true'))
      );
$$;
revoke all on function public.invoice_drafts_can(uuid) from public, anon;
grant execute on function public.invoice_drafts_can(uuid) to authenticated;

create table if not exists public.invoice_drafts (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users(id) on delete cascade,  -- the company (same as saved_invoices.user_id)
  created_by       uuid references auth.users(id) on delete set null default auth.uid(),
  created_by_name  text,                    -- shown in the drafts list ("Owner" when empty)
  updated_by_name  text,
  invoice_number   text not null default '',
  invoice_date     date,
  customer_name    text not null default '',
  item_count       integer not null default 0,
  total            numeric(14, 2) not null default 0,
  -- The whole form: { invoice: {...same shape as the app's Invoice...}, saleLocation, allowManualItems }
  data             jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint invoice_drafts_data_size check (pg_column_size(data) <= 1000000)
);
create index if not exists invoice_drafts_owner_idx on public.invoice_drafts (owner_id, updated_at desc);

alter table public.invoice_drafts enable row level security;
revoke all on public.invoice_drafts from anon;
grant select, insert, update, delete on public.invoice_drafts to authenticated;

drop policy if exists "Drafts: read"   on public.invoice_drafts;
drop policy if exists "Drafts: add"    on public.invoice_drafts;
drop policy if exists "Drafts: edit"   on public.invoice_drafts;
drop policy if exists "Drafts: delete" on public.invoice_drafts;
create policy "Drafts: read"   on public.invoice_drafts for select to authenticated using (public.invoice_drafts_can(owner_id));
create policy "Drafts: add"    on public.invoice_drafts for insert to authenticated with check (public.invoice_drafts_can(owner_id));
create policy "Drafts: edit"   on public.invoice_drafts for update to authenticated using (public.invoice_drafts_can(owner_id)) with check (public.invoice_drafts_can(owner_id));
create policy "Drafts: delete" on public.invoice_drafts for delete to authenticated using (public.invoice_drafts_can(owner_id));

-- Keep updated_at fresh, and never let a draft move to another company
create or replace function public.invoice_drafts_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.owner_id <> old.owner_id then
    raise exception 'A draft can''t be moved to another company';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists invoice_drafts_touch on public.invoice_drafts;
create trigger invoice_drafts_touch before update on public.invoice_drafts
  for each row execute function public.invoice_drafts_touch();
