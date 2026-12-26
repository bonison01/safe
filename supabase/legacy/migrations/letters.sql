-- 📁 invoicenov2/supabase/letters.sql
-- Letters & notices on the company letterhead.
--   company_letters      — every notice, letter, certificate… (one row each)
--   letterhead_defaults  — the company's letterhead: design, colour, extra lines, signatory, ref prefix
-- Who can use it: the owner, admins and managers, and custom roles with the "letters" permission
-- (Team access → Letters). Safe to run more than once.

-- ── Permission check (same shape as hr_can) ─────────────────────────────────
create or replace function public.letters_can(p_owner uuid)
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
               or (r.role = 'custom' and coalesce(r.custom_permissions ->> 'letters', 'false') = 'true'))
      );
$$;
revoke all on function public.letters_can(uuid) from public, anon;
grant execute on function public.letters_can(uuid) to authenticated;

-- ── Letters ─────────────────────────────────────────────────────────────────
create table if not exists public.company_letters (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null references auth.users(id) on delete cascade,
  created_by      uuid references auth.users(id) on delete set null default auth.uid(),
  kind            text not null default 'letter',      -- notice, letter, circular, office_order, certificate, offer_letter, other
  ref_no          text,
  letter_date     date not null default current_date,
  title           text,                                -- big heading, e.g. NOTICE (optional)
  recipient       text,                                -- "To" block, several lines
  subject         text,
  salutation      text,
  body            text not null default '',
  closing         text,
  signatory_name  text,
  signatory_title text,
  show_signature  boolean not null default true,
  show_seal       boolean not null default false,
  cc              text,
  template        text not null default 'classic',
  accent          text not null default '#173B2E',
  status          text not null default 'draft' check (status in ('draft', 'final')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint company_letters_body_len check (length(body) <= 60000),
  constraint company_letters_accent_ok check (accent ~ '^#[0-9A-Fa-f]{6}$')
);
create index if not exists company_letters_owner_idx on public.company_letters (owner_id, letter_date desc, created_at desc);

alter table public.company_letters enable row level security;
revoke all on public.company_letters from anon;
grant select, insert, update, delete on public.company_letters to authenticated;

drop policy if exists "Letters: read" on public.company_letters;
drop policy if exists "Letters: add" on public.company_letters;
drop policy if exists "Letters: edit" on public.company_letters;
drop policy if exists "Letters: delete" on public.company_letters;
create policy "Letters: read"   on public.company_letters for select to authenticated using (public.letters_can(owner_id));
create policy "Letters: add"    on public.company_letters for insert to authenticated with check (public.letters_can(owner_id));
create policy "Letters: edit"   on public.company_letters for update to authenticated using (public.letters_can(owner_id)) with check (public.letters_can(owner_id));
create policy "Letters: delete" on public.company_letters for delete to authenticated using (public.letters_can(owner_id));

-- Keep updated_at fresh, and never let a letter move to another company
create or replace function public.company_letters_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.owner_id <> old.owner_id then
    raise exception 'A letter can''t be moved to another company';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists company_letters_touch on public.company_letters;
create trigger company_letters_touch before update on public.company_letters
  for each row execute function public.company_letters_touch();

-- ── The company's letterhead ────────────────────────────────────────────────
create table if not exists public.letterhead_defaults (
  owner_id        uuid primary key references auth.users(id) on delete cascade,
  template        text not null default 'classic',
  accent          text not null default '#173B2E',
  tagline         text,          -- under the company name
  gstin           text,
  website         text,
  extra_line      text,          -- e.g. "Reg. No. U12345MN2020PTC001234"
  footer_note     text,          -- small line at the bottom of every page
  signatory_name  text,
  signatory_title text,
  ref_prefix      text,          -- e.g. "MT/LTR" → MT/LTR/2026/001
  updated_at      timestamptz not null default now(),
  constraint letterhead_accent_ok check (accent ~ '^#[0-9A-Fa-f]{6}$')
);
alter table public.letterhead_defaults enable row level security;
revoke all on public.letterhead_defaults from anon;
grant select, insert, update on public.letterhead_defaults to authenticated;

drop policy if exists "Letterhead: read" on public.letterhead_defaults;
drop policy if exists "Letterhead: add" on public.letterhead_defaults;
drop policy if exists "Letterhead: edit" on public.letterhead_defaults;
create policy "Letterhead: read" on public.letterhead_defaults for select to authenticated using (public.letters_can(owner_id));
create policy "Letterhead: add"  on public.letterhead_defaults for insert to authenticated with check (public.letters_can(owner_id));
create policy "Letterhead: edit" on public.letterhead_defaults for update to authenticated using (public.letters_can(owner_id)) with check (public.letters_can(owner_id));

-- ── Signatures (added later — safe to run again) ────────────────────────────
-- letterhead_defaults.signature_url : the company's signature for letters (else Business settings → signature)
-- company_letters.signature_url     : a different signature for one letter (someone else signs it)
-- Both must be files in the company's own folder: …/business-docs/<owner id>/…
alter table public.letterhead_defaults add column if not exists signature_url text;
alter table public.company_letters     add column if not exists signature_url text;
alter table public.letterhead_defaults drop constraint if exists letterhead_signature_own_folder;
alter table public.letterhead_defaults add constraint letterhead_signature_own_folder
  check (signature_url is null or position('/business-docs/' || owner_id::text || '/' in signature_url) > 0);
alter table public.company_letters drop constraint if exists company_letters_signature_own_folder;
alter table public.company_letters add constraint company_letters_signature_own_folder
  check (signature_url is null or position('/business-docs/' || owner_id::text || '/' in signature_url) > 0);

-- ── Final documents are locked (added later — safe to run again) ────────────
-- Once a letter is saved as "final" it can't be changed by anyone (make a copy instead),
-- and only the owner or an admin can delete it. Drafts work as before.
create or replace function public.company_letters_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.status = 'final' then
      raise exception 'This document is final and can''t be changed. Make a copy to edit it.';
    end if;
    if new.owner_id <> old.owner_id then
      raise exception 'A letter can''t be moved to another company';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.letters_is_admin(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() = p_owner
      or exists (select 1 from public.user_roles r
                 where r.user_id = auth.uid() and r.company_owner_id = p_owner and r.role = 'admin');
$$;
revoke all on function public.letters_is_admin(uuid) from public, anon;
grant execute on function public.letters_is_admin(uuid) to authenticated;

drop policy if exists "Letters: delete" on public.company_letters;
create policy "Letters: delete" on public.company_letters for delete to authenticated
  using (public.letters_can(owner_id) and (status <> 'final' or public.letters_is_admin(owner_id)));