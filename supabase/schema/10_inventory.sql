-- 📁 safesight/supabase/schema/10_inventory.sql
-- Inventory module. Run after 01_schema.sql and 02_core_functions.sql. Safe to run again.
--
-- What it adds
--   • products.min_stock_level / max_stock_level, product_variants.hsn_code (fields the app edits)
--   • product_rates ........ the internal "rate" of a product. Owner and admins only.
--   • inventory_history .... one readable row per change (who, when, why, before → after).
--                            Written only by the functions below; nobody can edit or delete it.
--   • Functions the Inventory page calls:
--       inventory_save_product(jsonb)        add or edit a product with its variants, prices and stock
--       inventory_move_stock(...)            add stock, and defect moves (to defect, back, write off)
--       inventory_delete_product(uuid)       delete (or archive, if it has stock history)
--       inventory_set_business_type(text)    the business category whose variant fields are used
--       my_location_names()                  names of the locations this person is limited to
--
-- Stock numbers are never written directly: every change is a row in stock_movements, and
-- stock_levels follows automatically (trigger in 01_schema.sql).

-- ─────────────────────────── Extra columns ───────────────────────────
alter table public.products
  add column if not exists min_stock_level integer not null default 0 check (min_stock_level >= 0),
  add column if not exists max_stock_level integer check (max_stock_level is null or max_stock_level >= 0);
alter table public.product_variants
  add column if not exists hsn_code text;

-- Fix from 01_schema.sql (already fixed there for new installs): moves that lower defect stock failed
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

-- ─────────────────────────── Internal rate (admins only) ───────────────────────────
create table if not exists public.product_rates (
  product_id  uuid primary key references public.products(id) on delete cascade,
  rate        numeric(14,2) not null check (rate >= 0),
  updated_at  timestamptz not null default now()
);
alter table public.product_rates enable row level security;
revoke all on public.product_rates from anon;
drop policy if exists "admin" on public.product_rates;
create policy "admin" on public.product_rates for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ─────────────────────────── Change history ───────────────────────────
create table if not exists public.inventory_history (
  id           bigint generated always as identity primary key,
  product_id   uuid references public.products(id) on delete set null,
  product_name text,
  category     text,
  locations    text[],                -- locations whose stock or prices changed (null = shared details only)
  kind         text not null check (kind in ('created', 'edited', 'stock', 'deleted')),
  source       text not null,         -- create · import · edit · restock · defect · invoice · purchase · delete
  reason       text,
  changes      jsonb not null default '{}'::jsonb,
  actor_id     uuid default auth.uid(),
  actor_name   text,
  actor_email  text,
  created_at   timestamptz not null default now()
);
create index if not exists inventory_history_created_idx on public.inventory_history (created_at desc);
create index if not exists inventory_history_product_idx on public.inventory_history (product_id, created_at desc);
-- Append-only. The one allowed change: product_id becomes null when its product is deleted.
create or replace function private.inventory_history_guard()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and new.product_id is null
     and (to_jsonb(new) - 'product_id') = (to_jsonb(old) - 'product_id') then
    return new;
  end if;
  raise exception 'inventory_history rows cannot be changed or deleted';
end $$;
drop trigger if exists inventory_history_append_only on public.inventory_history;
create trigger inventory_history_append_only before update or delete on public.inventory_history
  for each row execute function private.inventory_history_guard();

-- Names of the locations this person is limited to; null = every location
create or replace function public.my_location_names()
returns text[] language sql stable security definer set search_path = public as $$
  select case
    when u.role in ('owner', 'admin') or u.allowed_location_ids is null or cardinality(u.allowed_location_ids) = 0 then null
    else coalesce((select array_agg(l.name order by l.name) from public.locations l where l.id = any (u.allowed_location_ids)), '{}')
  end
  from public.app_users u where u.id = auth.uid() and u.status = 'active';
$$;

alter table public.inventory_history enable row level security;
revoke all on public.inventory_history from anon;
revoke insert, update, delete on public.inventory_history from authenticated;
drop policy if exists "read" on public.inventory_history;
create policy "read" on public.inventory_history for select to authenticated
  using (((select public.has_perm('inventory_history')) or (select public.has_perm('inventory_edit')))
     and ((select public.my_location_names()) is null or locations is null
          or locations && (select public.my_location_names())));

-- ─────────────────────────── Snapshot & diff (internal) ───────────────────────────
-- A product as one JSON value, in the shape the history screen shows.
create or replace function private.inv_snapshot(p_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'name', p.name, 'description', p.description, 'unit', p.unit, 'category', c.name,
    'hsn_code', p.hsn_code, 'min_stock_level', p.min_stock_level, 'max_stock_level', p.max_stock_level,
    'barcode', d.barcode, 'sku', d.sku,
    'unit_price', trim_scale(d.unit_price), 'cost_price', trim_scale(d.cost_price),
    'current_stock', (select trim_scale(coalesce(sum(s.qty_good), 0)) from public.stock_levels s
                      join public.product_variants v on v.id = s.variant_id
                      where v.product_id = p.id and v.is_active),
    '_photos', to_jsonb(p.photo_urls),
    '_rate', r.rate,
    '_variants', coalesce((
      select jsonb_object_agg(v.id::text, jsonb_build_object(
        'v', v.attributes || jsonb_build_object(
               'unit_price', trim_scale(v.unit_price), 'cost_price', trim_scale(v.cost_price),
               'hsn_code', v.hsn_code, 'min_stock_level', v.min_stock_level),
        'stock', coalesce((select jsonb_object_agg(l.name, trim_scale(s.qty_good))
                           from public.stock_levels s join public.locations l on l.id = s.location_id
                           where s.variant_id = v.id and s.qty_good <> 0), '{}'::jsonb),
        'prices', coalesce((select jsonb_object_agg(l.name, jsonb_strip_nulls(jsonb_build_object(
                              'unit_price', trim_scale(lp.unit_price), 'cost_price', trim_scale(lp.cost_price),
                              'min_stock_level', lp.min_stock_level)))
                            from public.variant_location_prices lp join public.locations l on l.id = lp.location_id
                            where lp.variant_id = v.id), '{}'::jsonb)))
      from public.product_variants v where v.product_id = p.id and v.is_active), '{}'::jsonb))
  from public.products p
  left join public.product_categories c on c.id = p.category_id
  left join lateral (select * from public.product_variants v where v.product_id = p.id and v.is_active
                     order by v.sort_order, v.created_at limit 1) d on true
  left join public.product_rates r on r.product_id = p.id
  where p.id = p_id;
$$;

-- before/after → { fields, variants[], rate_changed, photos_changed }
create or replace function private.inv_diff(o jsonb, n jsonb)
returns jsonb language plpgsql immutable as $$
declare
  f jsonb := '{}'; vs jsonb := '[]'; res jsonb := '{}';
  k text; vid text; ov jsonb; nv jsonb; vf jsonb; st jsonb; pr jsonb; loc text; pf jsonb; a jsonb; b jsonb;
begin
  o := coalesce(o, '{}'); n := coalesce(n, '{}');
  foreach k in array array['name','description','unit','category','hsn_code','min_stock_level','max_stock_level',
                           'barcode','sku','unit_price','cost_price','current_stock'] loop
    a := nullif(o -> k, 'null'::jsonb); b := nullif(n -> k, 'null'::jsonb);
    if a is distinct from b then f := f || jsonb_build_object(k, jsonb_build_object('old', a, 'new', b)); end if;
  end loop;
  if f <> '{}' then res := res || jsonb_build_object('fields', f); end if;
  if nullif(o -> '_rate', 'null'::jsonb) is distinct from nullif(n -> '_rate', 'null'::jsonb) then
    res := res || '{"rate_changed": true}';
  end if;
  if coalesce(nullif(o -> '_photos', 'null'::jsonb), '[]') is distinct from coalesce(nullif(n -> '_photos', 'null'::jsonb), '[]') then
    res := res || '{"photos_changed": true}';
  end if;

  for vid in select x from jsonb_object_keys(coalesce(o -> '_variants', '{}')) x
             union select x from jsonb_object_keys(coalesce(n -> '_variants', '{}')) x loop
    ov := o -> '_variants' -> vid; nv := n -> '_variants' -> vid;
    if ov is null then
      vs := vs || jsonb_build_array(jsonb_build_object('id', vid, 'status', 'added', 'v', nv -> 'v', 'stock', nv -> 'stock'));
    elsif nv is null then
      vs := vs || jsonb_build_array(jsonb_build_object('id', vid, 'status', 'removed', 'v', ov -> 'v'));
    else
      vf := '{}'; st := '{}'; pr := '{}';
      for k in select x from jsonb_object_keys(ov -> 'v') x union select x from jsonb_object_keys(nv -> 'v') x loop
        a := nullif(ov -> 'v' -> k, 'null'::jsonb); b := nullif(nv -> 'v' -> k, 'null'::jsonb);
        if a is distinct from b then vf := vf || jsonb_build_object(k, jsonb_build_object('old', a, 'new', b)); end if;
      end loop;
      for loc in select x from jsonb_object_keys(ov -> 'stock') x union select x from jsonb_object_keys(nv -> 'stock') x loop
        a := coalesce(ov -> 'stock' -> loc, '0'); b := coalesce(nv -> 'stock' -> loc, '0');
        if a <> b then st := st || jsonb_build_object(loc, jsonb_build_object('old', a, 'new', b)); end if;
      end loop;
      for loc in select x from jsonb_object_keys(ov -> 'prices') x union select x from jsonb_object_keys(nv -> 'prices') x loop
        pf := '{}';
        foreach k in array array['unit_price','cost_price','min_stock_level'] loop
          a := ov -> 'prices' -> loc -> k; b := nv -> 'prices' -> loc -> k;
          if a is distinct from b then pf := pf || jsonb_build_object(k, jsonb_build_object('old', a, 'new', b)); end if;
        end loop;
        if pf <> '{}' then pr := pr || jsonb_build_object(loc, pf); end if;
      end loop;
      if vf <> '{}' or st <> '{}' or pr <> '{}' then
        vs := vs || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('id', vid, 'status', 'changed', 'v', nv -> 'v',
                 'fields', nullif(vf, '{}'), 'stock', nullif(st, '{}'), 'prices', nullif(pr, '{}'))));
      end if;
    end if;
  end loop;
  if vs <> '[]' then res := res || jsonb_build_object('variants', vs); end if;
  return res;
end $$;

-- Writes one history row. p_kind null = work it out (stock-only change → 'stock', else 'edited').
create or replace function private.inv_log(p_id uuid, o jsonb, n jsonb, p_kind text, p_source text,
                                           p_reason text, p_extra jsonb default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare c jsonb; v_locs text[]; v_kind text := p_kind; s jsonb := coalesce(n, o);
begin
  c := private.inv_diff(o, n) || coalesce(p_extra, '{}');
  if c = '{}' and p_kind is null then return; end if;
  select array_agg(distinct l order by l) into v_locs from (
    select jsonb_object_keys(coalesce(x -> 'stock', '{}')) l from jsonb_array_elements(coalesce(c -> 'variants', '[]')) x
    union select jsonb_object_keys(coalesce(x -> 'prices', '{}')) from jsonb_array_elements(coalesce(c -> 'variants', '[]')) x
  ) z;
  if p_extra ? 'defect' then
    v_locs := array(select distinct x from unnest(array[p_extra -> 'defect' ->> 'location'] || v_locs) x where x is not null order by x);
  end if;
  if v_kind is null then
    v_kind := case
      when coalesce(c -> 'fields', '{}') - 'current_stock' = '{}'
       and not (c ? 'rate_changed') and not (c ? 'photos_changed')
       and not exists (select 1 from jsonb_array_elements(coalesce(c -> 'variants', '[]')) x
                       where x ->> 'status' <> 'changed' or x ? 'fields' or x ? 'prices')
      then 'stock' else 'edited' end;
  end if;
  insert into public.inventory_history (product_id, product_name, category, locations, kind, source, reason, changes,
                                        actor_id, actor_name, actor_email)
  select p_id, s ->> 'name', s ->> 'category', v_locs, v_kind, p_source, p_reason, c,
         auth.uid(), u.full_name, u.email
  from (select 1) one left join public.app_users u on u.id = auth.uid();
end $$;

-- ─────────────────────────── Save a product ───────────────────────────
-- p = { id?, name, description, unit, category, hsn_code, tax_rate, photo_urls[], min_stock_level,
--       max_stock_level, barcode, sku, rate, show_in_store, note, source ('create'|'import'|'edit'),
--       variants: [{ id?, attributes{}, unit_price, cost_price, hsn_code, min_stock_level,
--                    stock_by_location {"Main": 5}, stock_base_by_location {"Main": 4}, stock_quantity,
--                    price_by_location {"Main": {unit_price…}} }] }
-- People limited to some locations may only change stock and prices at those locations.
create or replace function public.inventory_save_product(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare
  v_id      uuid := case when coalesce(p ->> 'id', '') ~* '^[0-9a-f-]{36}$' then (p ->> 'id')::uuid end;
  v_new     boolean := v_id is null;
  v_shared  boolean := public.my_location_names() is null;
  v_note    text := nullif(btrim(p ->> 'note'), '');
  v_source  text := coalesce(nullif(p ->> 'source', ''), case when (p ->> 'id') is null then 'create' else 'edit' end);
  v_before  jsonb;
  v_cat     uuid;
  v_var     jsonb;
  v_vid     uuid;
  v_keep    uuid[] := '{}';
  v_i       int := 0;
  v_loc     record;
  v_def_loc uuid;
  v_want    numeric;
  v_have    numeric;
  v_lp      jsonb;
  v_sbl     jsonb;
begin
  if not public.has_perm('inventory_edit') then raise exception 'You don''t have permission to edit inventory'; end if;
  if v_new and not v_shared then raise exception 'Only people with access to every location can add products'; end if;
  if v_shared and nullif(btrim(p ->> 'name'), '') is null then raise exception 'Product name is required'; end if;

  if not v_new then
    perform 1 from public.products where id = v_id and is_active for update;
    if not found then raise exception 'Product not found'; end if;
    v_before := private.inv_snapshot(v_id);
  end if;

  if v_shared then
    if nullif(btrim(p ->> 'category'), '') is not null then
      select id into v_cat from public.product_categories where lower(name) = lower(btrim(p ->> 'category'));
      if v_cat is null then
        insert into public.product_categories (name) values (regexp_replace(btrim(p ->> 'category'), '\s+', ' ', 'g'))
        returning id into v_cat;
      end if;
    end if;
    if v_new then
      insert into public.products (name, description, unit, hsn_code, tax_rate, photo_urls, category_id,
                                   min_stock_level, max_stock_level, show_in_store, last_edit_note, updated_by)
      values (btrim(p ->> 'name'), nullif(btrim(p ->> 'description'), ''), coalesce(nullif(p ->> 'unit', ''), 'piece'),
              nullif(btrim(p ->> 'hsn_code'), ''), coalesce(nullif(p ->> 'tax_rate', '')::numeric, 0),
              coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p -> 'photo_urls') = 'array' then p -> 'photo_urls' else '[]' end)), '{}'),
              v_cat, coalesce(nullif(p ->> 'min_stock_level', '')::int, 0), nullif(p ->> 'max_stock_level', '')::int,
              coalesce((p ->> 'show_in_store')::boolean, true), v_note, auth.uid())
      returning id into v_id;
    else
      update public.products set
        name = btrim(p ->> 'name'),
        description = nullif(btrim(p ->> 'description'), ''),
        unit = coalesce(nullif(p ->> 'unit', ''), 'piece'),
        hsn_code = nullif(btrim(p ->> 'hsn_code'), ''),
        tax_rate = coalesce(nullif(p ->> 'tax_rate', '')::numeric, tax_rate),
        photo_urls = coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(p -> 'photo_urls') = 'array' then p -> 'photo_urls' else '[]' end)), '{}'),
        category_id = v_cat,
        min_stock_level = coalesce(nullif(p ->> 'min_stock_level', '')::int, 0),
        max_stock_level = nullif(p ->> 'max_stock_level', '')::int,
        show_in_store = coalesce((p ->> 'show_in_store')::boolean, show_in_store),
        last_edit_note = v_note,
        updated_by = auth.uid()
      where id = v_id;
    end if;
    if public.is_admin() and p ? 'rate' then
      if nullif(p ->> 'rate', '') is null then
        delete from public.product_rates where product_id = v_id;
      else
        insert into public.product_rates (product_id, rate) values (v_id, (p ->> 'rate')::numeric)
        on conflict (product_id) do update set rate = excluded.rate, updated_at = now();
      end if;
    end if;
  else
    update public.products set last_edit_note = v_note, updated_by = auth.uid() where id = v_id;
  end if;

  select id into v_def_loc from public.locations where is_active order by is_default desc, sort_order, name limit 1;

  for v_var in select * from jsonb_array_elements(case when jsonb_typeof(p -> 'variants') = 'array' then p -> 'variants' else '[]' end) loop
    v_vid := null;
    if coalesce(v_var ->> 'id', '') ~* '^[0-9a-f-]{36}$' then
      select id into v_vid from public.product_variants where id = (v_var ->> 'id')::uuid and product_id = v_id;
    end if;
    if v_shared then
      if v_vid is null then
        insert into public.product_variants (product_id, attributes, unit_price, cost_price, hsn_code, min_stock_level, sort_order)
        values (v_id, case when jsonb_typeof(v_var -> 'attributes') = 'object' then v_var -> 'attributes' else '{}' end,
                coalesce(nullif(v_var ->> 'unit_price', '')::numeric, 0), nullif(v_var ->> 'cost_price', '')::numeric,
                nullif(btrim(v_var ->> 'hsn_code'), ''), coalesce(nullif(v_var ->> 'min_stock_level', '')::int, 0), v_i)
        returning id into v_vid;
      else
        update public.product_variants set
          attributes = case when jsonb_typeof(v_var -> 'attributes') = 'object' then v_var -> 'attributes' else '{}' end,
          unit_price = coalesce(nullif(v_var ->> 'unit_price', '')::numeric, 0),
          cost_price = nullif(v_var ->> 'cost_price', '')::numeric,
          hsn_code = nullif(btrim(v_var ->> 'hsn_code'), ''),
          min_stock_level = coalesce(nullif(v_var ->> 'min_stock_level', '')::int, 0),
          sort_order = v_i, is_active = true
        where id = v_vid;
      end if;
    elsif v_vid is null then
      continue;  -- limited staff can't add variants
    end if;
    v_keep := v_keep || v_vid;
    v_i := v_i + 1;

    v_sbl := case when jsonb_typeof(v_var -> 'stock_by_location') = 'object' then v_var -> 'stock_by_location' else '{}' end;
    for v_loc in select id, name from public.locations where is_active loop
      if not public.location_ok(v_loc.id) then continue; end if;

      -- price at this location (missing = use the normal price)
      v_lp := v_var -> 'price_by_location' -> v_loc.name;
      if v_lp is null or jsonb_typeof(v_lp) <> 'object'
         or (nullif(v_lp ->> 'unit_price', '') is null and nullif(v_lp ->> 'cost_price', '') is null
             and nullif(v_lp ->> 'min_stock_level', '') is null) then
        delete from public.variant_location_prices where variant_id = v_vid and location_id = v_loc.id;
      else
        insert into public.variant_location_prices (variant_id, location_id, unit_price, cost_price, min_stock_level)
        values (v_vid, v_loc.id, nullif(v_lp ->> 'unit_price', '')::numeric, nullif(v_lp ->> 'cost_price', '')::numeric,
                nullif(v_lp ->> 'min_stock_level', '')::int)
        on conflict (variant_id, location_id) do update
          set unit_price = excluded.unit_price, cost_price = excluded.cost_price, min_stock_level = excluded.min_stock_level;
      end if;

      -- stock at this location
      if v_sbl ? v_loc.name then
        v_want := coalesce(nullif(v_sbl ->> v_loc.name, '')::numeric, 0);
      elsif v_sbl = '{}' and v_var ? 'stock_quantity' and v_loc.id = v_def_loc then
        v_want := coalesce(nullif(v_var ->> 'stock_quantity', '')::numeric, 0);
      else
        continue;
      end if;
      -- stock_base_by_location = what the form showed when it opened. Only the difference the
      -- person typed is applied, so a sale made meanwhile isn't undone.
      if jsonb_typeof(v_var -> 'stock_base_by_location') = 'object' and (v_var -> 'stock_base_by_location') ? v_loc.name then
        v_have := coalesce(nullif(v_var -> 'stock_base_by_location' ->> v_loc.name, '')::numeric, 0);
      else
        select qty_good into v_have from public.stock_levels where variant_id = v_vid and location_id = v_loc.id for update;
        v_have := coalesce(v_have, 0);
      end if;
      if v_want <> v_have then
        insert into public.stock_movements (variant_id, location_id, reason, qty_good, note)
        values (v_vid, v_loc.id, case when v_new then 'opening' else 'adjustment' end::stock_reason, v_want - v_have,
                coalesce(v_note, case v_source when 'import' then 'CSV import' when 'create' then 'Opening stock' else 'Edited product' end));
      end if;
    end loop;
  end loop;

  if v_shared then
    if cardinality(v_keep) = 0 then raise exception 'A product needs at least one variant'; end if;
    update public.product_variants set is_active = false, is_default = false, barcode = null, sku = null
      where product_id = v_id and is_active and not (id = any (v_keep));
    update public.product_variants set is_default = false, barcode = null, sku = null
      where product_id = v_id and id <> v_keep[1] and (is_default or barcode is not null or sku is not null);
    update public.product_variants set is_default = true,
        barcode = nullif(btrim(p ->> 'barcode'), ''), sku = nullif(btrim(p ->> 'sku'), '')
      where id = v_keep[1];
  end if;

  perform private.inv_log(v_id, v_before, private.inv_snapshot(v_id),
                          case when v_new then 'created' end, v_source, v_note);
  return v_id;
end $$;

-- ─────────────────────────── Stock moves ───────────────────────────
-- p_action: restock (+ sellable) · to_defect (sellable → defect) · to_normal (defect → sellable)
--           write_off (− defect) · add (+ defect: arrived damaged)
create or replace function public.inventory_move_stock(p_variant uuid, p_location uuid, p_action text,
                                                       p_qty numeric, p_reason text default null)
returns void language plpgsql volatile security definer set search_path = public as $$
declare
  v_pid uuid; v_label text; v_loc text; v_good numeric; v_bad numeric; v_before jsonb;
  v_reason text := nullif(btrim(p_reason), '');
begin
  if not public.has_perm('inventory_edit') then raise exception 'You don''t have permission to change stock'; end if;
  if not public.location_ok(p_location) then raise exception 'You can''t change stock at this location'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be more than 0'; end if;
  if p_action not in ('restock', 'to_defect', 'to_normal', 'write_off', 'add') then raise exception 'Unknown action %', p_action; end if;

  select v.product_id, coalesce(v.label, 'Default') into v_pid, v_label
  from public.product_variants v join public.products p on p.id = v.product_id
  where v.id = p_variant and v.is_active and p.is_active;
  if v_pid is null then raise exception 'Product not found'; end if;
  select name into v_loc from public.locations where id = p_location and is_active;
  if v_loc is null then raise exception 'Location not found'; end if;

  perform 1 from public.products where id = v_pid for update;
  select coalesce(qty_good, 0), coalesce(qty_defect, 0) into v_good, v_bad
  from public.stock_levels where variant_id = p_variant and location_id = p_location;
  v_good := coalesce(v_good, 0); v_bad := coalesce(v_bad, 0);
  if p_action = 'to_defect' and p_qty > v_good then raise exception 'Only % sellable unit(s) here', trim_scale(v_good); end if;
  if p_action in ('to_normal', 'write_off') and p_qty > v_bad then raise exception 'Only % defect unit(s) here', trim_scale(v_bad); end if;

  v_before := private.inv_snapshot(v_pid);
  insert into public.stock_movements (variant_id, location_id, reason, qty_good, qty_defect, note)
  values (p_variant, p_location,
          case p_action when 'restock' then 'purchase' when 'to_defect' then 'to_defect' when 'to_normal' then 'from_defect'
                        when 'write_off' then 'write_off' else 'purchase' end::stock_reason,
          case p_action when 'restock' then p_qty when 'to_defect' then -p_qty when 'to_normal' then p_qty else 0 end,
          case p_action when 'to_defect' then p_qty when 'to_normal' then -p_qty when 'write_off' then -p_qty when 'add' then p_qty else 0 end,
          coalesce(v_reason, case p_action when 'restock' then 'Stock added' else 'Defect stock' end));
  if p_action = 'restock' then
    update public.products set last_edit_note = coalesce(v_reason, 'Added ' || trim_scale(p_qty) || ' unit(s) at ' || v_loc),
                               updated_by = auth.uid() where id = v_pid;
  end if;

  perform private.inv_log(v_pid, v_before, private.inv_snapshot(v_pid), 'stock',
    case when p_action = 'restock' then 'restock' else 'defect' end,
    coalesce(v_reason, case when p_action = 'restock' then 'Added ' || trim_scale(p_qty) || ' unit(s) at ' || v_loc end),
    case when p_action <> 'restock' then jsonb_build_object('defect', jsonb_build_object(
      'action', p_action, 'qty', trim_scale(p_qty), 'location', v_loc, 'variant_id', p_variant, 'variant_label', v_label)) end);
end $$;

-- ─────────────────────────── Delete ───────────────────────────
-- A product with stock history can't lose it, so it is archived instead (hidden everywhere).
create or replace function public.inventory_delete_product(p_id uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
declare v_before jsonb;
begin
  if not public.is_admin() then raise exception 'Only the owner or an admin can delete products'; end if;
  if public.my_location_names() is not null then raise exception 'Only people with access to every location can delete products'; end if;
  v_before := private.inv_snapshot(p_id);
  if v_before is null then raise exception 'Product not found'; end if;
  perform private.inv_log(p_id, v_before, null, 'deleted', 'delete', null, '{}'::jsonb);
  begin
    delete from public.products where id = p_id;
    return 'deleted';
  exception when others then
    update public.product_variants set is_active = false, barcode = null, sku = null where product_id = p_id;
    update public.products set is_active = false, show_in_store = false, updated_by = auth.uid() where id = p_id;
    return 'archived';
  end;
end $$;

-- ─────────────────────────── Business category ───────────────────────────
create or replace function public.inventory_set_business_type(p_key text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.has_perm('inventory_edit') then raise exception 'You don''t have permission to change this'; end if;
  if p_key is null or p_key !~ '^[a-z][a-z0-9_]{0,39}$' then raise exception 'Invalid business category'; end if;
  update public.company_settings set business_type = p_key, updated_by = auth.uid();
end $$;

-- ─────────────────────────── Who may call what ───────────────────────────
do $$ declare f text; begin
  foreach f in array array['my_location_names()', 'inventory_save_product(jsonb)',
                           'inventory_move_stock(uuid,uuid,text,numeric,text)', 'inventory_delete_product(uuid)',
                           'inventory_set_business_type(text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  revoke all on function private.inv_snapshot(uuid), private.inv_diff(jsonb, jsonb),
                         private.inv_log(uuid, jsonb, jsonb, text, text, text, jsonb) from public;
end $$;

notify pgrst, 'reload schema';
