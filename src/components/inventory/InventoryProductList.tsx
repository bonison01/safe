// src/components/inventory/InventoryProductList.tsx
// Product list / grid for the Inventory page. Shows stock for the location being viewed,
// with a per-location breakdown and expandable variants.
import { useState } from "react";
import { AlertTriangle, Boxes, ChevronDown, History, MapPin, Pencil, PackagePlus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InventoryProduct } from "@/pages/Inventory";
import type { VariantRow } from "@/components/inventory/ProductFormDialog";
import { getPriceInfo, money } from "@/components/inventory/pricing";
import { summarizePrices } from "@/lib/locationPricing";

export type StockStatusKey = "in" | "low" | "out";

interface InventoryProductListProps {
  products: InventoryProduct[];        // already filtered
  totalProducts: number;               // before filtering (to pick the right empty state)
  isLoading: boolean;
  viewMode: "list" | "grid";
  viewLocation: string;                // "all" or a location name
  locations: string[];
  canEdit: boolean;
  canDelete: boolean;
  getProductStockAt: (p: InventoryProduct, loc: string) => number; // loc may be "all"
  getVariantQtyAt: (v: VariantRow, loc: string) => number;         // loc may be "all"
  getStatus: (p: InventoryProduct) => StockStatusKey;
  getVariants: (p: InventoryProduct) => VariantRow[];
  getVariantLabel: (v: VariantRow) => string;
  getPhoto: (p: InventoryProduct) => string | null;
  onOpen: (p: InventoryProduct) => void;
  onEdit: (p: InventoryProduct) => void;
  onAddStock: (p: InventoryProduct) => void;
  /** Opens the stock history of this one product (left undefined when the user can't see history) */
  onHistory?: (p: InventoryProduct) => void;
  onDelete: (id: string) => void;
  onAdd: () => void;
  onClearFilters: () => void;
  /** Defect (non-saleable) units of a product at a location ("all" = every location) */
  getDefectAt?: (p: InventoryProduct, loc: string) => number;
  /** Defect units of one variant (index = position in the variants list) */
  getVariantDefectAt?: (p: InventoryProduct, v: VariantRow, index: number, loc: string) => number;
  /** Price at the location on screen (prices can differ per location) */
  getVariantPrice?: (v: VariantRow, loc?: string) => { unit_price: number; cost_price: number; min_stock_level?: number; custom?: boolean };
}

const STATUS_META: Record<StockStatusKey, { label: string; dot: string; text: string; pill: string }> = {
  in: { label: "In stock", dot: "bg-emerald-500", text: "text-emerald-700", pill: "bg-emerald-50 text-emerald-700" },
  low: { label: "Low stock", dot: "bg-amber-500", text: "text-amber-700", pill: "bg-amber-50 text-amber-700" },
  out: { label: "Out of stock", dot: "bg-red-500", text: "text-red-700", pill: "bg-red-50 text-red-700" },
};


export function InventoryProductList(props: InventoryProductListProps) {
  const {
    products, totalProducts, isLoading, viewMode, viewLocation, locations,
    canEdit, canDelete, getProductStockAt, getVariantQtyAt, getStatus, getVariants, getVariantLabel,
    getPhoto, onOpen, onEdit, onAddStock, onHistory, onDelete, onAdd, onClearFilters,
    getDefectAt = () => 0, getVariantDefectAt = () => 0,
  } = props;

  // "+ 4 defect · 10 total" line shown under the sellable stock
  const DefectLine = ({ p, qty, className = "" }: { p: InventoryProduct; qty: number; className?: string }) => {
    const d = getDefectAt(p, viewLocation);
    if (d <= 0) return null;
    return (
      <p className={`flex flex-wrap items-center gap-x-1.5 text-xs ${className}`}>
        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">
          <AlertTriangle className="h-3 w-3" />{d} defect
        </span>
        <span className="text-[#132A20]/55">Total <b className="text-[#132A20]">{qty + d}</b> incl. defect</span>
      </p>
    );
  };

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (id: string) =>
    setExpanded((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });

  const singleLocation = viewLocation !== "all";
  // Prices for the location on screen ("all" = range across the locations this person can see)
  const priceInfo = (p: InventoryProduct) => {
    if (!props.getVariantPrice || locations.length === 0) return getPriceInfo(p, getVariants(p));
    const locs = viewLocation === "all" ? locations : [viewLocation];
    return summarizePrices(p, getVariants(p), locs, (v, l) => props.getVariantPrice!(v, l ?? undefined));
  };

  // Chips showing where else this product is stocked
  const LocationChips = ({ p }: { p: InventoryProduct }) => {
    if (locations.length === 0) return null;
    const rows = locations
      .filter((l) => !singleLocation || l !== viewLocation)
      .map((l) => ({ l, q: getProductStockAt(p, l) }))
      .filter((r) => (singleLocation ? r.q > 0 : true));
    if (rows.length === 0) return null;
    return (
      <span className="mt-1 flex flex-wrap items-center gap-1">
        {singleLocation && <span className="text-[11px] text-[#132A20]/45">Also at</span>}
        {rows.map(({ l, q }) => (
          <span key={l} className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] ${q > 0 ? "bg-black/[0.05] text-[#132A20]/75" : "bg-black/[0.03] text-[#132A20]/35"}`}>
            <MapPin className="h-2.5 w-2.5" />{l} <b className="font-semibold">{q}</b>
          </span>
        ))}
      </span>
    );
  };

  const Thumb = ({ p, className }: { p: InventoryProduct; className: string }) => {
    const photo = getPhoto(p);
    return photo ? (
      <img src={photo} alt={p.name} loading="lazy" className={`${className} object-cover`} />
    ) : (
      <span className={`${className} flex items-center justify-center bg-[#FAF8F3] text-base font-semibold text-[#173B2E]/50`}>
        {p.name.trim().charAt(0).toUpperCase() || "?"}
      </span>
    );
  };

  const Actions = ({ p }: { p: InventoryProduct }) => (
    <span className="flex items-center justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
      {canEdit && (
        <button type="button" onClick={() => onAddStock(p)} aria-label={`Add stock to ${p.name}`} title="Add stock"
          className="rounded-lg p-2 text-[#132A20]/50 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50">
          <PackagePlus className="h-4 w-4" />
        </button>
      )}
      {onHistory && (
        <button type="button" onClick={() => onHistory(p)} aria-label={`Stock history of ${p.name}`} title="Stock history"
          className="rounded-lg p-2 text-[#132A20]/50 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50">
          <History className="h-4 w-4" />
        </button>
      )}
      {canEdit && (
        <button type="button" onClick={() => onEdit(p)} aria-label={`Edit ${p.name}`}
          className="rounded-lg p-2 text-[#132A20]/50 hover:bg-black/5 hover:text-[#173B2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">
          <Pencil className="h-4 w-4" />
        </button>
      )}
      {canDelete && (
        <button type="button" onClick={() => onDelete(p.id)} aria-label={`Delete ${p.name}`}
          className="rounded-lg p-2 text-[#132A20]/50 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </span>
  );

  // ── Loading ──
  if (isLoading) {
    return (
      <div className="space-y-px overflow-hidden rounded-2xl border border-black/10 bg-white" aria-busy="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-4">
            <div className="h-11 w-11 animate-pulse rounded-lg bg-black/[0.06]" />
            <div className="flex-1 space-y-2"><div className="h-3 w-1/3 animate-pulse rounded bg-black/[0.06]" /><div className="h-3 w-1/5 animate-pulse rounded bg-black/[0.04]" /></div>
            <div className="h-6 w-16 animate-pulse rounded bg-black/[0.05]" />
          </div>
        ))}
      </div>
    );
  }

  // ── Empty states ──
  if (products.length === 0) {
    const nothingAtAll = totalProducts === 0;
    return (
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-black/15 bg-white px-6 py-14 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF8F3] text-[#173B2E]"><Boxes className="h-6 w-6" /></span>
        <p className="mt-3 text-base font-semibold text-[#132A20]">{nothingAtAll ? "No products yet" : "No products match"}</p>
        <p className="mt-1 max-w-sm text-sm text-[#132A20]/55">
          {nothingAtAll
            ? "Add your first product, or import a CSV to bring in your catalog."
            : singleLocation
              ? `Nothing matches these filters at ${viewLocation}. Try another location or clear the filters.`
              : "Try a different search or clear the filters."}
        </p>
        <div className="mt-4 flex gap-2">
          {nothingAtAll
            ? canEdit && <Button onClick={onAdd} className="bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]"><Plus className="mr-1.5 h-4 w-4" />Add product</Button>
            : <Button variant="outline" onClick={onClearFilters}>Clear filters</Button>}
        </div>
      </div>
    );
  }

  // ── Grid ──
  if (viewMode === "grid") {
    return (
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
        {products.map((p) => {
          const qty = getProductStockAt(p, viewLocation);
          const st = STATUS_META[getStatus(p)];
          return (
            <article key={p.id} onClick={() => onOpen(p)} className="flex cursor-pointer flex-col overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm transition-shadow hover:shadow-md">
              <div className="aspect-[4/3] w-full overflow-hidden bg-[#FAF8F3]"><Thumb p={p} className="h-full w-full text-4xl" /></div>
              <div className="flex flex-1 flex-col p-3">
                <h3 className="text-sm font-semibold text-[#132A20]"><button type="button" onClick={(e) => { e.stopPropagation(); onOpen(p); }} title={p.name} className="block max-w-full truncate text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">{p.name}</button></h3>
                <p className="truncate text-xs text-[#132A20]/50">{p.category || "Uncategorised"}</p>
                <p className="mt-1.5 text-base font-bold text-[#132A20]">{priceInfo(p).unit ?? "—"}</p>
                {canEdit && priceInfo(p).cost && <p className="text-[11px] text-[#132A20]/45">Cost {priceInfo(p).cost}</p>}
                <div className="mt-2 flex items-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                  <span className="text-sm font-semibold text-[#132A20]">{qty}</span>
                  <span className={`text-xs ${st.text}`}>{st.label}</span>
                </div>
                <DefectLine p={p} qty={qty} className="mt-1" />
                <LocationChips p={p} />
                {(canEdit || canDelete || onHistory) && <div className="mt-auto pt-2"><Actions p={p} /></div>}
              </div>
            </article>
          );
        })}
      </div>
    );
  }

  // ── List ──
  const cols = "md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,1.7fr)_140px_120px]";
  return (
    <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm">
      <div className={`hidden gap-3 border-b border-black/5 bg-[#FAF8F3] px-4 py-2 text-xs font-medium text-[#132A20]/55 md:grid ${cols}`}>
        <span>Product</span>
        <span>Category</span>
        <span>{singleLocation ? `Stock at ${viewLocation}` : locations.length > 0 ? "Stock (all locations)" : "Stock"}</span>
        <span>Price</span>
        <span />
      </div>
      <ul className="divide-y divide-black/5">
        {products.map((p) => {
          const qty = getProductStockAt(p, viewLocation);
          const st = STATUS_META[getStatus(p)];
          const variants = getVariants(p);
          const open = expanded.has(p.id);
          return (
            <li key={p.id}>
              <div onClick={() => onOpen(p)} className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-[#FAF8F3]/70 ${cols}`}>
                {/* Product */}
                <div className="flex min-w-0 items-center gap-3">
                  <Thumb p={p} className="h-11 w-11 shrink-0 rounded-lg" />
                  <div className="min-w-0">
                    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(p); }} title={p.name} className="block max-w-full truncate text-left text-sm font-semibold text-[#132A20] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">{p.name}</button>
                    <p className="truncate text-xs text-[#132A20]/50">
                      {p.sku ? `${p.sku} · ` : ""}<span className="md:hidden">{p.category || "Uncategorised"} · {priceInfo(p).unit ?? "—"}</span>
                      <span className="hidden md:inline">{p.sku ? "" : p.unit}</span>
                    </p>
                    {variants.length > 0 && (
                      <button type="button" onClick={(e) => { e.stopPropagation(); toggle(p.id); }} aria-expanded={open}
                        className="mt-0.5 inline-flex items-center gap-0.5 text-xs font-medium text-[#173B2E] hover:underline">
                        {variants.length} variant{variants.length === 1 ? "" : "s"}
                        <ChevronDown className={`h-3 w-3 transition-transform ${open ? "rotate-180" : ""}`} />
                      </button>
                    )}
                    {p.last_edit_note && (
                      <p className="mt-0.5 hidden truncate text-[11px] italic text-[#132A20]/40 lg:block" title={p.last_edit_note}>Last edit: {p.last_edit_note}</p>
                    )}
                  </div>
                </div>

                {/* Category (desktop) */}
                <p className="hidden truncate text-sm text-[#132A20]/70 md:block">{p.category || "—"}</p>

                {/* Stock */}
                <div className="min-w-0 text-right md:text-left">
                  <p className="flex items-center justify-end gap-2 md:justify-start">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                    <span className="text-base font-bold leading-none text-[#132A20]">{qty}</span>
                    <span className="text-xs text-[#132A20]/45">{p.unit}</span>
                  </p>
                  <p className={`mt-0.5 text-xs ${st.text}`}>{st.label}</p>
                  <DefectLine p={p} qty={qty} className="mt-1 justify-end md:justify-start" />
                  <span className="hidden md:block"><LocationChips p={p} /></span>
                </div>

                {/* Price (desktop) */}
                <div className="hidden min-w-0 md:block">
                  <p className="truncate text-sm font-semibold text-[#132A20]">{priceInfo(p).unit ?? "—"}</p>
                  {canEdit && priceInfo(p).cost && <p className="truncate text-[11px] text-[#132A20]/45">Cost {priceInfo(p).cost}</p>}
                </div>

                {/* Actions */}
                <div className="col-span-2 flex items-center justify-between gap-2 md:col-span-1 md:justify-end">
                  <span className="md:hidden"><LocationChips p={p} /></span>
                  <Actions p={p} />
                </div>
              </div>

              {/* Variants */}
              {open && variants.length > 0 && (
                <ul className="space-y-1.5 border-t border-black/5 bg-[#FAF8F3]/60 px-4 py-3 md:pl-[76px]">
                  {variants.map((v, i) => {
                    const vq = getVariantQtyAt(v, viewLocation);
                    const vd = getVariantDefectAt(p, v, i, viewLocation);
                    return (
                      <li key={v.id ?? i} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-white px-3 py-2 text-sm ring-1 ring-black/5">
                        <span className="min-w-[8rem] flex-1 font-medium text-[#132A20]">{getVariantLabel(v)}</span>
                        <span className="text-[#132A20]">
                          <b>{vq}</b> <span className="text-xs text-[#132A20]/50">{singleLocation ? `at ${viewLocation}` : "sellable"}</span>
                        </span>
                        {vd > 0 && (
                          <span className="text-xs">
                            <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">{vd} defect</span>
                            <span className="ml-1.5 text-[#132A20]/55">= {vq + vd} total</span>
                          </span>
                        )}
                        {locations.length > 0 && (
                          <span className="flex flex-wrap gap-1">
                            {locations.filter((l) => !singleLocation || l !== viewLocation).map((l) => (
                              <span key={l} className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[11px] text-[#132A20]/70">{l} <b>{getVariantQtyAt(v, l)}</b></span>
                            ))}
                          </span>
                        )}
                        {(() => {
                          const fallback = { unit_price: Number(v.unit_price) || 0, cost_price: Number(v.cost_price) || 0, custom: false };
                          const at = (l?: string) => (props.getVariantPrice ? props.getVariantPrice(v, l) : fallback);
                          // "All locations": show each location's price when they differ
                          if (viewLocation === "all" && locations.length > 1) {
                            const per = locations.map((l) => ({ l, p: at(l) }));
                            const same = per.every((x) => x.p.unit_price === per[0].p.unit_price);
                            if (!same) {
                              return (
                                <span className="flex flex-wrap gap-1">
                                  {per.map(({ l, p }) => (
                                    <span key={l} className="rounded-md bg-[#F2C14E]/20 px-1.5 py-0.5 text-[11px] text-[#132A20]/80">
                                      {l} <b>{money(p.unit_price)}</b>
                                    </span>
                                  ))}
                                </span>
                              );
                            }
                            return <span className="text-xs text-[#132A20]/60">{money(per[0].p.unit_price)}{canEdit && per[0].p.cost_price > 0 ? ` · cost ${money(per[0].p.cost_price)}` : ""}</span>;
                          }
                          const pr = at();
                          return (
                            <span className="text-xs text-[#132A20]/60">
                              {money(pr.unit_price)}
                              {viewLocation !== "all" && <span className="ml-1 text-[10px] text-[#132A20]/45">at {viewLocation}</span>}
                              {canEdit && pr.cost_price > 0 ? ` · cost ${money(pr.cost_price)}` : ""}
                            </span>
                          );
                        })()}
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}