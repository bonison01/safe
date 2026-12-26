-- supabase/migrations/20261120_unique_product_barcodes.sql
-- Every product of a company gets its own barcode (no two products share one).

-- 1) Blank barcodes become NULL (NULL = "no barcode yet", allowed on many products)
update public.inventory_products
set barcode = null
where barcode is not null and btrim(barcode) = '';

-- 2) Remove spaces a scanner/paste may have added
update public.inventory_products
set barcode = regexp_replace(barcode, '\s+', '', 'g')
where barcode ~ '\s';

-- 3) Products that already share a barcode keep it on the oldest one; the others are cleared
--    (create new ones afterwards with "Create missing barcodes" in Inventory)
with ranked as (
  select id,
         row_number() over (partition by user_id, lower(barcode) order by created_at, id) as rn
  from public.inventory_products
  where barcode is not null
)
update public.inventory_products p
set barcode = null
from ranked r
where p.id = r.id and r.rn > 1;

-- 4) The rule itself: one barcode per product within a company (not case-sensitive)
create unique index if not exists inventory_products_owner_barcode_uniq
  on public.inventory_products (user_id, lower(barcode))
  where barcode is not null;