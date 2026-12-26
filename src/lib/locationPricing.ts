// src/lib/locationPricing.ts
// Prices can differ per location. Each variant may hold:
//   price_by_location: { "Imphal": { unit_price: 549, cost_price: 400, min_stock_level: 3 } }
// Anything not set for a location falls back to the variant's normal price.

export type PriceField = "unit_price" | "cost_price" | "min_stock_level";
export const PRICE_FIELDS: PriceField[] = ["unit_price", "cost_price", "min_stock_level"];
export type LocationPrice = Partial<Record<PriceField, number>>;

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};

/** Price, cost and min stock of a variant at a location ("all"/null = the normal price). */
export function priceAt(variant: any, location?: string | null) {
  const o: LocationPrice | undefined =
    location && location !== "all" ? variant?.price_by_location?.[location] : undefined;
  const base = {
    unit_price: n(variant?.unit_price) ?? 0,
    cost_price: n(variant?.cost_price) ?? 0,
    min_stock_level: n(variant?.min_stock_level) ?? 0,
  };
  return {
    unit_price: n(o?.unit_price) ?? base.unit_price,
    cost_price: n(o?.cost_price) ?? base.cost_price,
    min_stock_level: n(o?.min_stock_level) ?? base.min_stock_level,
    /** true when this location has its own selling price */
    custom: n(o?.unit_price) !== null,
  };
}

/** Does any location have its own price for this variant? */
export const hasLocationPrices = (variant: any) =>
  !!variant?.price_by_location && Object.values(variant.price_by_location as Record<string, LocationPrice>)
    .some((o) => o && Object.values(o).some((v) => n(v) !== null));

/** Removes empty entries so the saved JSON stays tidy. */
export function cleanLocationPrices(map: Record<string, LocationPrice> | undefined) {
  if (!map) return undefined;
  const out: Record<string, LocationPrice> = {};
  Object.entries(map).forEach(([loc, o]) => {
    const kept: LocationPrice = {};
    PRICE_FIELDS.forEach((f) => { const v = n(o?.[f]); if (v !== null) kept[f] = v; });
    if (Object.keys(kept).length) out[loc] = kept;
  });
  return Object.keys(out).length ? out : undefined;
}

const inr = (x: number) => `₹${(Math.round(x * 100) / 100).toLocaleString("en-IN")}`;
const span = (xs: number[]) => {
  if (xs.length === 0) return null;
  const lo = Math.min(...xs), hi = Math.max(...xs);
  return lo === hi ? inr(lo) : `${inr(lo)} – ${inr(hi)}`;
};

/**
 * Price / cost / margin text for a product at one or more locations.
 * One location → that location's prices; several ("all") → the range across them.
 */
export function summarizePrices(
  product: { unit_price?: number | null; cost_price?: number | null },
  variants: any[],
  locations: (string | null)[],
  getPrice: (v: any, loc: string | null) => { unit_price: number; cost_price: number } = (v, l) => priceAt(v, l),
) {
  const locs = locations.length ? locations : [null];
  const pts = variants.length
    ? variants.flatMap((v) => locs.map((l) => getPrice(v, l)))
    : [{ unit_price: Number(product.unit_price) || 0, cost_price: Number(product.cost_price) || 0 }];
  const units = pts.map((x) => x.unit_price).filter((x) => x > 0);
  const costs = pts.map((x) => x.cost_price).filter((x) => x > 0);
  const margins = pts.filter((x) => x.unit_price > 0 && x.cost_price > 0).map((x) => x.unit_price - x.cost_price);
  let margin: string | null = null;
  if (margins.length) {
    const one = pts.filter((x) => x.unit_price > 0 && x.cost_price > 0);
    const pct = one.length && new Set(one.map((x) => x.unit_price)).size === 1 && new Set(one.map((x) => x.cost_price)).size === 1
      ? ` (${Math.round(((one[0].unit_price - one[0].cost_price) / one[0].unit_price) * 100)}%)` : "";
    margin = `${span(margins)}${pct}`;
  }
  return { unit: span(units), cost: span(costs), margin };
}