// src/components/inventory/ProductListPanel.tsx
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Edit, Trash2, Package, Store, LayoutGrid, List, MapPin,
  ChevronRight, Tag, Layers,
} from "lucide-react";
import type { InventoryProduct } from "@/pages/Inventory";
import type { VariantRow, BusinessTypeConfig } from "./ProductFormDialog";

// ── Local pure helpers (mirror the ones in Inventory.tsx / ProductFormDialog.tsx) ──

function parseVariants(product: InventoryProduct): VariantRow[] {
  try { return product.variants ? JSON.parse(product.variants) : []; } catch { return []; }
}

function parsePhotoUrls(product: InventoryProduct): string[] {
  const raw = product.photo_url;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return [raw];
  } catch {
    return [raw];
  }
}

interface ProductListPanelProps {
  filteredProducts: InventoryProduct[];
  isLoading: boolean;
  viewMode: "list" | "grid";
  onSwitchViewMode: (mode: "list" | "grid") => void;
  isAdmin: boolean;
  canDelete: boolean;
  onEdit: (product: InventoryProduct) => void;
  onDelete: (id: string) => void;
  effectiveConfig: BusinessTypeConfig;
  storeLocations: string[];
  locationFilter: string;
  showShareStore: boolean;
  onCopyStoreLink: () => void;
}

export function ProductListPanel({
  filteredProducts, isLoading, viewMode, onSwitchViewMode, isAdmin, canDelete,
  onEdit, onDelete, effectiveConfig, storeLocations, locationFilter,
  showShareStore, onCopyStoreLink,
}: ProductListPanelProps) {
  const [viewProduct, setViewProduct] = useState<InventoryProduct | null>(null);

  const getVariantStockTotal = (variant: VariantRow): number => {
    if (storeLocations.length > 0 && variant.stock_by_location && Object.keys(variant.stock_by_location).length > 0) {
      return Object.values(variant.stock_by_location).reduce((s, q) => s + (Number(q) || 0), 0);
    }
    return variant.stock_quantity || 0;
  };

  const getVariantLabel = (variant: VariantRow) =>
    effectiveConfig.variantFields.map((f) => variant[f.key]).filter(Boolean).slice(0, 3).join(" / ") || "Default";

  const getStockStatus = (product: InventoryProduct) => {
    const total = parseVariants(product).reduce((s, v) => s + getVariantStockTotal(v), 0) || product.current_stock;
    if (total === 0) return { status: "Out of Stock" as const };
    if (total <= product.min_stock_level) return { status: "Low Stock" as const };
    return { status: "In Stock" as const };
  };

  const getProductStockAtLocation = (product: InventoryProduct, location: string): number => {
    const pv = parseVariants(product);
    return pv.reduce((s, v) => s + (Number(v.stock_by_location?.[location] ?? 0)), 0);
  };

  // ── Grid card component ────────────────────────────────
  const ProductGridCard = ({ product }: { product: InventoryProduct }) => {
    const ss = getStockStatus(product);
    const pv = parseVariants(product);
    const photos = parsePhotoUrls(product);
    const totalQty = pv.length > 0
      ? pv.reduce((s, v) => s + getVariantStockTotal(v), 0)
      : product.current_stock;

    const prices = pv.length > 0 ? pv.map((v) => v.unit_price) : [product.unit_price];
    const minPrice = Math.min(...prices);
    const maxPrice = Math.max(...prices);

    const isOut = ss.status === "Out of Stock";
    const isLow = ss.status === "Low Stock";
    const statusDot = isOut ? "bg-red-500" : isLow ? "bg-amber-400" : "bg-emerald-500";
    const statusText = isOut ? "text-red-600" : isLow ? "text-amber-700" : "text-emerald-700";
    const statusBg = isOut ? "bg-red-50 border-red-200" : isLow ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-200";

    // If a location is active, show that location's stock
    const locQty = locationFilter !== "all" ? getProductStockAtLocation(product, locationFilter) : null;

    return (
      <div
        className="group relative bg-white rounded-2xl border border-black/5 shadow-sm hover:shadow-lg hover:border-[#173B2E]/20 hover:-translate-y-0.5 transition-all duration-200 flex flex-col overflow-hidden cursor-pointer"
        onClick={() => setViewProduct(product)}
      >
        {/* Photo */}
        <div className="relative bg-[#F5F2EA] overflow-hidden" style={{ aspectRatio: "4/3" }}>
          {photos.length > 0 ? (
            <>
              <img src={photos[0]} alt={product.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
              {photos.length > 1 && (
                <span className="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded-full backdrop-blur-sm">
                  +{photos.length - 1}
                </span>
              )}
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-1.5">
              <Package className="w-10 h-10 text-[#173B2E]/10" />
              <span className="text-[10px] text-[#173B2E]/25 font-medium">No photo</span>
            </div>
          )}

          {/* Status pill */}
          <span className={`absolute top-2 left-2 flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusBg} ${statusText}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
            {ss.status}
          </span>

          {/* Action buttons on hover */}
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(e) => e.stopPropagation()}>
            {isAdmin && (
              <button
                onClick={(e) => { e.stopPropagation(); onEdit(product); }}
                className="w-7 h-7 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow hover:bg-white transition-colors"
                title="Edit"
              >
                <Edit className="w-3.5 h-3.5 text-[#173B2E]" />
              </button>
            )}
            {canDelete && (
              <button
                onClick={(e) => { e.stopPropagation(); onDelete(product.id); }}
                className="w-7 h-7 bg-white/90 backdrop-blur-sm rounded-full flex items-center justify-center shadow hover:bg-red-50 transition-colors"
                title="Delete"
              >
                <Trash2 className="w-3.5 h-3.5 text-red-500" />
              </button>
            )}
          </div>

          {/* Location stock overlay when location is filtered */}
          {locQty !== null && (
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 py-2">
              <div className="flex items-center gap-1 text-white text-xs">
                <MapPin className="w-3 h-3 text-[#F2C14E]" />
                <span className="font-medium text-[#F2C14E]">{locationFilter}</span>
                <span className="ml-auto font-bold">{locQty}u</span>
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex flex-col flex-1 p-3 gap-1.5">
          <div>
            <div className="font-semibold text-sm text-[#132A20] leading-snug line-clamp-2 group-hover:text-[#173B2E] transition-colors">{product.name}</div>
            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
              {product.category && (
                <span className="inline-flex items-center gap-0.5 text-[10px] text-[#173B2E]/60 bg-[#173B2E]/5 rounded-full px-2 py-0.5">
                  <Tag className="w-2.5 h-2.5" />{product.category}
                </span>
              )}
              {product.sku && <span className="text-[10px] text-[#173B2E]/40 font-mono bg-[#173B2E]/[0.03] rounded px-1.5">{product.sku}</span>}
            </div>
          </div>

          {/* Price */}
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-bold text-[#132A20]">
              ₹{minPrice === maxPrice
                ? minPrice.toLocaleString("en-IN")
                : `${minPrice.toLocaleString("en-IN")}–${maxPrice.toLocaleString("en-IN")}`}
            </span>
            {pv.length > 1 && <span className="text-[10px] text-[#173B2E]/40">{pv.length} variants</span>}
          </div>

          {/* Top 2 variants */}
          {pv.length > 0 && (
            <div className="space-y-1">
              {pv.slice(0, 2).map((v) => {
                const qty = locationFilter !== "all"
                  ? (v.stock_by_location?.[locationFilter] ?? 0)
                  : getVariantStockTotal(v);
                const qOut = qty === 0;
                const qLow = !qOut && qty <= (v.min_stock_level || 0);
                const qColor = qOut ? "text-red-500" : qLow ? "text-amber-600" : "text-[#173B2E]/70";
                return (
                  <div key={v.id} className="flex items-center justify-between text-xs bg-[#F5F2EA] rounded-lg px-2 py-1">
                    <span className="text-[#173B2E]/60 truncate max-w-[50%]">{getVariantLabel(v)}</span>
                    <span className={`font-semibold tabular-nums ${qColor} ml-2 shrink-0`}>{qty}u</span>
                  </div>
                );
              })}
              {pv.length > 2 && (
                <div className="text-[10px] text-[#173B2E]/40 text-center flex items-center justify-center gap-0.5">
                  <Layers className="w-3 h-3" />+{pv.length - 2} more
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between mt-auto pt-2 border-t border-black/5">
            <span className="text-xs text-[#173B2E]/60">
              <span className="font-semibold text-[#132A20]">{totalQty}</span> total
              {product.min_stock_level > 0 && <span className="text-[#173B2E]/35"> · min {product.min_stock_level}</span>}
            </span>
            <ChevronRight className="w-4 h-4 text-[#173B2E]/25 group-hover:text-[#173B2E] transition-colors" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="rounded-2xl border border-black/5 bg-white shadow-sm overflow-hidden">
        <div className="flex items-center justify-between gap-3 flex-wrap px-3 sm:px-5 py-3.5 border-b border-black/5">
          <div className="flex items-center gap-2 text-base sm:text-lg font-semibold text-[#132A20]">
            <Package className="w-4 h-4 text-[#173B2E]/60" />
            Products <span className="text-[#173B2E]/40 font-normal text-sm">({filteredProducts.length})</span>
          </div>
          <div className="flex items-center gap-2">
            {showShareStore && (
              <button onClick={onCopyStoreLink} className="hidden sm:flex items-center gap-1.5 text-xs text-[#173B2E] hover:text-[#0d251c] bg-[#F2C14E]/15 hover:bg-[#F2C14E]/25 border border-[#F2C14E]/40 rounded-full px-3 py-1 transition-colors">
                <Store className="w-3.5 h-3.5" />Share Store
              </button>
            )}
            <div className="flex items-center border border-black/10 rounded-lg overflow-hidden">
              <button onClick={() => onSwitchViewMode("list")} className={`flex items-center justify-center w-8 h-8 transition-colors ${viewMode === "list" ? "bg-[#173B2E] text-white" : "text-[#173B2E]/50 hover:bg-black/5"}`} title="List view">
                <List className="w-4 h-4" />
              </button>
              <button onClick={() => onSwitchViewMode("grid")} className={`flex items-center justify-center w-8 h-8 transition-colors ${viewMode === "grid" ? "bg-[#173B2E] text-white" : "text-[#173B2E]/50 hover:bg-black/5"}`} title="Grid view">
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="px-3 sm:px-5 py-4">
          {isLoading ? (
            <div className="text-center py-16 text-[#173B2E]/40 text-sm">Loading…</div>
          ) : filteredProducts.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-center py-16 gap-2">
              <Package className="w-10 h-10 text-[#173B2E]/15" />
              <p className="text-[#173B2E]/50 text-sm">No products match these filters.</p>
            </div>
          ) : viewMode === "grid" ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
              {filteredProducts.map((product) => <ProductGridCard key={product.id} product={product} />)}
            </div>
          ) : (
            <div className="overflow-x-auto -mx-1">
              {/* Mobile list */}
              <div className="sm:hidden space-y-2.5">
                {filteredProducts.map((product) => {
                  const ss = getStockStatus(product);
                  const pv = parseVariants(product);
                  const photos = parsePhotoUrls(product);
                  const totalQty = pv.length > 0 ? pv.reduce((s, v) => s + getVariantStockTotal(v), 0) : product.current_stock;
                  const isOut = ss.status === "Out of Stock";
                  const isLow = ss.status === "Low Stock";
                  const statusDot = isOut ? "bg-red-500" : isLow ? "bg-amber-400" : "bg-emerald-500";
                  const statusText = isOut ? "text-red-600" : isLow ? "text-amber-700" : "text-emerald-700";
                  return (
                    <div key={product.id} className="bg-white border border-black/5 rounded-2xl p-3 shadow-sm active:scale-[0.99] transition-transform" onClick={() => setViewProduct(product)}>
                      <div className="flex gap-3">
                        {photos.length > 0 ? (
                          <img src={photos[0]} alt={product.name} className="w-16 h-16 rounded-xl object-cover border border-black/5 shrink-0" />
                        ) : (
                          <div className="w-16 h-16 rounded-xl bg-[#F5F2EA] flex items-center justify-center shrink-0"><Package className="w-6 h-6 text-[#173B2E]/15" /></div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-start justify-between gap-2">
                            <div className="font-semibold text-sm text-[#132A20] leading-snug line-clamp-2">{product.name}</div>
                            <span className={`flex items-center gap-1 text-[10px] font-semibold shrink-0 ${statusText}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${statusDot}`} />
                              {isOut ? "Out" : isLow ? "Low" : "In"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            {product.category && <span className="text-[10px] text-[#173B2E]/50 bg-[#173B2E]/5 rounded-full px-1.5 py-0.5">{product.category}</span>}
                            {product.sku && <span className="text-[10px] text-[#173B2E]/35 font-mono">{product.sku}</span>}
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-1.5">
                            <span className="text-sm font-bold text-[#132A20]">₹{product.unit_price.toLocaleString("en-IN")}</span>
                            {pv.length > 1 && <span className="text-[10px] text-[#173B2E]/40">{pv.length} variants</span>}
                          </div>
                        </div>
                      </div>

                      {pv.length > 0 && (
                        <div className="mt-2.5 space-y-1.5">
                          {pv.slice(0, 2).map((v) => {
                            const qty = getVariantStockTotal(v);
                            const qOut = qty === 0;
                            const qLow = !qOut && qty <= (v.min_stock_level || 0);
                            const qColor = qOut ? "text-red-500" : qLow ? "text-amber-600" : "text-[#173B2E]/70";
                            return (
                              <div key={v.id} className="flex items-center justify-between text-xs bg-[#F5F2EA] rounded-lg px-2.5 py-1.5">
                                <span className="text-[#173B2E]/60 font-medium truncate max-w-[45%]">{getVariantLabel(v)}</span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-bold text-[#132A20]">₹{v.unit_price.toLocaleString("en-IN")}</span>
                                  <span className={`font-semibold tabular-nums ${qColor}`}>{qty}<span className="font-normal text-[#173B2E]/40">u</span></span>
                                </div>
                              </div>
                            );
                          })}
                          {pv.length > 2 && <div className="text-[10px] text-[#173B2E]/40 text-center">+{pv.length - 2} more variants</div>}
                        </div>
                      )}

                      <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-black/5">
                        <span className="text-xs text-[#173B2E]/50">Total <span className="font-semibold text-[#132A20]">{totalQty}</span> · min {product.min_stock_level}</span>
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {isAdmin && <button onClick={() => onEdit(product)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-black/5 transition-colors"><Edit className="w-3.5 h-3.5 text-[#173B2E]/60" /></button>}
                          {canDelete && <button onClick={() => onDelete(product.id)} className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-red-50 transition-colors"><Trash2 className="w-3.5 h-3.5 text-red-400" /></button>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <table className="hidden sm:table w-full border-collapse" style={{ tableLayout: "fixed" }}>
                <colgroup>
                  <col style={{ width: "36px" }} />
                  <col style={{ width: "22%" }} />
                  <col style={{ width: "10%" }} />
                  <col style={{ width: "36%" }} />
                  <col style={{ width: "11%" }} />
                  <col style={{ width: "13%" }} />
                </colgroup>
                <thead>
                  <tr className="border-b border-black/5">
                    {["#", "Product", "Category", "Variants & Pricing", "Status", ""].map((h, i) => (
                      <th key={i} className="pb-2 pt-1"
                        style={{ fontSize: 11, fontWeight: 600, color: "rgba(23,59,46,0.45)", textTransform: "uppercase", letterSpacing: "0.06em", textAlign: i === 5 ? "right" : "left", paddingLeft: i === 0 ? 0 : 12, paddingRight: i === 5 ? 0 : 12 }}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredProducts.map((product, idx) => {
                    const ss = getStockStatus(product);
                    const pv = parseVariants(product);
                    const photos = parsePhotoUrls(product);
                    const totalQty = pv.length > 0 ? pv.reduce((s, v) => s + getVariantStockTotal(v), 0) : product.current_stock;
                    const isOut = ss.status === "Out of Stock";
                    const isLow = ss.status === "Low Stock";
                    const statusDot = isOut ? "bg-red-500" : isLow ? "bg-amber-400" : "bg-emerald-500";
                    const statusText = isOut ? "text-red-600" : isLow ? "text-amber-700" : "text-emerald-700";
                    return (
                      <tr key={product.id} className={`hover:bg-[#173B2E]/[0.025] transition-colors ${idx % 2 === 1 ? "bg-black/[0.012]" : ""}`} style={{ borderBottom: "0.5px solid rgba(0,0,0,0.05)" }}>
                        <td className="py-3 align-top" style={{ paddingLeft: 0, paddingRight: 12 }}>
                          <span style={{ fontSize: 11, color: "rgba(23,59,46,0.4)", fontVariantNumeric: "tabular-nums" }}>{String(idx + 1).padStart(2, "0")}</span>
                        </td>
                        <td className="py-3 align-top" style={{ paddingLeft: 12, paddingRight: 12 }}>
                          <div className="flex items-start gap-2.5">
                            {photos.length > 0 && (
                              <div className="relative shrink-0 mt-0.5">
                                <img src={photos[0]} alt={product.name} className="w-9 h-9 object-cover rounded-lg border border-black/5" />
                                {photos.length > 1 && (
                                  <span className="absolute -bottom-1 -right-1 bg-[#173B2E] text-white text-[9px] font-semibold rounded-full w-3.5 h-3.5 flex items-center justify-center">{photos.length}</span>
                                )}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-medium text-sm leading-snug text-[#132A20]" style={{ letterSpacing: "-0.1px" }}>{product.name}</div>
                              {product.description && (
                                <div className="mt-0.5 text-[#173B2E]/45" style={{ fontSize: 12, lineHeight: 1.5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                                  {product.description}
                                </div>
                              )}
                              {product.sku && <div className="mt-1 font-mono text-[#173B2E]/35" style={{ fontSize: 10 }}>{product.sku}</div>}
                            </div>
                          </div>
                        </td>
                        <td className="py-3 align-top" style={{ paddingLeft: 12, paddingRight: 12 }}>
                          {product.category
                            ? <span className="inline-block text-[#173B2E]/60 bg-[#173B2E]/5 rounded-full" style={{ fontSize: 11, padding: "2px 8px" }}>{product.category}</span>
                            : <span className="text-[#173B2E]/30" style={{ fontSize: 12 }}>—</span>}
                        </td>
                        <td className="py-3 align-top" style={{ paddingLeft: 12, paddingRight: 12 }}>
                          <div className="flex flex-col gap-1">
                            {pv.length > 0 ? pv.map((v) => {
                              const qty = getVariantStockTotal(v);
                              const qOut = qty === 0;
                              const qLow = !qOut && qty <= (v.min_stock_level || 0);
                              const qtyColor = qOut ? "text-red-600" : qLow ? "text-amber-700" : "text-[#132A20]";
                              return (
                                <div key={v.id} className="grid items-center gap-1.5 text-xs" style={{ gridTemplateColumns: "1fr auto auto auto" }}>
                                  <span className="text-[#173B2E]/55 font-medium truncate" title={getVariantLabel(v)}>{getVariantLabel(v)}</span>
                                  <span className={`font-semibold tabular-nums ${qtyColor}`}>{qty} <span className="font-normal text-[#173B2E]/40">u</span></span>
                                  <span className="font-semibold tabular-nums text-[#132A20]">₹{(v.unit_price ?? 0).toLocaleString("en-IN")}</span>
                                  {v.cost_price > 0
                                    ? <span className="text-[#173B2E]/35 tabular-nums line-through" style={{ fontSize: 11 }} title="Cost price">₹{(v.cost_price).toLocaleString("en-IN")}</span>
                                    : <span />}
                                </div>
                              );
                            }) : (
                              <div className="flex items-center gap-3 text-xs">
                                <span className="font-semibold tabular-nums">{product.current_stock} {product.unit}</span>
                                <span className="font-semibold text-[#132A20]">₹{product.unit_price.toLocaleString("en-IN")}</span>
                                {product.cost_price && product.cost_price > 0 && (
                                  <span className="text-[#173B2E]/35 line-through" style={{ fontSize: 11 }}>₹{product.cost_price.toLocaleString("en-IN")}</span>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="mt-1.5 pt-1.5 text-[#173B2E]/40" style={{ fontSize: 11, borderTop: "0.5px solid rgba(0,0,0,0.05)" }}>
                            Total <span className="font-medium text-[#132A20]">{totalQty}</span> · min {product.min_stock_level}
                          </div>
                        </td>
                        <td className="py-3 align-top" style={{ paddingLeft: 12, paddingRight: 12 }}>
                          <span className={`flex items-center gap-1.5 text-xs font-medium ${statusText}`}>
                            <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${statusDot}`} />{ss.status}
                          </span>
                        </td>
                        <td className="py-3 align-top" style={{ paddingLeft: 12, paddingRight: 0, textAlign: "right" }}>
                          <div className="flex items-center gap-1.5 justify-end">
                            {isAdmin && <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-[#173B2E]/50 hover:text-[#173B2E]" onClick={() => onEdit(product)}><Edit className="w-3.5 h-3.5" /></Button>}
                            {canDelete && <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-[#173B2E]/50 hover:text-red-600" onClick={() => onDelete(product.id)}><Trash2 className="w-3.5 h-3.5" /></Button>}
                            <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs font-medium border-black/10" onClick={() => setViewProduct(product)}>View</Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ── View Product Dialog ── */}
      <Dialog open={!!viewProduct} onOpenChange={() => setViewProduct(null)}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader><DialogTitle className="text-[#132A20]">{viewProduct?.name}</DialogTitle></DialogHeader>
          {viewProduct && (() => {
            const photos = parsePhotoUrls(viewProduct);
            if (photos.length === 0) return null;
            return (
              <div className={`grid gap-2 ${photos.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                {photos.map((url, i) => (
                  <div key={i} className="relative">
                    <img src={url} alt={`${viewProduct.name} photo ${i + 1}`} className={`w-full object-cover rounded-xl border border-black/5 ${photos.length === 1 ? "h-52" : "h-36"}`} />
                    {i === 0 && photos.length > 1 && <span className="absolute top-1.5 left-1.5 bg-black/60 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded">Main</span>}
                  </div>
                ))}
              </div>
            );
          })()}
          {/* NOTE: "rate" is intentionally NOT shown here either — this dialog is also
              reused conceptually for what gets shared; keep rate strictly in the Add/Edit form. */}
          <div className="space-y-3">
            {viewProduct && parseVariants(viewProduct).map((v) => (
              <div key={v.id} className="border border-black/5 p-3 rounded-xl bg-[#F5F2EA]/60">
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-medium text-[#132A20]">{getVariantLabel(v)}</div>
                    {effectiveConfig.variantFields.map((f) => v[f.key] ? <div key={f.key} className="text-sm text-[#173B2E]/55">{f.label}: {v[f.key]}</div> : null)}
                    <div className="text-sm text-[#173B2E]/55">HSN: {v.hsn_code || "—"}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-semibold text-base text-[#132A20]">₹{v.unit_price.toLocaleString("en-IN")}</div>
                    {v.cost_price > 0 && (
                      <div className="text-xs text-[#173B2E]/50">
                        Cost: <span className="line-through">₹{v.cost_price.toLocaleString("en-IN")}</span>
                        <span className="ml-1 text-emerald-600 font-medium">{Math.round(((v.unit_price - v.cost_price) / v.unit_price) * 100)}% margin</span>
                      </div>
                    )}
                    <div className="text-xs text-[#173B2E]/50 mt-1">Stock: {getVariantStockTotal(v)} units</div>
                  </div>
                </div>
                {v.stock_by_location && Object.values(v.stock_by_location).some((q) => Number(q) > 0) && (
                  <div className="mt-2 pt-2 border-t border-black/5 flex flex-wrap gap-1.5">
                    {Object.entries(v.stock_by_location).map(([loc, qty]) => (
                      <span key={loc} className="flex items-center gap-1 text-xs bg-[#173B2E]/5 text-[#173B2E] rounded-full px-2 py-0.5">
                        <MapPin className="w-3 h-3" /> {loc}: <span className="font-semibold">{Number(qty)}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}