// src/components/inventory/pricing.ts
// Prices live on each variant (the product-level price can be stale or 0), so every
// price shown on screen is derived from the variants, falling back to the product only
// when it has no variant prices.
import type { InventoryProduct } from "@/pages/Inventory";
import type { VariantRow } from "@/components/inventory/ProductFormDialog";

export const money = (n: number | null | undefined) => `₹${Number(n ?? 0).toLocaleString("en-IN")}`;

const range = (nums: number[], fmt: (n: number) => string): string | null => {
  if (nums.length === 0) return null;
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  return lo === hi ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`;
};

export interface PriceInfo {
  unit: string | null;   // e.g. "₹30,000" or "₹27,000 – ₹32,000"
  cost: string | null;
  margin: string | null; // e.g. "6.3%"
}

export function getPriceInfo(p: InventoryProduct, variants: VariantRow[]): PriceInfo {
  const vUnit = variants.map((v) => Number(v.unit_price) || 0).filter((n) => n > 0);
  const vCost = variants.map((v) => Number(v.cost_price) || 0).filter((n) => n > 0);
  const pUnit = Number(p.unit_price) || 0;
  const pCost = Number(p.cost_price) || 0;

  const units = vUnit.length ? vUnit : pUnit > 0 ? [pUnit] : [];
  const costs = vCost.length ? vCost : pCost > 0 ? [pCost] : [];

  const pairs: [number, number][] = variants.length
    ? variants.map((v) => [Number(v.unit_price) || 0, Number(v.cost_price) || 0])
    : [[pUnit, pCost]];
  const margins = pairs
    .filter(([u, c]) => u > 0 && c > 0)
    .map(([u, c]) => Math.round(((u - c) / u) * 1000) / 10);

  return {
    unit: range(units, money),
    cost: range(costs, money),
    margin: range(margins, (n) => `${n}%`),
  };
}