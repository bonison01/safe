-- 📁 safesight/supabase/schema/01_schema.sql
-- ═══════════════════════════════════════════════════════════════════════════════════════
--  SAFESIGHT — database for ONE company (Supabase · PostgreSQL 15+)
--  Fresh install. Run once in Supabase → SQL editor, top to bottom, then 02_functions.sql.
--
--  BEFORE RUNNING: replace  owner@safesight.in  (search "OWNER EMAIL") with the owner's login email.
--
--  How access works
--    • There is no "company" per user. The whole database IS Safesight.
--    • Every login gets a row in app_users. New people start as status 'pending' and see nothing
--      until the owner or an admin approves them and gives them a role / permissions.
--    • One permanent owner (the OWNER EMAIL). Nobody can demote, disable or delete the owner.
--    • Roles: owner · admin (everything) · manager (preset list) · custom (tick-box permissions).
--    • One function, has_perm('invoices'), answers every access question, in policies and in the app.
--
--  Modules
--    1. People & access ....... app_users, locations
--    2. Company ............... company_settings (single row), bank_accounts, document_counters
--    3. Customers ............. customers, customer_field_definitions
--    4. Inventory ............. product_categories, business_types, products, product_variants,
--                               variant_location_prices, stock_levels, stock_movements
--    5. Sales ................. invoices, invoice_items, invoice_drafts
--    6. Purchases ............. suppliers, purchase_invoices, purchase_items
--    7. Money ................. loan_parties, cash_transactions (one ledger)
--    8. HR .................... employees, attendance, hr_jobs, hr_applicants, hr_applicant_notes
--    9. Documents ............. letters
--   10. Audit & system ........ audit_logs, account_deletions, password_reset_otps, private.rate_limits
--   11. Views
--   12. Row-level security
--   13. Storage buckets
-- ═══════════════════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;
create extension if not exists citext;

create schema if not exists private;
revoke all on schema private from public;

-- ───────────────────────────────── Enums ─────────────────────────────────
create type user_role         as enum ('owner', 'admin', 'manager', 'custom');
create type user_status       as enum ('pending', 'active', 'disabled');
create type pay_method        as enum ('cash', 'upi', 'bank_transfer', 'card', 'cheque', 'other');
create type money_direction   as enum ('in', 'out');
create type cash_source       as enum ('manual', 'invoice', 'purchase', 'loan');
create type stock_reason      as enum ('opening', 'purchase', 'sale', 'sale_cancel', 'return_in',
                                       'return_out', 'adjustment', 'transfer_in', 'transfer_out',
                                       'to_defect', 'from_defect', 'write_off');
create type doc_status        as enum ('draft', 'final', 'cancelled');
create type job_status        as enum ('draft', 'open', 'closed');
create type applicant_status  as enum ('new', 'screening', 'shortlisted', 'interview', 'offered',
                                       'hired', 'rejected', 'on_hold', 'withdrawn');
create type customer_kind     as enum ('b2c', 'b2b');
create type party_kind        as enum ('person', 'business', 'bank', 'other');

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create or replace function public.forbid_change()
returns trigger language plpgsql as $$
begin raise exception '% rows cannot be changed or deleted; add a correcting entry instead', tg_table_name; end $$;


-- ═══════════════════════════ 1. PEOPLE & ACCESS ═══════════════════════════

create table public.locations (
  id           uuid primary key default gen_random_uuid(),
  name         text not null unique check (length(btrim(name)) between 1 and 80),
  address      text,
  is_default   boolean not null default false,
  is_active    boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);
create unique index locations_one_default on public.locations ((true)) where is_default;

-- One row per login. Created automatically when someone signs up.
create table public.app_users (
  id                    uuid primary key references auth.users(id) on delete cascade,
  email                 citext not null unique,
  full_name             text,
  phone                 text,
  avatar_url            text,
  status                user_status not null default 'pending',
  role                  user_role not null default 'custom',
  permissions           jsonb not null default '{}'::jsonb,   -- custom role: {"invoices":true,"hr":true,…}
  allowed_location_ids  uuid[],                                -- null / empty = every location
  history_access        jsonb,                                 -- {"mode":"months","months":3} | {"mode":"all"} | {"mode":"range","from":…,"to":…}
  approved_by           uuid references public.app_users(id) on delete set null,
  approved_at           timestamptz,
  last_seen_at          timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (jsonb_typeof(permissions) = 'object'),
  check (role <> 'owner' or status = 'active')
);
create unique index app_users_one_owner on public.app_users ((true)) where role = 'owner';
create index app_users_status_idx on public.app_users (status);
create trigger app_users_touch before update on public.app_users
  for each row execute function public.touch_updated_at();


-- ═══════════════════════════ 2. COMPANY ═══════════════════════════

-- Exactly one row (id is always true). Safesight's identity + every app-wide setting.
create table public.company_settings (
  id                      boolean primary key default true check (id),
  owner_email             citext not null,
  -- identity (printed on invoices, letters, ID cards, job posters, store page)
  name                    text not null default 'Safesight' check (length(btrim(name)) between 1 and 200),
  legal_name              text,
  tagline                 text,
  gstin                   text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z0-9]{13}$'),
  pan                     text,
  state                   text,
  address                 text,
  phone                   text,
  email                   citext,
  website                 text,
  logo_url                text,
  seal_url                text,
  signature_url           text,
  -- invoices
  invoice_prefix          text not null default 'INV-',
  invoice_template        text not null default 'classic',
  invoice_accent          text not null default '#173B2E' check (invoice_accent ~ '^#[0-9A-Fa-f]{6}$'),
  invoice_show_seal       boolean not null default true,
  invoice_show_signature  boolean not null default true,
  invoice_show_bank       boolean not null default true,
  invoice_footer_note     text,
  payment_terms_days      integer not null default 10 check (payment_terms_days between 0 and 365),
  payment_instructions    text default 'Payment due within 10 days. Thank you for your business!',
  thank_you_note          text default 'Thank you for choosing our services.',
  prices_include_tax      boolean not null default false,
  purchase_prefix         text not null default 'PUR-',
  -- letters
  letter_template         text not null default 'classic',
  letter_accent           text not null default '#173B2E' check (letter_accent ~ '^#[0-9A-Fa-f]{6}$'),
  letter_ref_prefix       text,
  letter_extra_line       text,
  letter_footer_note      text,
  signatory_name          text,
  signatory_title         text,
  -- inventory
  business_type           text not null default 'general',
  -- HR
  attendance_enabled      boolean not null default true,
  public_store_enabled    boolean not null default true,
  updated_by              uuid references public.app_users(id) on delete set null,
  updated_at              timestamptz not null default now()
);
create trigger company_settings_touch before update on public.company_settings
  for each row execute function public.touch_updated_at();

-- ─────────────────────────── OWNER EMAIL ───────────────────────────
insert into public.company_settings (id, owner_email, name) values (true, 'owner@safesight.in', 'Safesight');
insert into public.locations (name, is_default) values ('Main', true);

-- New login → app_users row. The owner email becomes the active owner; everyone else waits.
create or replace function public.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_owner boolean;
begin
  select lower(new.email) = lower(owner_email) into v_owner from public.company_settings;
  insert into public.app_users (id, email, full_name, phone, status, role, approved_at)
  values (new.id, lower(new.email),
          nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
          nullif(btrim(new.raw_user_meta_data ->> 'phone'), ''),
          case when coalesce(v_owner, false) then 'active'::user_status else 'pending' end,
          case when coalesce(v_owner, false) then 'owner'::user_role  else 'custom' end,
          case when coalesce(v_owner, false) then now() end)
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Keep email in step if a user changes it in Auth
create or replace function public.handle_auth_email_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.app_users set email = lower(new.email) where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.handle_auth_email_change();

create table public.bank_accounts (
  id              uuid primary key default gen_random_uuid(),
  label           text not null default 'Main account',
  account_holder  text,
  bank_name       text,
  account_number  text,
  ifsc_code       text check (ifsc_code is null or ifsc_code ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  branch          text,
  upi_id          text,
  is_default      boolean not null default false,
  show_on_invoice boolean not null default true,
  created_at      timestamptz not null default now()
);
create unique index bank_accounts_one_default on public.bank_accounts ((true)) where is_default;

create table public.document_counters (
  doc_type    text not null check (doc_type in ('invoice', 'purchase', 'letter', 'job')),
  year        integer not null,
  last_number integer not null default 0,
  primary key (doc_type, year)
);


-- ═══════════════════════════ 3. CUSTOMERS ═══════════════════════════

create table public.customers (
  id              uuid primary key default gen_random_uuid(),
  kind            customer_kind not null default 'b2c',
  category        text,
  name            text not null check (length(btrim(name)) between 1 and 200),
  company_name    text,
  contact_person  text,
  email           citext,
  phone           text,
  gstin           text,
  pan             text,
  address         text,
  city            text,
  state           text,
  pincode         text,
  credit_limit    numeric(14,2) check (credit_limit is null or credit_limit >= 0),
  payment_terms   integer check (payment_terms is null or payment_terms between 0 and 365),
  notes           text,
  custom_fields   jsonb not null default '{}'::jsonb,
  created_by      uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index customers_name_idx  on public.customers (lower(name));
create index customers_phone_idx on public.customers (phone) where phone is not null;
create index customers_email_idx on public.customers (email) where email is not null;
create unique index customers_gstin_uniq on public.customers (gstin) where gstin is not null;
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

create table public.customer_field_definitions (
  id             uuid primary key default gen_random_uuid(),
  field_key      text not null unique check (field_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label          text not null,
  field_type     text not null default 'text' check (field_type in ('text', 'number', 'date', 'select', 'boolean')),
  options        text[],
  is_required    boolean not null default false,
  display_order  integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create trigger customer_field_definitions_touch before update on public.customer_field_definitions
  for each row execute function public.touch_updated_at();


-- ═══════════════════════════ 4. INVENTORY ═══════════════════════════

create table public.product_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique check (length(btrim(name)) between 1 and 80),
  image_url   text,
  is_active   boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

-- Custom variant templates (built-in ones like clothing/electronics live in the app)
create table public.business_types (
  key             text primary key check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  label           text not null,
  icon            text,
  variant_fields  jsonb not null default '[]'::jsonb,
  default_variant jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger business_types_touch before update on public.business_types
  for each row execute function public.touch_updated_at();

create table public.products (
  id             uuid primary key default gen_random_uuid(),
  category_id    uuid references public.product_categories(id) on delete set null,
  name           text not null check (length(btrim(name)) between 1 and 200),
  description    text,
  brand          text,
  unit           text not null default 'piece',
  hsn_code       text,
  tax_rate       numeric(5,2) not null default 0 check (tax_rate between 0 and 100),
  photo_urls     text[] not null default '{}',
  is_active      boolean not null default true,
  show_in_store  boolean not null default true,
  last_edit_note text,
  created_by     uuid references public.app_users(id) on delete set null default auth.uid(),
  updated_by     uuid references public.app_users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index products_name_idx on public.products (lower(name));
create index products_category_idx on public.products (category_id);
create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();

create or replace function public.variant_label(a jsonb)
returns text language sql immutable as $$
  select nullif(string_agg(value, ' / ' order by key), '') from jsonb_each_text(a) where btrim(value) <> '';
$$;

-- Every product has at least one variant (is_default = true when it has no sizes/colours)
create table public.product_variants (
  id              uuid primary key default gen_random_uuid(),
  product_id      uuid not null references public.products(id) on delete cascade,
  attributes      jsonb not null default '{}'::jsonb check (jsonb_typeof(attributes) = 'object'),
  label           text generated always as (public.variant_label(attributes)) stored,
  sku             text,
  barcode         text,
  unit_price      numeric(14,2) not null default 0 check (unit_price >= 0),
  cost_price      numeric(14,2) check (cost_price is null or cost_price >= 0),
  min_stock_level integer not null default 0 check (min_stock_level >= 0),
  max_stock_level integer check (max_stock_level is null or max_stock_level >= 0),
  is_default      boolean not null default false,
  is_active       boolean not null default true,
  sort_order      integer not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index product_variants_product_idx on public.product_variants (product_id);
create unique index product_variants_barcode_uniq on public.product_variants (lower(barcode)) where barcode is not null;
create unique index product_variants_sku_uniq     on public.product_variants (lower(sku))     where sku is not null;
create unique index product_variants_one_default  on public.product_variants (product_id) where is_default;
create trigger product_variants_touch before update on public.product_variants
  for each row execute function public.touch_updated_at();

create table public.variant_location_prices (
  variant_id      uuid not null references public.product_variants(id) on delete cascade,
  location_id     uuid not null references public.locations(id) on delete cascade,
  unit_price      numeric(14,2) check (unit_price is null or unit_price >= 0),
  cost_price      numeric(14,2) check (cost_price is null or cost_price >= 0),
  min_stock_level integer check (min_stock_level is null or min_stock_level >= 0),
  primary key (variant_id, location_id)
);

-- Maintained ONLY by the stock_movements trigger
create table public.stock_levels (
  variant_id   uuid not null references public.product_variants(id) on delete cascade,
  location_id  uuid not null references public.locations(id) on delete restrict,
  qty_good     numeric(14,3) not null default 0,
  qty_defect   numeric(14,3) not null default 0 check (qty_defect >= 0),
  updated_at   timestamptz not null default now(),
  primary key (variant_id, location_id)
);
create index stock_levels_location_idx on public.stock_levels (location_id);

create table public.stock_movements (
  id            bigint generated always as identity primary key,
  variant_id    uuid not null references public.product_variants(id) on delete cascade,
  location_id   uuid not null references public.locations(id) on delete restrict,
  reason        stock_reason not null,
  qty_good      numeric(14,3) not null default 0,
  qty_defect    numeric(14,3) not null default 0,
  unit_cost     numeric(14,2),
  invoice_id    uuid,
  purchase_id   uuid,
  transfer_ref  uuid,
  note          text,
  created_by    uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  check (qty_good <> 0 or qty_defect <> 0)
);
create index stock_movements_variant_idx  on public.stock_movements (variant_id, created_at desc);
create index stock_movements_created_idx  on public.stock_movements (created_at desc);
create index stock_movements_invoice_idx  on public.stock_movements (invoice_id)  where invoice_id is not null;
create index stock_movements_purchase_idx on public.stock_movements (purchase_id) where purchase_id is not null;

create or replace function public.stock_movements_apply()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- update first: an INSERT … ON CONFLICT checks qty_defect >= 0 on the new row before it
  -- sees the existing one, which wrongly blocks every move that lowers defect stock
  update public.stock_levels
     set qty_good = qty_good + new.qty_good, qty_defect = qty_defect + new.qty_defect, updated_at = now()
   where variant_id = new.variant_id and location_id = new.location_id;
  if not found then
    insert into public.stock_levels (variant_id, location_id, qty_good, qty_defect)
    values (new.variant_id, new.location_id, new.qty_good, new.qty_defect);
  end if;
  return new;
end $$;
create trigger stock_movements_apply after insert on public.stock_movements
  for each row execute function public.stock_movements_apply();
create trigger stock_movements_append_only before update or delete on public.stock_movements
  for each row execute function public.forbid_change();


-- ═══════════════════════════ 5. SALES ═══════════════════════════

create table public.invoices (
  id                   uuid primary key default gen_random_uuid(),
  invoice_number       text not null unique,
  invoice_date         date not null default current_date,
  due_date             date,
  status               doc_status not null default 'final',
  location_id          uuid references public.locations(id) on delete set null,
  customer_id          uuid references public.customers(id) on delete set null,
  customer_name        text not null,
  customer_email       citext,
  customer_phone       text,
  customer_address     text,
  customer_gstin       text,
  customer_state       text,
  shipping             jsonb,
  seller               jsonb not null default '{}'::jsonb,   -- company details at the time
  subtotal             numeric(14,2) not null default 0,
  discount_type        text not null default 'fixed' check (discount_type in ('fixed', 'percentage')),
  discount_value       numeric(14,2) not null default 0,
  discount_amount      numeric(14,2) not null default 0,
  tax_amount           numeric(14,2) not null default 0,
  prices_include_tax   boolean not null default false,
  total                numeric(14,2) not null default 0 check (total >= 0),
  amount_paid          numeric(14,2) not null default 0,
  payment_status       text generated always as (
                         case when amount_paid <= 0 then 'Unpaid'
                              when amount_paid < total then 'Partial'
                              else 'Paid' end) stored,
  payment_instructions text,
  thank_you_note       text,
  manual_items_reason  text,
  notes                text,
  created_by           uuid references public.app_users(id) on delete set null default auth.uid(),
  created_by_name      text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index invoices_date_idx     on public.invoices (invoice_date desc);
create index invoices_customer_idx on public.invoices (customer_id) where customer_id is not null;
create index invoices_unpaid_idx   on public.invoices (due_date) where amount_paid < total;
create trigger invoices_touch before update on public.invoices
  for each row execute function public.touch_updated_at();

create table public.invoice_items (
  id               uuid primary key default gen_random_uuid(),
  invoice_id       uuid not null references public.invoices(id) on delete cascade,
  line_no          integer not null,
  variant_id       uuid references public.product_variants(id) on delete set null,
  location_id      uuid references public.locations(id) on delete set null,
  description      text not null,
  variant_label    text,
  hsn_code         text,
  quantity         numeric(14,3) not null check (quantity > 0),
  unit_price       numeric(14,2) not null check (unit_price >= 0),
  discount_type    text check (discount_type in ('flat', 'percentage')),
  discount_value   numeric(14,2) not null default 0,
  discount_amount  numeric(14,2) not null default 0,
  tax_rate         numeric(5,2) not null default 0,
  tax_amount       numeric(14,2) not null default 0,
  amount           numeric(14,2) not null,
  order_ref        text,
  unique (invoice_id, line_no)
);
create index invoice_items_variant_idx on public.invoice_items (variant_id) where variant_id is not null;

create table public.invoice_drafts (
  id               uuid primary key default gen_random_uuid(),
  invoice_number   text not null default '',
  invoice_date     date,
  customer_name    text not null default '',
  item_count       integer not null default 0,
  total            numeric(14,2) not null default 0,
  data             jsonb not null default '{}'::jsonb check (pg_column_size(data) <= 1000000),
  created_by       uuid references public.app_users(id) on delete set null default auth.uid(),
  updated_by       uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index invoice_drafts_updated_idx on public.invoice_drafts (updated_at desc);
create trigger invoice_drafts_touch before update on public.invoice_drafts
  for each row execute function public.touch_updated_at();


-- ═══════════════════════════ 6. PURCHASES ═══════════════════════════

create table public.suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  email       citext,
  phone       text,
  address     text,
  gstin       text,
  state       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index suppliers_name_idx on public.suppliers (lower(name));
create trigger suppliers_touch before update on public.suppliers
  for each row execute function public.touch_updated_at();

create table public.purchase_invoices (
  id               uuid primary key default gen_random_uuid(),
  purchase_number  text not null unique,
  supplier_bill_no text,
  purchase_date    date not null default current_date,
  due_date         date,
  status           doc_status not null default 'final',
  location_id      uuid references public.locations(id) on delete set null,
  supplier_id      uuid references public.suppliers(id) on delete set null,
  supplier_name    text not null,
  supplier_email   citext,
  supplier_phone   text,
  supplier_address text,
  supplier_gstin   text,
  subtotal         numeric(14,2) not null default 0,
  tax_rate         numeric(5,2) not null default 0,
  discount_amount  numeric(14,2) not null default 0,
  tax_amount       numeric(14,2) not null default 0,
  total            numeric(14,2) not null default 0 check (total >= 0),
  amount_paid      numeric(14,2) not null default 0,
  payment_status   text generated always as (
                     case when amount_paid <= 0 then 'Unpaid'
                          when amount_paid < total then 'Partial'
                          else 'Paid' end) stored,
  notes            text,
  created_by       uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index purchase_invoices_date_idx on public.purchase_invoices (purchase_date desc);
create trigger purchase_invoices_touch before update on public.purchase_invoices
  for each row execute function public.touch_updated_at();

create table public.purchase_items (
  id           uuid primary key default gen_random_uuid(),
  purchase_id  uuid not null references public.purchase_invoices(id) on delete cascade,
  line_no      integer not null,
  variant_id   uuid references public.product_variants(id) on delete set null,
  description  text not null,
  hsn_code     text,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_cost    numeric(14,2) not null check (unit_cost >= 0),
  tax_rate     numeric(5,2) not null default 0,
  tax_amount   numeric(14,2) not null default 0,
  amount       numeric(14,2) not null,
  unique (purchase_id, line_no)
);

alter table public.stock_movements
  add foreign key (invoice_id)  references public.invoices(id) on delete restrict,
  add foreign key (purchase_id) references public.purchase_invoices(id) on delete restrict;


-- ═══════════════════════════ 7. MONEY ═══════════════════════════

create table public.loan_parties (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  kind        party_kind not null default 'person',
  phone       text,
  notes       text,
  created_by  uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

-- THE money ledger: manual cashbook entries, invoice & purchase payments, loans.
create table public.cash_transactions (
  id              uuid primary key default gen_random_uuid(),
  txn_date        date not null default current_date,
  direction       money_direction not null,
  amount          numeric(14,2) not null check (amount > 0),
  method          pay_method not null default 'cash',
  source          cash_source not null default 'manual',
  category        text,
  description     text,
  party_name      text,
  reference_no    text,
  notes           text,
  location_id     uuid references public.locations(id) on delete set null,
  invoice_id      uuid references public.invoices(id) on delete restrict,
  purchase_id     uuid references public.purchase_invoices(id) on delete restrict,
  loan_party_id   uuid references public.loan_parties(id) on delete restrict,
  created_by      uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((source = 'invoice')  = (invoice_id is not null)),
  check ((source = 'purchase') = (purchase_id is not null)),
  check ((source = 'loan')     = (loan_party_id is not null)),
  check (source <> 'invoice'  or direction = 'in'),
  check (source <> 'purchase' or direction = 'out')
);
create index cash_tx_date_idx     on public.cash_transactions (txn_date desc);
create index cash_tx_invoice_idx  on public.cash_transactions (invoice_id)    where invoice_id is not null;
create index cash_tx_purchase_idx on public.cash_transactions (purchase_id)   where purchase_id is not null;
create index cash_tx_loan_idx     on public.cash_transactions (loan_party_id) where loan_party_id is not null;
create trigger cash_transactions_touch before update on public.cash_transactions
  for each row execute function public.touch_updated_at();

create or replace function public.cash_tx_sync_paid()
returns trigger language plpgsql security definer set search_path = public as $$
declare ids uuid[]; pids uuid[];
begin
  ids  := array_remove(array[case when tg_op <> 'INSERT' then old.invoice_id end,
                             case when tg_op <> 'DELETE' then new.invoice_id end], null);
  pids := array_remove(array[case when tg_op <> 'INSERT' then old.purchase_id end,
                             case when tg_op <> 'DELETE' then new.purchase_id end], null);
  update public.invoices i set amount_paid = coalesce((
      select sum(amount) from public.cash_transactions t where t.invoice_id = i.id), 0)
  where i.id = any (ids);
  update public.purchase_invoices p set amount_paid = coalesce((
      select sum(amount) from public.cash_transactions t where t.purchase_id = p.id), 0)
  where p.id = any (pids);
  return null;
end $$;
create trigger cash_tx_sync_paid after insert or update or delete on public.cash_transactions
  for each row execute function public.cash_tx_sync_paid();


-- ═══════════════════════════ 8. HR ═══════════════════════════

create table public.employees (
  id                 uuid primary key default gen_random_uuid(),
  app_user_id        uuid unique references public.app_users(id) on delete set null,  -- if they also log in
  employee_code      text unique,
  name               text not null check (length(btrim(name)) between 1 and 120),
  designation        text,
  department         text,
  email              citext,
  phone              text,
  blood_group        text check (blood_group is null or blood_group in ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
  date_of_joining    date,
  date_of_leaving    date,
  address            text,
  emergency_contact  text,
  photo_url          text,
  location_id        uuid references public.locations(id) on delete set null,
  is_active          boolean not null default true,
  id_card            jsonb not null default '{}'::jsonb,
  source             text not null default 'manual' check (source in ('manual', 'onboarding')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger employees_touch before update on public.employees
  for each row execute function public.touch_updated_at();

create table public.attendance (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.app_users(id) on delete cascade,
  attendance_date date not null,
  punch_in_at     timestamptz not null default now(),
  in_lat          double precision check (in_lat  is null or in_lat  between -90  and 90),
  in_lng          double precision check (in_lng  is null or in_lng  between -180 and 180),
  in_accuracy_m   double precision,
  in_place        text,
  photo_path      text,
  punch_out_at    timestamptz,
  out_lat         double precision check (out_lat is null or out_lat between -90  and 90),
  out_lng         double precision check (out_lng is null or out_lng between -180 and 180),
  out_accuracy_m  double precision,
  out_place       text,
  worked_minutes  integer generated always as (
                    case when punch_out_at is null then null
                         else (extract(epoch from punch_out_at - punch_in_at) / 60)::int end) stored,
  created_at      timestamptz not null default now(),
  unique (user_id, attendance_date),
  check (punch_out_at is null or punch_out_at >= punch_in_at)
);
create index attendance_date_idx on public.attendance (attendance_date desc);

create or replace function public.attendance_lock()
returns trigger language plpgsql as $$
begin
  if new.punch_in_at <> old.punch_in_at or new.user_id <> old.user_id or new.attendance_date <> old.attendance_date then
    raise exception 'Punch-in details cannot be changed';
  end if;
  if old.punch_out_at is not null and new.punch_out_at is distinct from old.punch_out_at then
    raise exception 'Already punched out';
  end if;
  return new;
end $$;
create trigger attendance_lock before update on public.attendance
  for each row execute function public.attendance_lock();

-- People who don't need to punch in (attendance switched off for them)
alter table public.app_users add column attendance_exempt boolean not null default false;

create table public.hr_jobs (
  id                  uuid primary key default gen_random_uuid(),
  location_id         uuid references public.locations(id) on delete set null,
  ref_no              text,
  title               text not null check (length(btrim(title)) > 0),
  department          text,
  employment_type     text default 'Full-time',
  work_mode           text default 'On-site',
  place               text,
  openings            integer not null default 1 check (openings > 0),
  salary_min          numeric(14,2) check (salary_min is null or salary_min >= 0),
  salary_max          numeric(14,2) check (salary_max is null or salary_max >= 0),
  salary_period       text default 'month' check (salary_period in ('month', 'year', 'day', 'hour')),
  show_salary         boolean not null default true,
  experience          text,
  qualification       text,
  description         text,
  responsibilities    text,
  requirements        text,
  benefits            text,
  skills              text,
  how_to_apply        text,
  contact_name        text,
  contact_email       citext,
  contact_phone       text,
  apply_link          text,
  last_date           date,
  status              job_status not null default 'open',
  accept_applications boolean not null default true,
  resume_required     boolean not null default true,
  list_publicly       boolean not null default false,
  public_token        uuid not null default gen_random_uuid() unique,
  form_fields         jsonb not null default '{}'::jsonb,
  form_questions      jsonb not null default '[]'::jsonb,
  poster_template     text not null default 'notice' check (poster_template in ('notice', 'bold', 'modern', 'minimal')),
  poster_accent       text check (poster_accent is null or poster_accent ~* '^#[0-9a-f]{6}$'),
  created_by          uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (salary_max is null or salary_min is null or salary_max >= salary_min)
);
create index hr_jobs_status_idx on public.hr_jobs (status, created_at desc);
create trigger hr_jobs_touch before update on public.hr_jobs
  for each row execute function public.touch_updated_at();

create table public.hr_applicants (
  id                uuid primary key default gen_random_uuid(),
  job_id            uuid not null references public.hr_jobs(id) on delete cascade,
  full_name         text not null check (length(btrim(full_name)) between 1 and 120),
  email             citext check (email is null or length(email) <= 160),
  phone             text check (phone is null or length(phone) <= 30),
  place             text,
  current_title     text,
  current_company   text,
  experience_years  numeric(4,1) check (experience_years is null or experience_years between 0 and 60),
  current_salary    numeric(14,2) check (current_salary is null or current_salary >= 0),
  expected_salary   numeric(14,2) check (expected_salary is null or expected_salary >= 0),
  notice_period     text,
  linkedin          text,
  portfolio         text,
  cover_note        text check (cover_note is null or length(cover_note) <= 4000),
  answers           jsonb not null default '[]'::jsonb,
  resume_path       text,
  resume_name       text,
  resume_size       integer,
  status            applicant_status not null default 'new',
  priority          boolean not null default false,
  rating            smallint check (rating is null or rating between 1 and 5),
  follow_up_date    date,
  follow_up_note    text,
  interview_at      timestamptz,
  source            text not null default 'form' check (source in ('form', 'manual', 'referral', 'walk_in', 'other')),
  last_contacted_at timestamptz,
  track_token       uuid not null default gen_random_uuid() unique,
  withdrawn_at      timestamptz,
  withdraw_reason   text,
  created_by        uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index hr_applicants_job_idx on public.hr_applicants (job_id, created_at desc);
create index hr_applicants_status_idx on public.hr_applicants (status);
create unique index hr_applicants_one_per_email on public.hr_applicants (job_id, email) where email is not null and withdrawn_at is null;
create trigger hr_applicants_touch before update on public.hr_applicants
  for each row execute function public.touch_updated_at();

create table public.hr_applicant_notes (
  id            uuid primary key default gen_random_uuid(),
  applicant_id  uuid not null references public.hr_applicants(id) on delete cascade,
  author_id     uuid references public.app_users(id) on delete set null default auth.uid(),
  kind          text not null default 'note' check (kind in ('note', 'status', 'call', 'email', 'whatsapp', 'follow_up', 'interview', 'priority')),
  body          text not null check (length(body) between 1 and 4000),
  created_at    timestamptz not null default now()
);
create index hr_applicant_notes_applicant_idx on public.hr_applicant_notes (applicant_id, created_at desc);


-- ═══════════════════════════ 9. DOCUMENTS ═══════════════════════════

create table public.letters (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null default 'letter'
                   check (kind in ('letter', 'notice', 'circular', 'office_order', 'certificate', 'offer_letter', 'other')),
  ref_no           text,
  letter_date      date not null default current_date,
  title            text,
  recipient        text,
  subject          text,
  salutation       text,
  body             text not null default '' check (length(body) <= 60000),
  closing          text,
  signatory_name   text,
  signatory_title  text,
  signature_url    text,
  show_signature   boolean not null default true,
  show_seal        boolean not null default false,
  cc               text,
  template         text not null default 'classic',
  accent           text not null default '#173B2E' check (accent ~ '^#[0-9A-Fa-f]{6}$'),
  status           doc_status not null default 'draft',
  created_by       uuid references public.app_users(id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index letters_date_idx on public.letters (letter_date desc, created_at desc);
create trigger letters_touch before update on public.letters
  for each row execute function public.touch_updated_at();


-- ═══════════════════════════ 10. AUDIT & SYSTEM ═══════════════════════════

create table public.audit_logs (
  id              bigint generated always as identity primary key,
  table_name      text not null,
  record_id       text,
  action          text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  actor_id        uuid,
  actor_email     text,
  old_data        jsonb,
  new_data        jsonb,
  changed_fields  text[],
  created_at      timestamptz not null default now()
);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_record_idx  on public.audit_logs (table_name, record_id, created_at desc);
create index audit_logs_actor_idx   on public.audit_logs (actor_id, created_at desc);
create trigger audit_logs_append_only before update or delete on public.audit_logs
  for each row execute function public.forbid_change();

create or replace function public.log_row_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; diff text[];
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    select array_agg(k) into diff from jsonb_object_keys(n) k
    where k not in ('updated_at', 'last_seen_at') and n -> k is distinct from o -> k;
    if diff is null then return null; end if;
  end if;
  insert into public.audit_logs (table_name, record_id, action, actor_id, actor_email, old_data, new_data, changed_fields)
  values (tg_table_name, coalesce(n ->> 'id', o ->> 'id'), tg_op, auth.uid(),
          (select email from public.app_users where id = auth.uid()), o, n, diff);
  return null;
end $$;

do $$ declare t text; begin
  foreach t in array array['app_users','company_settings','bank_accounts','locations','customers','products',
                           'product_variants','invoices','purchase_invoices','cash_transactions','employees',
                           'hr_jobs','letters'] loop
    execute format('create trigger %I after insert or update or delete on public.%I
                    for each row execute function public.log_row_change()', 'audit_' || t, t);
  end loop;
end $$;

create table public.account_deletions (
  id            bigint generated always as identity primary key,
  user_id       uuid not null,               -- no name / email kept
  reason        text,
  deleted_at    timestamptz not null default now()
);

create table public.account_deletion_requests (
  id          bigint generated always as identity primary key,
  email       citext not null check (char_length(email) between 5 and 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  reason      text check (reason is null or char_length(reason) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'done', 'not_found')),
  created_at  timestamptz not null default now()
);

-- Used by the send-otp / verify-otp / reset-password edge functions (service role only)
create table public.password_reset_otps (
  id                uuid primary key default gen_random_uuid(),
  email             citext not null,
  otp               text,                      -- always null; kept for the edge functions' old column
  otp_hash          text,
  attempts          integer not null default 0,
  expires_at        timestamptz not null,
  used              boolean not null default false,
  reset_token_hash  text,
  reset_expires_at  timestamptz,
  created_at        timestamptz not null default now()
);
create index password_reset_otps_email_idx on public.password_reset_otps (email, created_at desc);

create table private.rate_limits (
  key          text        not null,
  window_start timestamptz not null,
  hits         integer     not null default 0,
  primary key (key, window_start)
);
create index rate_limits_window_idx on private.rate_limits (window_start);


-- ═══════════════════════════ PERMISSION HELPERS ═══════════════════════════
-- Permission keys: invoices customers inventory inventory_edit inventory_history cashbook
--   cashflow_expenses cashflow_full loans activity_log team_settings invoice_settings
--   hr hr_jobs hr_applicants letters employees attendance_view

create or replace function public.my_role()
returns user_role language sql stable security definer set search_path = public as $$
  select role from public.app_users where id = auth.uid() and status = 'active';
$$;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_users where id = auth.uid() and status = 'active');
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() in ('owner', 'admin'), false);
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role() = 'owner', false);
$$;

-- Same rules as src/lib/permissions.ts → resolvePermission()
create or replace function public.has_perm(p_perm text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case u.role
      when 'owner'   then true
      when 'admin'   then true
      when 'manager' then p_perm = any (array['invoices','customers','inventory','inventory_edit',
                                              'inventory_history','cashbook','hr','hr_jobs',
                                              'hr_applicants','letters','employees'])
      when 'custom'  then
        case p_perm
          when 'cashflow_expenses' then coalesce((u.permissions ->> 'cashflow_expenses')::boolean, false)
                                     or coalesce((u.permissions ->> 'cashflow_full')::boolean, false)
          when 'inventory_edit'    then coalesce((u.permissions ->> 'inventory')::boolean, false)
                                     and coalesce((u.permissions ->> 'inventory_edit')::boolean, false)
          when 'inventory_history' then coalesce((u.permissions ->> 'inventory')::boolean, false)
                                     and coalesce((u.permissions ->> 'inventory_history')::boolean, false)
          when 'hr_jobs'           then coalesce((u.permissions ->> 'hr')::boolean, false)
                                     and coalesce((u.permissions ->> 'hr_jobs')::boolean, false)
          when 'hr_applicants'     then coalesce((u.permissions ->> 'hr')::boolean, false)
                                     and coalesce((u.permissions ->> 'hr_applicants')::boolean, false)
          else coalesce((u.permissions ->> p_perm)::boolean, false)
        end
    end
    from public.app_users u
    where u.id = auth.uid() and u.status = 'active'
  ), false);
$$;

create or replace function public.location_ok(p_location uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select u.role in ('owner','admin')
        or u.allowed_location_ids is null
        or cardinality(u.allowed_location_ids) = 0
        or p_location is null
        or p_location = any (u.allowed_location_ids)
    from public.app_users u where u.id = auth.uid() and u.status = 'active'
  ), false);
$$;

create or replace function public.history_from()
returns date language sql stable security definer set search_path = public as $$
  select case
    when u.role in ('owner','admin') then null
    when u.history_access is null then (current_date - interval '3 months')::date
    when u.history_access ->> 'mode' = 'all' then null
    when u.history_access ->> 'mode' = 'range' then nullif(u.history_access ->> 'from', '')::date
    else (current_date - make_interval(months => greatest(1, least(120,
            coalesce(nullif(u.history_access ->> 'months', '')::int, 3)))))::date
  end
  from public.app_users u where u.id = auth.uid();
$$;

create or replace function public.history_to()
returns date language sql stable security definer set search_path = public as $$
  select case when u.role not in ('owner','admin') and u.history_access ->> 'mode' = 'range'
              then nullif(u.history_access ->> 'to', '')::date end
  from public.app_users u where u.id = auth.uid();
$$;

-- Owner row is permanent; only owner/admins change roles; admins can't touch other admins unless owner
create or replace function public.app_users_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return coalesce(new, old); end if;   -- SQL editor / service role
  if tg_op = 'DELETE' then
    if old.role = 'owner' then raise exception 'The owner account cannot be removed'; end if;
    if old.role = 'admin' and not public.is_owner() then raise exception 'Only the owner can remove an admin'; end if;
    return old;
  end if;
  -- people editing their own profile may change only name / phone / avatar / last_seen
  if new.id = auth.uid() and not public.is_admin() then
    if (new.status, new.role, new.permissions, new.allowed_location_ids, new.history_access, new.attendance_exempt, new.email)
       is distinct from (old.status, old.role, old.permissions, old.allowed_location_ids, old.history_access, old.attendance_exempt, old.email) then
      raise exception 'You cannot change your own access';
    end if;
    return new;
  end if;
  if old.role = 'owner' and (new.role <> 'owner' or new.status <> 'active') then
    raise exception 'The owner account cannot be demoted or disabled';
  end if;
  if new.role = 'owner' and old.role <> 'owner' then
    raise exception 'There is only one owner';
  end if;
  if (old.role = 'admin' or new.role = 'admin') and not public.is_owner() and new.id <> auth.uid() then
    raise exception 'Only the owner can make or change an admin';
  end if;
  if new.status = 'active' and old.status <> 'active' then
    new.approved_by := auth.uid(); new.approved_at := now();
  end if;
  return new;
end $$;
create trigger app_users_guard before update or delete on public.app_users
  for each row execute function public.app_users_guard();


-- ═══════════════════════════ 11. VIEWS ═══════════════════════════

create view public.v_stock_on_hand with (security_invoker = on) as
select p.id as product_id, v.id as variant_id, p.name as product_name, v.label as variant_label,
       v.sku, v.barcode, p.category_id, l.id as location_id, l.name as location_name,
       coalesce(s.qty_good, 0)   as qty_good,
       coalesce(s.qty_defect, 0) as qty_defect,
       coalesce(lp.unit_price, v.unit_price)           as unit_price,
       coalesce(lp.cost_price, v.cost_price)           as cost_price,
       coalesce(lp.min_stock_level, v.min_stock_level) as min_stock_level,
       coalesce(s.qty_good, 0) <= coalesce(lp.min_stock_level, v.min_stock_level) as is_low
from public.product_variants v
join public.products p  on p.id = v.product_id
cross join public.locations l
left join public.stock_levels s             on s.variant_id = v.id and s.location_id = l.id
left join public.variant_location_prices lp on lp.variant_id = v.id and lp.location_id = l.id
where p.is_active and v.is_active and l.is_active;

create view public.v_customer_balances with (security_invoker = on) as
select c.id as customer_id, c.name,
       count(i.id)                               as invoice_count,
       coalesce(sum(i.total), 0)                 as billed,
       coalesce(sum(i.amount_paid), 0)           as paid,
       coalesce(sum(i.total - i.amount_paid), 0) as due,
       count(i.id) filter (where i.payment_status = 'Partial') as partial_count,
       coalesce(sum(i.total - i.amount_paid) filter (
         where i.amount_paid < i.total
           and coalesce(i.due_date, i.invoice_date + coalesce(c.payment_terms, 0)) < current_date), 0) as overdue,
       count(i.id) filter (
         where i.amount_paid < i.total
           and coalesce(i.due_date, i.invoice_date + coalesce(c.payment_terms, 0)) < current_date) as overdue_count,
       max(i.invoice_date)                       as last_invoice_date
from public.customers c
left join public.invoices i on i.customer_id = c.id and i.status = 'final'
group by c.id, c.name;

create view public.v_loan_party_balances with (security_invoker = on) as
select p.id as party_id, p.name, p.kind, p.phone,
       coalesce(sum(case when t.direction = 'out' then t.amount else -t.amount end), 0) as balance,
       max(t.txn_date) as last_txn_date
from public.loan_parties p
left join public.cash_transactions t on t.loan_party_id = p.id
group by p.id, p.name, p.kind, p.phone;


-- ═══════════════════════════ 12. ROW-LEVEL SECURITY ═══════════════════════════

do $$ declare t text; begin
  foreach t in array array['app_users','locations','company_settings','bank_accounts','document_counters',
      'customers','customer_field_definitions','product_categories','business_types','products',
      'product_variants','variant_location_prices','stock_levels','stock_movements','invoices',
      'invoice_items','invoice_drafts','suppliers','purchase_invoices','purchase_items','loan_parties',
      'cash_transactions','employees','attendance','hr_jobs','hr_applicants','hr_applicant_notes',
      'letters','audit_logs','account_deletions','account_deletion_requests','password_reset_otps'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;
revoke all on public.password_reset_otps, public.account_deletions from authenticated;

-- Standard tables: (table, read permission, write permission)
do $$ declare r record; begin
  for r in select * from (values
      ('customers',                  'customers',  'customers'),
      ('customer_field_definitions', 'customers',  'team_settings'),
      ('product_categories',         'inventory',  'inventory_edit'),
      ('business_types',             'inventory',  'inventory_edit'),
      ('products',                   'inventory',  'inventory_edit'),
      ('product_variants',           'inventory',  'inventory_edit'),
      ('variant_location_prices',    'inventory',  'inventory_edit'),
      ('invoice_items',              'invoices',   'invoices'),
      ('invoice_drafts',             'invoices',   'invoices'),
      ('suppliers',                  'cashbook',   'cashbook'),
      ('purchase_invoices',          'cashbook',   'cashbook'),
      ('purchase_items',             'cashbook',   'cashbook'),
      ('loan_parties',               'loans',      'loans'),
      ('employees',                  'employees',  'employees'),
      ('hr_jobs',                    'hr',         'hr_jobs'),
      ('hr_applicants',              'hr',         'hr_applicants'),
      ('hr_applicant_notes',         'hr',         'hr_applicants'),
      ('letters',                    'letters',    'letters')
    ) as x(tbl, rd, wr)
  loop
    execute format('create policy "read"   on public.%I for select to authenticated using ((select public.has_perm(%L)))', r.tbl, r.rd);
    execute format('create policy "add"    on public.%I for insert to authenticated with check ((select public.has_perm(%L)))', r.tbl, r.wr);
    execute format('create policy "change" on public.%I for update to authenticated using ((select public.has_perm(%L))) with check ((select public.has_perm(%L)))', r.tbl, r.wr, r.wr);
    execute format('create policy "remove" on public.%I for delete to authenticated using ((select public.has_perm(%L)))', r.tbl, r.wr);
  end loop;
end $$;

create policy "location limit" on public.hr_jobs as restrictive for all to authenticated
  using (public.location_ok(location_id)) with check (public.location_ok(location_id));

-- app_users: everyone sees their own row; team managers see all; approvals via team_settings
create policy "read"   on public.app_users for select to authenticated
  using (id = auth.uid() or (select public.has_perm('team_settings')) or (select public.is_active_user()));
create policy "change" on public.app_users for update to authenticated
  using (id = auth.uid() or (select public.has_perm('team_settings')))
  with check (id = auth.uid() or (select public.has_perm('team_settings')));
create policy "remove" on public.app_users for delete to authenticated
  using ((select public.has_perm('team_settings')) and id <> auth.uid());

create policy "read"  on public.locations for select to authenticated using ((select public.is_active_user()));
create policy "write" on public.locations for all    to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "read"   on public.company_settings for select to authenticated using (true);  -- pending users see the name/logo
create policy "change" on public.company_settings for update to authenticated
  using ((select public.is_admin()) or (select public.has_perm('invoice_settings')))
  with check ((select public.is_admin()) or (select public.has_perm('invoice_settings')));

create policy "admin" on public.bank_accounts for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "read"  on public.document_counters for select to authenticated using ((select public.is_active_user()));

create policy "read" on public.stock_levels for select to authenticated using ((select public.has_perm('inventory')));
create policy "read" on public.stock_movements for select to authenticated
  using ((select public.has_perm('inventory_history')) or (select public.has_perm('inventory_edit')));
create policy "add"  on public.stock_movements for insert to authenticated
  with check (public.location_ok(location_id) and (
       (reason in ('sale', 'sale_cancel') and public.has_perm('invoices'))
    or (reason in ('purchase', 'return_out') and public.has_perm('cashbook'))
    or public.has_perm('inventory_edit')));

create policy "read"   on public.invoices for select to authenticated using ((select public.has_perm('invoices')));
create policy "add"    on public.invoices for insert to authenticated with check ((select public.has_perm('invoices')));
create policy "change" on public.invoices for update to authenticated
  using ((select public.has_perm('invoices'))) with check ((select public.has_perm('invoices')));
create policy "remove" on public.invoices for delete to authenticated using ((select public.is_admin()));
create policy "history window" on public.invoices as restrictive for select to authenticated
  using (((select public.history_from()) is null or invoice_date >= (select public.history_from()))
     and ((select public.history_to())   is null or invoice_date <= (select public.history_to())));

create policy "read" on public.cash_transactions for select to authenticated
  using ((select public.has_perm('cashflow_full')) or (select public.has_perm('cashbook'))
      or (direction = 'out' and (select public.has_perm('cashflow_expenses')))
      or (source = 'loan' and (select public.has_perm('loans')))
      or (source = 'invoice' and (select public.has_perm('invoices'))));
create policy "add" on public.cash_transactions for insert to authenticated
  with check ((source = 'invoice' and public.has_perm('invoices'))
           or (source = 'loan'    and public.has_perm('loans'))
           or (source in ('manual', 'purchase') and (public.has_perm('cashbook')
                or (direction = 'out' and public.has_perm('cashflow_expenses')))));
create policy "change" on public.cash_transactions for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "remove" on public.cash_transactions for delete to authenticated using ((select public.is_admin()));

create policy "read own or team" on public.attendance for select to authenticated
  using (user_id = auth.uid() or (select public.is_admin()) or (select public.has_perm('attendance_view')));
create policy "punch in"  on public.attendance for insert to authenticated
  with check (user_id = auth.uid() and (select public.is_active_user()) and attendance_date = current_date);
create policy "punch out" on public.attendance for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "read" on public.audit_logs for select to authenticated using ((select public.has_perm('activity_log')));

create policy "send" on public.account_deletion_requests for insert to anon, authenticated with check (status = 'pending');
grant insert on public.account_deletion_requests to anon;
create policy "admin" on public.account_deletion_requests for select to authenticated using ((select public.is_admin()));


-- ═══════════════════════════ 13. STORAGE ═══════════════════════════
-- branding   (public)  : logo, seal, signatures, product photos, employee photos
-- private-docs (private): attendance selfies, applicant resumes
insert into storage.buckets (id, name, public) values ('branding', 'branding', true)      on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('private-docs', 'private-docs', false) on conflict (id) do nothing;

create policy "branding: active users upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_active_user());
create policy "branding: active users change" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_active_user()) with check (bucket_id = 'branding' and public.is_active_user());
create policy "branding: admins delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and (public.is_admin() or owner = auth.uid()));

-- private-docs/attendance/{user id}/… : yourself; admins read all.  private-docs/resumes/… : HR.
create policy "private: read" on storage.objects for select to authenticated
  using (bucket_id = 'private-docs' and (
       ((storage.foldername(name))[1] = 'attendance' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin()))
    or ((storage.foldername(name))[1] = 'resumes' and public.has_perm('hr'))));
create policy "private: add own selfie" on storage.objects for insert to authenticated
  with check (bucket_id = 'private-docs' and (storage.foldername(name))[1] = 'attendance'
              and (storage.foldername(name))[2] = auth.uid()::text and public.is_active_user());
create policy "private: hr adds resumes" on storage.objects for insert to authenticated
  with check (bucket_id = 'private-docs' and (storage.foldername(name))[1] = 'resumes' and public.has_perm('hr_applicants'));

-- Realtime: the app listens for changes to your own app_users row (approval, permissions)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.app_users;
  end if;
end $$;

notify pgrst, 'reload schema';
