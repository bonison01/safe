// 📁 safesight/src/lib/inventoryData.ts
// Reads inventory from the database tables and shapes it the way the Inventory screens use it:
// one product with its variants, stock and prices keyed by location NAME.
//
//   products → product_variants → stock_levels (qty per location) + variant_location_prices
//
// Writes go through database functions (supabase/schema/10_inventory.sql), which also record
// every stock change in stock_movements and a readable entry in inventory_history.
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import type { LocationPrice } from "@/lib/locationPricing";

type Location = Pick<Tables<"locations">, "id" | "name">;

/** A product as the Inventory screens use it. */
export interface InventoryProduct {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  unit_price: number;
  cost_price: number | null;
  /** Internal rate: owner and admins only (null for everyone else) */
  rate?: number | null;
  current_stock: number;
  min_stock_level: number;
  max_stock_level: number | null;
  unit: string;
  category: string | null;
  barcode: string | null;
  hsn_code?: string | null;
  is_active: boolean;
  show_in_store?: boolean;
  created_at: string;
  updated_at: string;
  /** JSON text of VariantRow[] (kept as text so older screens keep working) */
  variants?: string;
  /** JSON text of photo URLs */
  photo_url?: string | null;
  last_edit_note?: string | null;
  last_edited_by?: string | null;
  last_edited_at?: string | null;
  /** The variant that carries the product's barcode and SKU */
  default_variant_id?: string | null;
}

/** Fields of a variant row that are not variant attributes (size, colour…) */
export const VARIANT_SYSTEM_KEYS = new Set([
  "id", "stock_quantity", "unit_price", "cost_price", "hsn_code", "min_stock_level",
  "stock_by_location", "price_by_location", "stock_base_by_location", "label", "sku", "barcode",
]);

export interface DefectRow {
  id: string;
  product_id: string;
  variant_id: string;
  location: string;
  quantity: number;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

/** Supabase returns at most 1000 rows per request; this reads every page. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/** Loads every active product with its variants, stock, prices and defect stock. */
export async function loadInventory(locations: Location[], isAdmin: boolean) {
  const locName = new Map(locations.map((l) => [l.id, l.name]));

  const [products, variants, levels, prices, rates] = await Promise.all([
    fetchAll<any>((a, b) => supabase.from("products").select("*, product_categories(name)").eq("is_active", true).order("name").range(a, b)),
    fetchAll<Tables<"product_variants">>((a, b) => supabase.from("product_variants").select("*").eq("is_active", true).order("sort_order").order("created_at").range(a, b)),
    fetchAll<Tables<"stock_levels">>((a, b) => supabase.from("stock_levels").select("*").range(a, b)),
    fetchAll<Tables<"variant_location_prices">>((a, b) => supabase.from("variant_location_prices").select("*").range(a, b)),
    isAdmin
      ? fetchAll<Tables<"product_rates">>((a, b) => supabase.from("product_rates").select("*").range(a, b))
      : Promise.resolve([] as Tables<"product_rates">[]),
  ]);

  const stockBy = new Map<string, Record<string, number>>();
  const defects: DefectRow[] = [];
  const variantProduct = new Map(variants.map((v) => [v.id, v.product_id]));
  levels.forEach((s) => {
    const name = locName.get(s.location_id);
    if (!name) return;
    const m = stockBy.get(s.variant_id) ?? {};
    m[name] = num(s.qty_good);
    stockBy.set(s.variant_id, m);
    const pid = variantProduct.get(s.variant_id);
    if (pid && num(s.qty_defect) > 0) {
      defects.push({ id: `${s.variant_id}|${s.location_id}`, product_id: pid, variant_id: s.variant_id, location: name, quantity: num(s.qty_defect) });
    }
  });

  const priceBy = new Map<string, Record<string, LocationPrice>>();
  prices.forEach((p) => {
    const name = locName.get(p.location_id);
    if (!name) return;
    const o: LocationPrice = {};
    if (p.unit_price !== null) o.unit_price = num(p.unit_price);
    if (p.cost_price !== null) o.cost_price = num(p.cost_price);
    if (p.min_stock_level !== null) o.min_stock_level = num(p.min_stock_level);
    const m = priceBy.get(p.variant_id) ?? {};
    m[name] = o;
    priceBy.set(p.variant_id, m);
  });

  const rateBy = new Map(rates.map((r) => [r.product_id, num(r.rate)]));
  const variantsBy = new Map<string, Tables<"product_variants">[]>();
  variants.forEach((v) => { const l = variantsBy.get(v.product_id) ?? []; l.push(v); variantsBy.set(v.product_id, l); });

  const list: InventoryProduct[] = products.map((p) => {
    const vs = variantsBy.get(p.id) ?? [];
    const rows = vs.map((v) => {
      const stock = { ...(stockBy.get(v.id) ?? {}) };
      locations.forEach((l) => { if (stock[l.name] === undefined) stock[l.name] = 0; });
      return {
        ...((v.attributes && typeof v.attributes === "object" && !Array.isArray(v.attributes)) ? v.attributes as Record<string, unknown> : {}),
        id: v.id,
        unit_price: num(v.unit_price),
        cost_price: num(v.cost_price),
        hsn_code: v.hsn_code ?? "",
        min_stock_level: num(v.min_stock_level),
        stock_by_location: stock,
        stock_base_by_location: { ...stock },
        stock_quantity: Object.values(stock).reduce((s, q) => s + q, 0),
        ...(priceBy.has(v.id) ? { price_by_location: priceBy.get(v.id) } : {}),
      };
    });
    const first = vs.find((v) => v.is_default) ?? vs[0];
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      sku: first?.sku ?? null,
      barcode: first?.barcode ?? null,
      unit_price: num(first?.unit_price),
      cost_price: first?.cost_price === null || first?.cost_price === undefined ? null : num(first.cost_price),
      rate: rateBy.get(p.id) ?? null,
      current_stock: rows.reduce((s, r) => s + r.stock_quantity, 0),
      min_stock_level: num(p.min_stock_level),
      max_stock_level: p.max_stock_level ?? null,
      unit: p.unit,
      category: p.product_categories?.name ?? null,
      hsn_code: p.hsn_code,
      is_active: p.is_active,
      show_in_store: p.show_in_store,
      created_at: p.created_at,
      updated_at: p.updated_at,
      variants: JSON.stringify(rows),
      photo_url: p.photo_urls?.length ? JSON.stringify(p.photo_urls) : null,
      last_edit_note: p.last_edit_note,
      last_edited_by: p.updated_by,
      last_edited_at: p.updated_at,
      default_variant_id: first?.id ?? null,
    };
  });

  return { products: list, defects };
}

/** Splits a form variant into what the database stores. */
function variantPayload(v: Record<string, any>, index: number, keepIds: boolean) {
  const attributes: Record<string, unknown> = {};
  Object.entries(v).forEach(([k, val]) => {
    if (VARIANT_SYSTEM_KEYS.has(k) || val === undefined || val === null) return;
    if (typeof val === "string" && val.trim() === "") return;
    attributes[k] = typeof val === "string" ? val.trim() : val;
  });
  const isDbId = typeof v.id === "string" && /^[0-9a-f-]{36}$/i.test(v.id);
  return {
    ...(keepIds && isDbId ? { id: v.id } : {}),
    attributes,
    unit_price: num(v.unit_price),
    cost_price: v.cost_price === "" || v.cost_price === null || v.cost_price === undefined || num(v.cost_price) === 0 ? null : num(v.cost_price),
    hsn_code: v.hsn_code || null,
    min_stock_level: num(v.min_stock_level),
    sort_order: index,
    ...(v.stock_by_location && Object.keys(v.stock_by_location).length ? { stock_by_location: v.stock_by_location } : { stock_quantity: num(v.stock_quantity) }),
    ...(keepIds && isDbId && v.stock_base_by_location ? { stock_base_by_location: v.stock_base_by_location } : {}),
    price_by_location: v.price_by_location ?? {},
  };
}

export interface SaveProductInput {
  id?: string | null;
  name: string;
  description?: string | null;
  unit?: string;
  category?: string | null;
  hsn_code?: string | null;
  photo_urls?: string[];
  min_stock_level?: number;
  max_stock_level?: number | null;
  barcode?: string | null;
  sku?: string | null;
  /** Only sent by admins; leave undefined to keep the saved rate */
  rate?: number | null;
  note?: string | null;
  source?: "create" | "import" | "edit";
  variants: Record<string, any>[];
}

/** Adds (no id) or updates a product with its variants, location prices and stock. Returns its id. */
export async function saveProduct(input: SaveProductInput): Promise<string> {
  const payload: Record<string, unknown> = {
    id: input.id ?? null,
    name: input.name.trim(),
    description: input.description ?? null,
    unit: input.unit || "piece",
    category: input.category ?? null,
    hsn_code: input.hsn_code ?? null,
    photo_urls: input.photo_urls ?? [],
    min_stock_level: input.min_stock_level ?? 0,
    max_stock_level: input.max_stock_level || null,
    barcode: input.barcode || null,
    sku: input.sku || null,
    note: input.note ?? null,
    source: input.source ?? (input.id ? "edit" : "create"),
    variants: input.variants.map((v, i) => variantPayload(v, i, !!input.id)),
  };
  if (input.rate !== undefined) payload.rate = input.rate;
  const { data, error } = await supabase.rpc("inventory_save_product", { p: payload });
  if (error) throw error;
  return data as string;
}

export type StockAction = "restock" | "to_defect" | "to_normal" | "write_off" | "add";

/** Adds stock, or moves units between sellable and defect stock, at one location. */
export async function moveStock(variantId: string, locationId: string, action: StockAction, qty: number, reason?: string | null) {
  const { error } = await supabase.rpc("inventory_move_stock", {
    p_variant: variantId, p_location: locationId, p_action: action, p_qty: qty, p_reason: reason ?? null,
  });
  if (error) throw error;
}

/** Deletes a product. One with stock history is archived instead. */
export async function deleteProduct(id: string): Promise<"deleted" | "archived"> {
  const { data, error } = await supabase.rpc("inventory_delete_product", { p_id: id });
  if (error) throw error;
  return data as "deleted" | "archived";
}

/** Friendly text for a database error from the inventory functions. */
export function inventoryErrorText(e: any): string {
  const msg = `${e?.message ?? ""} ${e?.details ?? ""}`;
  if (e?.code === "23505" && /barcode/i.test(msg)) return "This barcode is already used by another product. Use a different one, or leave it empty to create one.";
  if (e?.code === "23505" && /sku/i.test(msg)) return "This SKU is already used by another product.";
  return e?.message || "Something went wrong. Please try again.";
}
