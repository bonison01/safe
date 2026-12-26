// src/components/inventory/ProductDetailDrawer.tsx
// Right-hand panel with everything about one product. Opens when a product row/card is clicked.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, Copy, History, Loader2, MapPin, Pencil, PackagePlus, Printer, ScanBarcode, Star, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { BarcodeImage } from "@/components/inventory/BarcodeImage";
import type { InventoryProduct } from "@/pages/Inventory";
import type { VariantField, VariantRow } from "@/components/inventory/ProductFormDialog";
import type { StockStatusKey } from "@/components/inventory/InventoryProductList";
import { getPriceInfo, money } from "@/components/inventory/pricing";
import { summarizePrices } from "@/lib/locationPricing";

interface ProductDetailDrawerProps {
  product: InventoryProduct | null;
  onClose: () => void;
  locations: string[];
  defaultLocation: string | null;
  viewLocation: string; // "all" or a location name
  variantFields: VariantField[];
  canEdit: boolean;
  canDelete: boolean;
  isAdmin: boolean; // internal "rate" is admin-only
  getPhotos: (p: InventoryProduct) => string[];
  getVariants: (p: InventoryProduct) => VariantRow[];
  getProductStockAt: (p: InventoryProduct, loc: string) => number;
  getVariantQtyAt: (v: VariantRow, loc: string) => number;
  getVariantLabel: (v: VariantRow) => string;
  getStatus: (p: InventoryProduct) => StockStatusKey;
  onEdit: (p: InventoryProduct) => void;
  onAddStock: (p: InventoryProduct) => void;
  /** Opens the stock history of this product (left undefined when the user can't see history) */
  onHistory?: (p: InventoryProduct) => void;
  /** Creates a unique barcode for a product that has none (left undefined when the user can't) */
  onGenerateBarcode?: (p: InventoryProduct) => Promise<void> | void;
  /** Prints a barcode label for this product */
  onPrintLabel?: (p: InventoryProduct) => void;
  onDelete: (id: string) => void;
  /** Defect (non-saleable) units at a location ("all" = every location) */
  getDefectAt?: (p: InventoryProduct, loc: string) => number;
  getVariantDefectAt?: (p: InventoryProduct, v: VariantRow, index: number, loc: string) => number;
  /** Price at the location on screen (prices can differ per location) */
  getVariantPrice?: (v: VariantRow, loc?: string) => { unit_price: number; cost_price: number; min_stock_level?: number; custom?: boolean };
}

const STATUS: Record<StockStatusKey, { label: string; pill: string; bar: string }> = {
  in: { label: "In stock", pill: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
  low: { label: "Low stock", pill: "bg-amber-50 text-amber-700", bar: "bg-amber-500" },
  out: { label: "Out of stock", pill: "bg-red-50 text-red-700", bar: "bg-red-500" },
};

const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : null;

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#132A20]/50">{label}</dt>
      <dd className="mt-0.5 truncate text-sm font-medium text-[#132A20]">{value === null || value === undefined || value === "" ? "—" : value}</dd>
    </div>
  );
}

export function ProductDetailDrawer(props: ProductDetailDrawerProps) {
  const {
    product, onClose, locations, defaultLocation, viewLocation, variantFields, canEdit, canDelete, isAdmin,
    getPhotos, getVariants, getProductStockAt, getVariantQtyAt, getVariantLabel, getStatus, onEdit, onAddStock, onHistory, onGenerateBarcode, onPrintLabel, onDelete,
    getDefectAt = () => 0, getVariantDefectAt = () => 0,
  } = props;

  const [photoIdx, setPhotoIdx] = useState(0);
  const [makingBarcode, setMakingBarcode] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Reset gallery when a different product opens; close on Escape; lock page scroll while open
  useEffect(() => { setPhotoIdx(0); }, [product?.id]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose; // keep the latest handler without re-running the effect below
  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prevOverflow; };
  }, [product?.id]);

  if (!product) return null;

  const photos = getPhotos(product);
  const variants = getVariants(product);
  const status = STATUS[getStatus(product)];
  const total = getProductStockAt(product, "all");
  const defectTotal = getDefectAt(product, "all");
  const atView = getProductStockAt(product, viewLocation);
  const perLocation = locations.map((l) => ({ l, q: getProductStockAt(product, l) }));
  const maxQty = Math.max(1, ...perLocation.map((r) => r.q));
  // Selling price at each location (range across variants)
  const priceAtLoc = (l: string) => props.getVariantPrice
    ? summarizePrices(product, variants, [l], (v, x) => props.getVariantPrice!(v, x ?? undefined)).unit
    : null;
  const edited = fmtDate(product.last_edited_at);
  // Prices for the location on screen ("all" = range across the locations this person can see)
  const info = props.getVariantPrice && locations.length > 0
    ? summarizePrices(product, variants, viewLocation === "all" ? locations : [viewLocation], (v, l) => props.getVariantPrice!(v, l ?? undefined))
    : getPriceInfo(product, variants);
  const hsn = Array.from(new Set([(product as any).hsn_code, ...variants.map((v) => v.hsn_code)].filter(Boolean))).join(", ");

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`${product.name} details`}>
      <div className="absolute inset-0 bg-black/40 animate-in fade-in" onClick={onClose} />
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-200">
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-black/10 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl font-bold leading-snug tracking-tight text-[#132A20]">{product.name}</h2>
            <p className="mt-0.5 text-sm text-[#132A20]/55">
              {[product.sku && `SKU ${product.sku}`, product.category].filter(Boolean).join(" · ") || "No SKU or category"}
            </p>
          </div>
          {onHistory && (
            <button type="button" onClick={() => onHistory(product)} aria-label={`Stock history of ${product.name}`} title="Stock history"
              className="shrink-0 rounded-lg p-2 text-[#132A20]/55 hover:bg-sky-50 hover:text-sky-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50">
              <History className="h-5 w-5" />
            </button>
          )}
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close details"
            className="shrink-0 rounded-lg p-2 text-[#132A20]/55 hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Photos */}
          {photos.length > 0 ? (
            <div>
              <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-2xl bg-[#FAF8F3]">
                <img src={photos[Math.min(photoIdx, photos.length - 1)]} alt={product.name} className="h-full w-full object-contain" />
              </div>
              {photos.length > 1 && (
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {photos.map((src, i) => (
                    <button key={src + i} type="button" onClick={() => setPhotoIdx(i)} aria-label={`Photo ${i + 1}`} aria-current={i === photoIdx}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${i === photoIdx ? "border-[#173B2E]" : "border-transparent opacity-70 hover:opacity-100"}`}>
                      <img src={src} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex aspect-[16/9] items-center justify-center rounded-2xl bg-[#FAF8F3] text-5xl font-semibold text-[#173B2E]/30">
              {product.name.trim().charAt(0).toUpperCase() || "?"}
            </div>
          )}

          {/* Price */}
          <section>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs text-[#132A20]/50">
                  {locations.length > 0 ? (viewLocation === "all" ? "Price · all locations" : `Price at ${viewLocation}`) : "Unit price"}
                  {variants.length > 1 ? " · across variants" : ""}
                </p>
                <p className="text-3xl font-bold tracking-tight text-[#132A20]">{info.unit ?? "—"}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${status.pill}`}>{status.label}</span>
            </div>
            {canEdit && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#FAF8F3] p-3">
                  <p className="text-xs text-[#132A20]/50">Cost price</p>
                  <p className="mt-0.5 text-lg font-semibold text-[#132A20]">{info.cost ?? "—"}</p>
                </div>
                <div className="rounded-xl bg-[#FAF8F3] p-3">
                  <p className="text-xs text-[#132A20]/50">Margin</p>
                  <p className="mt-0.5 text-lg font-semibold text-[#132A20]">{info.margin ?? "—"}</p>
                </div>
              </div>
            )}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
              <Field label="Unit" value={product.unit} />
              {isAdmin && <Field label="Rate (internal)" value={product.rate != null && Number(product.rate) > 0 ? money(product.rate) : null} />}
              <Field label="HSN code" value={hsn} />
              <Field label="Min stock level" value={product.min_stock_level} />
              <Field label="Max stock level" value={product.max_stock_level} />
            </dl>
          </section>

          {/* Barcode */}
          <section>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#132A20]">
              <ScanBarcode className="h-4 w-4 text-[#173B2E]" />Barcode
            </h3>
            {product.barcode ? (
              <div className="mt-2 rounded-2xl border border-black/10 p-3">
                <div className="flex justify-center overflow-hidden rounded-xl bg-white">
                  <BarcodeImage value={product.barcode} height={56} className="h-auto max-w-full" />
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" className="h-9"
                    onClick={() => navigator.clipboard.writeText(product.barcode as string).then(() => toast({ title: "Barcode copied" }))}>
                    <Copy className="mr-1.5 h-3.5 w-3.5" />Copy
                  </Button>
                  {onPrintLabel && (
                    <Button variant="outline" size="sm" className="h-9" onClick={() => onPrintLabel(product)}>
                      <Printer className="mr-1.5 h-3.5 w-3.5" />Print label
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-black/15 px-3 py-3">
                <p className="text-sm text-[#132A20]/60">No barcode yet. Create one to scan this product at billing.</p>
                {onGenerateBarcode && (
                  <Button size="sm" disabled={makingBarcode}
                    onClick={async () => { setMakingBarcode(true); try { await onGenerateBarcode(product); } finally { setMakingBarcode(false); } }}
                    className="h-9 bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                    {makingBarcode ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <ScanBarcode className="mr-1.5 h-3.5 w-3.5" />}
                    Generate barcode
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Stock */}
          <section>
            <h3 className="text-sm font-semibold text-[#132A20]">Stock</h3>
            <div className="mt-2 rounded-2xl border border-black/10 p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p><span className="text-2xl font-bold text-[#132A20]">{total}</span> <span className="text-sm text-[#132A20]/55">{product.unit} sellable</span></p>
                {locations.length > 0 && viewLocation !== "all" && (
                  <p className="text-sm text-[#132A20]/60">{atView} at {viewLocation}</p>
                )}
              </div>
              {defectTotal > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm">
                  <span className="font-semibold text-amber-800">{defectTotal} defect</span>
                  <span className="text-[#132A20]/60">· Total incl. defect <b className="text-[#132A20]">{total + defectTotal}</b> {product.unit}</span>
                </div>
              )}
              {locations.length > 0 ? (
                <ul className="mt-3 space-y-2.5">
                  {perLocation.map(({ l, q }) => (
                    <li key={l}>
                      <div className="mb-1 flex items-center justify-between text-sm">
                        <span className={`flex items-center gap-1.5 ${l === viewLocation ? "font-semibold text-[#132A20]" : "text-[#132A20]/75"}`}>
                          <MapPin className="h-3.5 w-3.5 text-[#173B2E]/60" />{l}
                          {l === defaultLocation && <Star className="h-3 w-3 fill-[#F2C14E] text-[#E0AF3A]" aria-label="Default location" />}
                        </span>
                        <span className="flex items-center gap-2 text-right">
                          {priceAtLoc(l) && (
                            <span className={`rounded-md px-1.5 py-0.5 text-xs ${l === viewLocation ? "bg-[#F2C14E]/30 font-semibold text-[#132A20]" : "bg-black/[0.04] text-[#132A20]/70"}`}>
                              {priceAtLoc(l)}
                            </span>
                          )}
                          <span className="font-semibold text-[#132A20]">{q}</span>
                          {getDefectAt(product, l) > 0 && (
                            <span className="ml-1.5 text-xs font-medium text-amber-700">+ {getDefectAt(product, l)} defect</span>
                          )}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.06]">
                        <div className={`h-full rounded-full ${q <= 0 ? "bg-transparent" : q <= product.min_stock_level ? "bg-amber-500" : "bg-[#173B2E]"}`}
                          style={{ width: `${Math.round((q / maxQty) * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-[#132A20]/50">Stock isn't split by location. Add locations in Business settings to track each one.</p>
              )}
            </div>
          </section>

          {/* Description */}
          {product.description && (
            <section>
              <h3 className="text-sm font-semibold text-[#132A20]">Description</h3>
              <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[#132A20]/75">{product.description}</p>
            </section>
          )}

          {/* Variants */}
          {variants.length > 0 && (
            <section>
              <h3 className="text-sm font-semibold text-[#132A20]">Variants <span className="font-normal text-[#132A20]/50">({variants.length})</span></h3>
              <ul className="mt-2 space-y-2">
                {variants.map((v, i) => (
                  <li key={v.id ?? i} className="rounded-xl border border-black/10 p-3">
                    <p className="text-sm font-semibold text-[#132A20]">{getVariantLabel(v)}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                      {(() => {
                        const fallback = { unit_price: Number(v.unit_price) || 0, cost_price: Number(v.cost_price) || 0, min_stock_level: v.min_stock_level, custom: false };
                        const at = (l?: string) => (props.getVariantPrice ? props.getVariantPrice(v, l) : fallback);
                        const multi = locations.length > 1;
                        const per = multi ? locations.map((l) => ({ l, p: at(l) })) : [];
                        const differs = multi && per.some((x) => x.p.unit_price !== per[0].p.unit_price || x.p.cost_price !== per[0].p.cost_price);
                        // On one location's view with identical prices everywhere, keep the simple layout
                        if (differs) {
                          return (
                            <div className="col-span-2 sm:col-span-4">
                              <p className="mb-1 text-xs text-[#132A20]/50">Price by location</p>
                              <div className="flex flex-wrap gap-1.5">
                                {per.map(({ l, p }) => (
                                  <span key={l} className={`rounded-lg px-2 py-1 text-xs text-[#132A20] ${l === viewLocation ? "bg-[#F2C14E]/40 ring-1 ring-[#E0AF3A]" : "bg-[#F2C14E]/15"}`}>
                                    {l} <b>{money(p.unit_price)}</b>
                                    {canEdit && p.cost_price > 0 && <span className="text-[#132A20]/55"> · cost {money(p.cost_price)}</span>}
                                  </span>
                                ))}
                              </div>
                              <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                                <Field label="HSN" value={v.hsn_code} />
                                <Field label="Min stock" value={v.min_stock_level} />
                              </dl>
                            </div>
                          );
                        }
                        const pr = multi ? per[0].p : at();
                        return (
                          <>
                            <Field label={viewLocation !== "all" ? `Price at ${viewLocation}` : "Unit price"} value={money(pr.unit_price)} />
                            {canEdit && <Field label="Cost price" value={pr.cost_price > 0 ? money(pr.cost_price) : null} />}
                            <Field label="HSN" value={v.hsn_code} />
                            <Field label="Min stock" value={pr.min_stock_level ?? v.min_stock_level} />
                          </>
                        );
                      })()}
                    </dl>
                    {variantFields.length > 0 && (
                      <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                        {variantFields.filter((f) => v[f.key] !== undefined && v[f.key] !== "").map((f) => (
                          <div key={f.key} className="text-xs"><dt className="inline text-[#132A20]/50">{f.label}: </dt><dd className="inline font-medium text-[#132A20]">{String(v[f.key])}</dd></div>
                        ))}
                      </dl>
                    )}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {locations.length > 0 ? locations.map((l) => (
                        <span key={l} className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[11px] text-[#132A20]/75">
                          {l} <b>{getVariantQtyAt(v, l)}</b>
                          {getVariantDefectAt(product, v, i, l) > 0 && <span className="text-amber-700"> + {getVariantDefectAt(product, v, i, l)} defect</span>}
                        </span>
                      )) : (
                        <span className="rounded-md bg-black/[0.05] px-1.5 py-0.5 text-[11px] text-[#132A20]/75">
                          Stock <b>{getVariantQtyAt(v, "all")}</b>
                          {getVariantDefectAt(product, v, i, "all") > 0 && <span className="text-amber-700"> + {getVariantDefectAt(product, v, i, "all")} defect</span>}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* History */}
          <section>
            <h3 className="text-sm font-semibold text-[#132A20]">History</h3>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
              <Field label="Added" value={fmtDate(product.created_at)} />
              <Field label="Last updated" value={fmtDate(product.updated_at)} />
            </dl>
            {product.last_edit_note && (
              <p className="mt-3 rounded-xl bg-[#FAF8F3] px-3 py-2 text-sm text-[#132A20]/75">
                <span className="text-xs text-[#132A20]/50">Last edit{edited ? ` · ${edited}` : ""}</span><br />
                {product.last_edit_note}
              </p>
            )}
            {onHistory && (
              <button type="button" onClick={() => onHistory(product)}
                className="mt-3 flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-black/10 px-3 py-2.5 text-left text-sm hover:bg-black/[0.03] active:bg-black/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40">
                <History className="h-4 w-4 shrink-0 text-[#173B2E]" />
                <span className="flex-1">
                  <span className="block font-medium text-[#132A20]">View stock history</span>
                  <span className="block text-xs text-[#132A20]/55">Every change made to this product's stock</span>
                </span>
                <ChevronRight className="h-4 w-4 text-[#132A20]/40" />
              </button>
            )}
          </section>
        </div>

        {/* Footer actions */}
        {(canEdit || canDelete) && (
          <div className="flex items-center justify-between gap-2 border-t border-black/10 bg-white px-5 py-3">
            {canDelete ? (
              <Button variant="ghost" onClick={() => onDelete(product.id)} className="text-red-600 hover:bg-red-50 hover:text-red-700">
                <Trash2 className="mr-1.5 h-4 w-4" />Delete
              </Button>
            ) : <span />}
            {canEdit && (
              <div className="flex items-center gap-2">
                <Button variant="outline" onClick={() => onAddStock(product)}>
                  <PackagePlus className="mr-1.5 h-4 w-4" />Add stock
                </Button>
                <Button onClick={() => onEdit(product)} className="bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                  <Pencil className="mr-1.5 h-4 w-4" />Edit product
                </Button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}