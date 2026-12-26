import { useState, useRef, useEffect } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Trash2, ChevronDown, ChevronUp, Package, Link2, Link2Off, MapPin } from "lucide-react";
import { InvoiceItem as InvoiceItemType } from "@/pages/Invoices";


export interface InventorySearchResult {
  id: string;
  name: string;
  description?: string;
  sku?: string;
  unit_price: number;
  hsn_code?: string;
  current_stock?: number;
  /** Location whose price this is (prices can differ per location) */
  price_location?: string;
  /** true when no sell-from location was chosen, so the default location's price is used */
  price_is_default?: boolean;
}

interface InvoiceItemProps {
  item: InvoiceItemType;
  onUpdate: (updatedItem: Partial<InvoiceItemType>) => void;
  onDelete: () => void;
  onInventorySearch?: (query: string) => Promise<InventorySearchResult[]>;
}

const InvoiceItem = ({ item, onUpdate, onDelete, onInventorySearch }: InvoiceItemProps) => {
  const [expanded, setExpanded] = useState(false);
  const [suggestions, setSuggestions] = useState<InventorySearchResult[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const searchTimeout = useRef<NodeJS.Timeout>();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [dropdownPos, setDropdownPos] = useState({ top: 0, left: 0, width: 0 });
  const inputRef = useRef<HTMLInputElement>(null);

  // Works out where the fixed dropdown should sit under the input.
  // On phones the list is as wide as the screen allows (never wider) and is
  // kept inside the viewport, so it can't run off the right edge.
  const measureDropdown = () => {
    if (!inputRef.current) return;
    const rect = inputRef.current.getBoundingClientRect();
    const margin = 8;
    const maxWidth = window.innerWidth - margin * 2;
    const width = Math.min(Math.max(rect.width, 360), maxWidth);
    const left = Math.min(Math.max(rect.left, margin), window.innerWidth - width - margin);
    setDropdownPos({ top: rect.bottom + 4, left, width });
  };

  // Close dropdown on outside click; keep it open and tracking the input on scroll/resize
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    // `true` (capture) so this also fires for scrolls inside nested scroll containers,
    // e.g. the sticky top bar's own scroll area — not just window-level scrolling.
    window.addEventListener("scroll", measureDropdown, true);
    window.addEventListener("resize", measureDropdown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("scroll", measureDropdown, true);
      window.removeEventListener("resize", measureDropdown);
    };
  }, []);

  const compute = (patch: Partial<InvoiceItemType>) => {
    const merged = { ...item, ...patch };
    const qty = merged.quantity ?? 1;
    const rate = merged.unitPrice ?? 0;
    const base = qty * rate;

    const discType = merged.itemDiscountType ?? "flat";
    const discVal = merged.itemDiscountValue ?? 0;
    const discAmt = discType === "percentage" ? (base * discVal) / 100 : discVal;

    const afterDiscount = Math.max(0, base - discAmt);
    const taxRate = merged.itemTaxRate ?? 0;
    const taxAmt = (afterDiscount * taxRate) / 100;
    const amount = afterDiscount + taxAmt;

    onUpdate({
      ...patch,
      itemDiscountAmount: parseFloat(discAmt.toFixed(2)),
      itemTaxAmount: parseFloat(taxAmt.toFixed(2)),
      amount: parseFloat(amount.toFixed(2)),
    });
  };

  const handleDescriptionChange = async (value: string) => {
    // Typing a different name after picking a product unlinks it, so the wrong product's stock is never touched
    compute(item.inventoryProductId ? { description: value, inventoryProductId: undefined } : { description: value });

    if (!onInventorySearch) return;
    clearTimeout(searchTimeout.current);

    if (value.length < 2) {
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    measureDropdown();

    setIsSearching(true);
    searchTimeout.current = setTimeout(async () => {
      const results = await onInventorySearch(value);
      setSuggestions(results);
      setShowSuggestions(results.length > 0);
      setIsSearching(false);
    }, 300);
  };

  const handleSelectSuggestion = (product: InventorySearchResult) => {
    if ((product.current_stock ?? 0) <= 0) {
      // Already visually blocked — just close silently
      setSuggestions([]);
      setShowSuggestions(false);
      return;
    }

    compute({
      description: product.name,
      unitPrice: product.unit_price,
      hsnCode: product.hsn_code ?? "",
      orderId: product.sku ?? "",
      inventoryProductId: product.id, // ← critical: enables deduction + validation
      priceLocation: product.price_location,
      priceIsDefault: product.price_is_default,
    });
    setSuggestions([]);
    setShowSuggestions(false);
  };

  const base = (item.quantity ?? 1) * (item.unitPrice ?? 0);

  // 16px text on phones stops iOS zooming into the field on focus
  const fieldCls = "h-11 text-base md:h-10 md:text-sm";
  const readoutCls = "flex h-11 items-center rounded-md border px-3 text-sm md:h-10";

  return (
    <div className="mb-3 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">

      {/* ── Main row: stacked fields on phones, one 12-column row from md up ── */}
      <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 p-3 md:grid-cols-12 md:gap-2">

        {/* Item Name with autocomplete */}
        <div className="col-span-2 md:col-span-4" ref={wrapperRef}>
          <Label className="mb-1 block text-xs text-gray-400">Item Name</Label>
          <div className="relative">
            <Input
              ref={inputRef}
              className={fieldCls}
              placeholder="Type to search inventory..."
              value={item.description}
              onChange={(e) => handleDescriptionChange(e.target.value)}
              onFocus={() => {
                if (suggestions.length > 0) {
                  measureDropdown();
                  setShowSuggestions(true);
                }
              }}
              autoComplete="off"
            />
            {isSearching && (
              <div className="absolute right-2 top-1/2 -translate-y-1/2">
                <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-gray-300 border-t-green-500" />
              </div>
            )}
          </div>
          {(item.description || "").trim() !== "" && (
            item.inventoryProductId ? (
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-green-700">
                <span className="inline-flex items-center gap-1"><Link2 className="h-3 w-3" /> Linked to inventory · stock will be deducted</span>
                {item.priceLocation && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F2C14E]/25 px-2 py-0.5 text-[#132A20]">
                    <MapPin className="h-3 w-3" /> Price from {item.priceLocation}{item.priceIsDefault ? " (default location)" : ""}
                  </span>
                )}
              </p>
            ) : (
              <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                <Link2Off className="h-3 w-3" /> Not linked · stock won't change
              </p>
            )
          )}

          {/* Dropdown — fixed position so it sits above everything */}
          {showSuggestions && suggestions.length > 0 && typeof window !== "undefined" && (
            <div
              style={{
                position: "fixed",
                top: dropdownPos.top,
                left: dropdownPos.left,
                width: dropdownPos.width,
                zIndex: 9999,
              }}
              className="max-h-[50vh] overflow-y-auto overflow-x-hidden rounded-xl border border-gray-200 bg-white shadow-2xl"
            >
              <div className="sticky top-0 border-b border-gray-100 bg-gray-50 px-3 py-1.5">
                <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
                  Inventory results
                </p>
              </div>

              {suggestions.map((product) => {
                const outOfStock = (product.current_stock ?? 0) <= 0;
                return (
                  <button
                    key={product.id}
                    type="button"
                    disabled={outOfStock}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(product);
                    }}
                    className={`flex min-h-[56px] w-full items-center gap-3 border-b border-gray-50 px-3 py-2.5 text-left transition-colors last:border-0 ${
                      outOfStock
                        ? "cursor-not-allowed bg-gray-50 opacity-50"
                        : "hover:bg-green-50 active:bg-green-50"
                    }`}
                  >
                    {/* Icon */}
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-green-100 bg-green-50">
                      <Package className="h-4 w-4 text-green-500" />
                    </div>

                    {/* Name + meta */}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-gray-800">{product.name}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2">
                        {product.sku && (
                          <span className="text-xs text-gray-400">SKU: {product.sku}</span>
                        )}
                        {product.hsn_code && (
                          <span className="text-xs text-gray-400">HSN: {product.hsn_code}</span>
                        )}
                      </div>
                    </div>

                    {/* Price + Stock — right side */}
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-semibold text-gray-800">
                        ₹{(Number(product.unit_price) || 0).toLocaleString("en-IN")}
                      </span>
                      {product.price_location && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-gray-500">
                          <MapPin className="h-2.5 w-2.5" />{product.price_location}{product.price_is_default ? " · default" : ""}
                        </span>
                      )}
                      {product.current_stock !== undefined && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            product.current_stock <= 0
                              ? "border border-red-100 bg-red-50 text-red-500"
                              : product.current_stock <= 5
                                ? "border border-amber-100 bg-amber-50 text-amber-600"
                                : "border border-green-100 bg-green-50 text-green-600"
                          }`}
                        >
                          {product.current_stock <= 0
                            ? "Out of stock"
                            : `${product.current_stock} in stock`}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* HSN */}
        <div className="col-span-1 md:col-span-2">
          <Label className="mb-1 block text-xs text-gray-400">HSN Code</Label>
          <Input
            className={fieldCls}
            placeholder="e.g. 6109"
            inputMode="numeric"
            value={item.hsnCode ?? ""}
            onChange={(e) => compute({ hsnCode: e.target.value })}
          />
        </div>

        {/* Qty */}
        <div className="col-span-1 md:col-span-1">
          <Label className="mb-1 block text-xs text-gray-400">Qty</Label>
          <Input
            className={fieldCls}
            type="number"
            inputMode="decimal"
            min={1}
            value={item.quantity}
            onChange={(e) => compute({ quantity: parseFloat(e.target.value) || 1 })}
          />
        </div>

        {/* Rate */}
        <div className="col-span-1 md:col-span-2">
          <Label className="mb-1 block text-xs text-gray-400">Rate (₹)</Label>
          <Input
            className={`no-spinner ${fieldCls}`}
            type="number"
            inputMode="decimal"
            min={0}
            value={item.unitPrice}
            onChange={(e) => compute({ unitPrice: parseFloat(e.target.value) || 0 })}
          />
        </div>

        {/* Amount */}
        <div className="col-span-1 md:col-span-2">
          <Label className="mb-1 block text-xs text-gray-400">Amount</Label>
          <div className={`${readoutCls} bg-gray-50 font-semibold text-gray-800`}>
            ₹{(item.amount ?? 0).toFixed(2)}
          </div>
        </div>

        {/* Actions: labelled buttons on phones, icons on desktop */}
        <div className="col-span-2 flex items-center justify-between gap-2 md:col-span-1 md:justify-end md:gap-0.5">
          <Button
            variant="outline"
            size="sm"
            className="h-10 flex-1 text-gray-600 md:hidden"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
          >
            {expanded ? <ChevronUp className="mr-1.5 h-4 w-4" /> : <ChevronDown className="mr-1.5 h-4 w-4" />}
            Discount &amp; tax
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="hidden h-9 w-9 text-gray-400 hover:text-gray-700 md:inline-flex"
            onClick={() => setExpanded((v) => !v)}
            title="Discount & Tax"
            aria-expanded={expanded}
            aria-label="Discount and tax"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0 border-red-200 text-red-500 hover:text-red-600 md:h-9 md:w-9 md:border-transparent md:bg-transparent md:text-red-400 md:hover:bg-accent"
            onClick={onDelete}
            aria-label="Remove item"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* ── Inline summary pills ── */}
      {!expanded && ((item.itemDiscountValue ?? 0) > 0 || (item.itemTaxRate ?? 0) > 0) && (
        <div className="flex flex-wrap gap-2 px-3 pb-3">
          {(item.itemDiscountValue ?? 0) > 0 && (
            <span className="rounded-full border border-red-100 bg-red-50 px-2 py-0.5 text-xs text-red-600">
              Disc: {item.itemDiscountType === "percentage" ? `${item.itemDiscountValue}%` : `₹${item.itemDiscountValue}`} = −₹{(item.itemDiscountAmount ?? 0).toFixed(2)}
            </span>
          )}
          {(item.itemTaxRate ?? 0) > 0 && (
            <span className="rounded-full border border-green-100 bg-green-50 px-2 py-0.5 text-xs text-green-600">
              Tax {item.itemTaxRate}% = +₹{(item.itemTaxAmount ?? 0).toFixed(2)}
            </span>
          )}
        </div>
      )}

      {/* ── Expanded panel ── */}
      {expanded && (
        <div className="border-t border-gray-100 bg-gray-50 px-3 py-3">
          <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs text-gray-400">Base: {item.quantity} × ₹{item.unitPrice} = ₹{base.toFixed(2)}</span>
            {(item.itemDiscountAmount ?? 0) > 0 && (
              <><span className="text-xs text-gray-300">→</span><span className="text-xs text-red-500">−₹{(item.itemDiscountAmount ?? 0).toFixed(2)} disc.</span></>
            )}
            {(item.itemTaxAmount ?? 0) > 0 && (
              <><span className="text-xs text-gray-300">→</span><span className="text-xs text-green-600">+₹{(item.itemTaxAmount ?? 0).toFixed(2)} tax</span></>
            )}
            <span className="text-xs text-gray-300">→</span>
            <span className="text-xs font-semibold text-gray-700">₹{(item.amount ?? 0).toFixed(2)}</span>
          </div>

          <div className="grid grid-cols-2 items-end gap-x-3 gap-y-3 md:grid-cols-12 md:gap-2">
            <div className="col-span-1 md:col-span-2">
              <Label className="mb-1 block text-xs text-gray-400">Discount Type</Label>
              <Select
                value={item.itemDiscountType ?? "flat"}
                onValueChange={(v: "flat" | "percentage") => compute({ itemDiscountType: v, itemDiscountValue: 0 })}
              >
                <SelectTrigger className="h-11 md:h-10"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="flat">Flat (₹)</SelectItem>
                  <SelectItem value="percentage">Percent (%)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="col-span-1 md:col-span-2">
              <Label className="mb-1 block text-xs text-gray-400">
                Discount {item.itemDiscountType === "percentage" ? "(%)" : "(₹)"}
              </Label>
              <Input
                className={fieldCls}
                type="number"
                inputMode="decimal"
                min={0}
                max={item.itemDiscountType === "percentage" ? 100 : undefined}
                value={item.itemDiscountValue ?? 0}
                onChange={(e) => compute({ itemDiscountValue: parseFloat(e.target.value) || 0 })}
              />
            </div>

            <div className="col-span-1 md:col-span-2">
              <Label className="mb-1 block text-xs text-gray-400">Disc. Amount</Label>
              <div className={`${readoutCls} bg-white font-medium text-red-500`}>
                −₹{(item.itemDiscountAmount ?? 0).toFixed(2)}
              </div>
            </div>

            <div className="hidden md:col-span-1 md:block" />

            <div className="col-span-1 md:col-span-2">
              <Label className="mb-1 block text-xs text-gray-400">Tax Rate (%)</Label>
              <Input
                className={fieldCls}
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                value={item.itemTaxRate ?? 0}
                onChange={(e) => compute({ itemTaxRate: parseFloat(e.target.value) || 0 })}
              />
            </div>

            <div className="col-span-1 md:col-span-2">
              <Label className="mb-1 block text-xs text-gray-400">Tax Amount</Label>
              <div className={`${readoutCls} bg-white font-medium text-green-600`}>
                +₹{(item.itemTaxAmount ?? 0).toFixed(2)}
              </div>
            </div>

            <div className="col-span-1 md:col-span-1">
              <Label className="mb-1 block text-xs text-gray-400">Order ID</Label>
              <Input
                className={fieldCls}
                placeholder="SKU"
                value={item.orderId}
                onChange={(e) => compute({ orderId: e.target.value })}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InvoiceItem;