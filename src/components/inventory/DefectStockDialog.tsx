// src/components/inventory/DefectStockDialog.tsx
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { AlertTriangle, ArrowRight, ArrowLeft, Trash2, PackagePlus, MapPin, History, List } from "lucide-react";
import type { VariantRow } from "@/components/inventory/ProductFormDialog";
import type { InventoryProduct } from "@/lib/inventoryData";
import { moveStock, inventoryErrorText } from "@/lib/inventoryData";
import { useCompany } from "@/hooks/useCompany";

export type DefectAction = "to_defect" | "to_normal" | "write_off" | "add";

export interface DefectStockRow {
  id: string;
  product_id: string;
  variant_id: string;
  location: string;
  quantity: number;
}

interface DefectLog {
  id: string;
  product_name: string | null;
  variant_label: string | null;
  location: string;
  action: DefectAction;
  quantity: number;
  reason: string | null;
  created_at: string;
}

/** Stable key for a variant: its id, or its position if it has none. '' for products without variants. */
export const variantKey = (v: VariantRow | undefined, index: number): string => {
  if (!v) return "";
  const id = (v as any).id;
  return id !== undefined && id !== null && String(id) !== "" ? String(id) : `idx:${index}`;
};

export const defectKey = (productId: string, variantId: string, location: string) =>
  `${productId}|${variantId}|${location}`;

const ACTIONS: { key: DefectAction; label: string; help: string; icon: typeof ArrowRight; cls: string }[] = [
  { key: "to_defect", label: "Normal → Defect", help: "Found damaged or not sellable. Moves units out of sellable stock.", icon: ArrowRight, cls: "bg-amber-500 hover:bg-amber-600" },
  { key: "to_normal", label: "Defect → Normal", help: "Repaired or re-checked. Moves units back into sellable stock.", icon: ArrowLeft, cls: "bg-emerald-600 hover:bg-emerald-700" },
  { key: "write_off", label: "Write off", help: "Thrown away or returned to supplier. Removes defect units for good.", icon: Trash2, cls: "bg-red-600 hover:bg-red-700" },
  { key: "add", label: "Received damaged", help: "Units that arrived already damaged. Adds to defect stock only.", icon: PackagePlus, cls: "bg-[#173B2E] hover:bg-[#0d251c]" },
];

const REASONS = ["Damaged", "Expired", "Manufacturing defect", "Customer return", "Wrong item", "Other"];

const ACTION_LABEL: Record<DefectAction, string> = {
  to_defect: "Normal → Defect",
  to_normal: "Defect → Normal",
  write_off: "Written off",
  add: "Received damaged",
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  products: InventoryProduct[];
  canEdit: boolean;
  storeLocations: string[];
  defaultLocation: string | null;
  /** Location on screen in Inventory ("all" or a location name) */
  viewLocation: string;
  initialProductId?: string;
  defectRows: DefectStockRow[];
  parseVariants: (p: InventoryProduct) => VariantRow[];
  getVariantLabel: (v: VariantRow) => string;
  getVariantQtyAt: (v: VariantRow, loc: string) => number;
  onDone: () => void;
}

export function DefectStockDialog({
  open, onOpenChange, products, canEdit, storeLocations, defaultLocation, viewLocation,
  initialProductId = "", defectRows, parseVariants, getVariantLabel, getVariantQtyAt, onDone,
}: Props) {
  const hasLocations = storeLocations.length > 0;
  const { locations } = useCompany();
  const [tab, setTab] = useState<"move" | "list" | "history">("move");

  // ── Move form ──
  const [productSearch, setProductSearch] = useState("");
  const [productId, setProductId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [location, setLocation] = useState("");
  const [action, setAction] = useState<DefectAction>("to_defect");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const [reasonNote, setReasonNote] = useState("");
  const [saving, setSaving] = useState(false);

  // ── List / history filters ──
  const [listLocation, setListLocation] = useState("all");
  const [logs, setLogs] = useState<DefectLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);

  const startLocation = () =>
    hasLocations ? (viewLocation !== "all" && storeLocations.includes(viewLocation) ? viewLocation : (defaultLocation ?? storeLocations[0])) : "";

  // Reset every time the dialog opens
  useEffect(() => {
    if (!open) return;
    setTab(canEdit ? "move" : "list");
    setProductSearch("");
    setProductId(initialProductId);
    setVariantId("");
    setLocation(startLocation());
    setAction("to_defect");
    setQty("");
    setReason("");
    setReasonNote("");
    setListLocation(hasLocations && viewLocation !== "all" ? viewLocation : "all");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const product = products.find((p) => p.id === productId) ?? null;
  const variants = useMemo(() => (product ? parseVariants(product) : []), [product, parseVariants]);
  const hasVariants = variants.length > 0;

  // Pick the first variant automatically; products without variants only live at the default location
  useEffect(() => {
    if (!product) { setVariantId(""); return; }
    if (hasVariants) {
      setVariantId((cur) => (variants.some((v, i) => variantKey(v, i) === cur) ? cur : variantKey(variants[0], 0)));
    } else {
      setVariantId("");
      if (hasLocations) setLocation(defaultLocation ?? storeLocations[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, variants.length]);

  const variantIndex = variants.findIndex((v, i) => variantKey(v, i) === variantId);
  const variant = variantIndex >= 0 ? variants[variantIndex] : undefined;

  const normalQty = !product
    ? 0
    : hasVariants
      ? (variant ? getVariantQtyAt(variant, hasLocations ? location : "all") : 0)
      : (!hasLocations || location === defaultLocation ? product.current_stock : 0);

  const defectByKey = useMemo(() => {
    const m = new Map<string, number>();
    defectRows.forEach((r) => m.set(defectKey(r.product_id, r.variant_id, r.location), r.quantity));
    return m;
  }, [defectRows]);

  const defectQty = product ? defectByKey.get(defectKey(product.id, hasVariants ? variantId : "", hasLocations ? location : "")) ?? 0 : 0;

  const qtyNum = parseInt(qty, 10);
  const maxQty = action === "to_defect" ? normalQty : action === "add" ? Infinity : defectQty;
  const needsReason = action !== "to_normal";

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = q ? products.filter((p) => p.name.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q)) : products;
    return list.slice(0, 200);
  }, [products, productSearch]);

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? "Deleted product";
  const variantLabelFor = (pid: string, vid: string) => {
    if (!vid) return "—";
    const p = products.find((x) => x.id === pid);
    if (!p) return vid;
    const vs = parseVariants(p);
    const i = vs.findIndex((v, idx) => variantKey(v, idx) === vid);
    return i >= 0 ? getVariantLabel(vs[i]) : "Removed variant";
  };

  // ── Submit ──
  const submit = async () => {
    if (!canEdit || !product) return;
    if (isNaN(qtyNum) || qtyNum <= 0) {
      toast({ title: "Enter a quantity", description: "Quantity must be more than 0.", variant: "destructive" });
      return;
    }
    if (qtyNum > maxQty) {
      toast({
        title: "Not enough stock",
        description: action === "to_defect" ? `Only ${normalQty} sellable unit(s) here.` : `Only ${defectQty} defect unit(s) here.`,
        variant: "destructive",
      });
      return;
    }
    if (needsReason && !reason) {
      toast({ title: "Choose a reason", description: "Say why these units are defective.", variant: "destructive" });
      return;
    }
    if (needsReason && reason === "Other" && reasonNote.trim().length < 3) {
      toast({ title: "Add details", description: "Describe the reason in the note.", variant: "destructive" });
      return;
    }
    const fullReason = needsReason
      ? [reason, reasonNote.trim()].filter(Boolean).join(" — ")
      : reasonNote.trim() || null;

    setSaving(true);
    const loc = hasLocations ? location : (defaultLocation ?? "");
    const locationId = locations.find((l) => l.name === loc)?.id;
    if (!variant || !locationId) {
      setSaving(false);
      toast({ title: "Choose a variant and location", variant: "destructive" });
      return;
    }
    try {
      await moveStock(String(variant.id), locationId, action, qtyNum, fullReason);
    } catch (e) {
      setSaving(false);
      toast({ title: "Couldn't move stock", description: inventoryErrorText(e), variant: "destructive" });
      return;
    }
    setSaving(false);
    toast({
      title: `${ACTION_LABEL[action]} ✅`,
      description: `${qtyNum} × ${product.name}${variant ? ` (${getVariantLabel(variant)})` : ""}${hasLocations ? ` at ${location}` : ""}`,
    });
    setQty("");
    setReasonNote("");
    onDone();
  };

  // Prefill the form from a row in the defect list
  const prefill = (r: DefectStockRow, a: DefectAction) => {
    setProductId(r.product_id);
    setTimeout(() => setVariantId(r.variant_id), 0); // after the auto-pick effect
    setLocation(r.location);
    setAction(a);
    setQty(String(r.quantity));
    setReason("");
    setTab("move");
  };

  // ── History ──
  // Defect moves are entries in inventory_history with source "defect"
  const fetchLogs = async () => {
    setLogsLoading(true);
    let q = supabase
      .from("inventory_history")
      .select("id, product_name, reason, changes, created_at")
      .eq("source", "defect")
      .order("created_at", { ascending: false })
      .limit(100);
    if (hasLocations && listLocation !== "all") q = q.contains("locations", [listLocation]);
    const { data, error } = await q;
    if (!error) {
      setLogs((data ?? []).map((r) => {
        const d = ((r.changes as any)?.defect ?? {}) as Record<string, any>;
        return {
          id: String(r.id), product_name: r.product_name, variant_label: d.variant_label ?? null,
          location: d.location ?? "", action: (d.action ?? "to_defect") as DefectAction,
          quantity: Number(d.qty) || 0, reason: r.reason, created_at: r.created_at,
        };
      }));
    }
    setLogsLoading(false);
  };

  useEffect(() => { if (open && tab === "history") fetchLogs(); /* eslint-disable-next-line */ }, [open, tab, listLocation]);

  const listRows = defectRows
    .filter((r) => r.quantity > 0 && (!hasLocations || listLocation === "all" || r.location === listLocation))
    .sort((a, b) => productName(a.product_id).localeCompare(productName(b.product_id)));
  const listTotal = listRows.reduce((s, r) => s + r.quantity, 0);

  const actionInfo = ACTIONS.find((a) => a.key === action)!;

  const LocationFilter = hasLocations ? (
    <Select value={listLocation} onValueChange={setListLocation}>
      <SelectTrigger className="h-10 w-full sm:w-[200px]"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All locations</SelectItem>
        {storeLocations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
      </SelectContent>
    </Select>
  ) : null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-3xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#132A20]">
            <AlertTriangle className="h-5 w-5 text-amber-500" /> Defect stock
          </DialogTitle>
          <DialogDescription>
            Damaged or non-saleable units, kept separately for each location. They are not counted as sellable stock.
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div role="tablist" className="inline-flex w-full rounded-xl bg-[#FAF8F3] p-1 ring-1 ring-black/10 sm:w-auto">
          {([
            ...(canEdit ? [["move", "Move stock", ArrowRight] as const] : []),
            ["list", `Defect stock (${defectRows.reduce((s, r) => s + r.quantity, 0)})`, List] as const,
            ["history", "History", History] as const,
          ]).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium sm:flex-none ${
                tab === key ? "bg-[#173B2E] text-white" : "text-[#132A20]/70 hover:bg-black/5"
              }`}
            >
              <Icon className="h-4 w-4" />{label}
            </button>
          ))}
        </div>

        {/* ── Move stock ── */}
        {tab === "move" && canEdit && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ACTIONS.map((a) => (
                <button
                  key={a.key}
                  type="button"
                  onClick={() => setAction(a.key)}
                  aria-pressed={action === a.key}
                  className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-sm font-medium ${
                    action === a.key ? `${a.cls} border-transparent text-white` : "border-black/10 bg-white text-[#132A20] hover:bg-black/[0.03]"
                  }`}
                >
                  <a.icon className="h-4 w-4" />{a.label}
                </button>
              ))}
            </div>
            <p className="rounded-lg bg-[#FAF8F3] px-3 py-2 text-xs text-[#132A20]/70">{actionInfo.help}</p>

            <div>
              <Label className="mb-1 block text-xs text-gray-500">Product <span className="text-red-500">*</span></Label>
              <Input
                placeholder="Search by name or SKU"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="mb-2 h-10"
              />
              <Select value={productId} onValueChange={setProductId}>
                <SelectTrigger className="h-11"><SelectValue placeholder="Select product" /></SelectTrigger>
                <SelectContent>
                  {filteredProducts.length === 0 && <div className="px-3 py-2 text-sm text-gray-400">No products match</div>}
                  {filteredProducts.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}{p.sku ? ` · ${p.sku}` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {hasVariants && (
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Variant <span className="text-red-500">*</span></Label>
                  <Select value={variantId} onValueChange={setVariantId}>
                    <SelectTrigger className="h-11"><SelectValue placeholder="Select variant" /></SelectTrigger>
                    <SelectContent>
                      {variants.map((v, i) => (
                        <SelectItem key={variantKey(v, i)} value={variantKey(v, i)}>{getVariantLabel(v)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {hasLocations && (
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Location <span className="text-red-500">*</span></Label>
                  <Select value={location} onValueChange={setLocation} disabled={!!product && !hasVariants}>
                    <SelectTrigger className="h-11"><SelectValue placeholder="Select location" /></SelectTrigger>
                    <SelectContent>
                      {storeLocations.map((l) => <SelectItem key={l} value={l}>{l}{l === defaultLocation ? " ★" : ""}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {product && !hasVariants && (
                    <p className="mt-1 text-[11px] text-gray-500">Products without variants keep stock at the default location.</p>
                  )}
                </div>
              )}
            </div>

            {product && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                  <p className="text-xs text-emerald-700">Sellable{hasLocations ? ` at ${location}` : ""}</p>
                  <p className="text-xl font-bold text-emerald-800">{normalQty}</p>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                  <p className="text-xs text-amber-700">Defect{hasLocations ? ` at ${location}` : ""}</p>
                  <p className="text-xl font-bold text-amber-800">{defectQty}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <Label className="mb-1 block text-xs text-gray-500">
                  Quantity <span className="text-red-500">*</span>
                  {product && maxQty !== Infinity && <span className="ml-1 text-gray-400">(max {maxQty})</span>}
                </Label>
                <Input
                  className="h-11" type="number" inputMode="numeric" min={1} step={1}
                  max={maxQty === Infinity ? undefined : maxQty}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="0"
                />
              </div>
              {needsReason && (
                <div>
                  <Label className="mb-1 block text-xs text-gray-500">Reason <span className="text-red-500">*</span></Label>
                  <Select value={reason} onValueChange={setReason}>
                    <SelectTrigger className="h-11"><SelectValue placeholder="Why are they defective?" /></SelectTrigger>
                    <SelectContent>
                      {REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <div>
              <Label className="mb-1 block text-xs text-gray-500">
                {needsReason ? "Details" : "Note"} {needsReason && reason === "Other" ? <span className="text-red-500">*</span> : <span className="text-gray-400">(optional)</span>}
              </Label>
              <Input
                className="h-11"
                placeholder={action === "to_normal" ? "e.g. Stitching repaired" : "e.g. Torn packaging, 2 pcs water damaged"}
                value={reasonNote}
                onChange={(e) => setReasonNote(e.target.value)}
              />
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button variant="outline" className="h-11" disabled={saving} onClick={() => onOpenChange(false)}>Close</Button>
              <Button
                className={`h-11 text-white ${actionInfo.cls}`}
                disabled={saving || !product || (hasVariants && !variant) || (hasLocations && !location) || (needsReason && !reason)}
                onClick={submit}
              >
                {saving ? "Saving…" : actionInfo.label}
              </Button>
            </div>
          </div>
        )}

        {/* ── Defect stock list ── */}
        {tab === "list" && (
          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              {LocationFilter}
              <p className="text-sm text-[#132A20]/70">
                <b className="text-amber-700">{listTotal}</b> defect unit{listTotal === 1 ? "" : "s"}
                {hasLocations && listLocation !== "all" ? ` at ${listLocation}` : ""}
              </p>
            </div>

            {listRows.length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-400">No defect stock{hasLocations && listLocation !== "all" ? ` at ${listLocation}` : ""}.</p>
            ) : (
              <>
                {/* Mobile */}
                <ul className="divide-y md:hidden">
                  {listRows.map((r) => (
                    <li key={r.id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-[#132A20]">{productName(r.product_id)}</p>
                          <p className="text-xs text-gray-500">
                            {variantLabelFor(r.product_id, r.variant_id)}
                            {hasLocations && <> · <MapPin className="inline h-3 w-3" /> {r.location}</>}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-bold text-amber-800">{r.quantity}</span>
                      </div>
                      {canEdit && (
                        <div className="mt-2 flex gap-2">
                          <Button size="sm" variant="outline" className="h-9 flex-1" onClick={() => prefill(r, "to_normal")}>
                            <ArrowLeft className="mr-1 h-3.5 w-3.5" /> To normal
                          </Button>
                          <Button size="sm" variant="outline" className="h-9 flex-1 text-red-600" onClick={() => prefill(r, "write_off")}>
                            <Trash2 className="mr-1 h-3.5 w-3.5" /> Write off
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>

                {/* Desktop */}
                <div className="hidden overflow-x-auto rounded-md border md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Product</TableHead>
                        <TableHead>Variant</TableHead>
                        {hasLocations && <TableHead>Location</TableHead>}
                        <TableHead className="text-right">Defect qty</TableHead>
                        {canEdit && <TableHead className="text-right">Actions</TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {listRows.map((r) => (
                        <TableRow key={r.id}>
                          <TableCell className="font-medium">{productName(r.product_id)}</TableCell>
                          <TableCell className="text-sm text-gray-600">{variantLabelFor(r.product_id, r.variant_id)}</TableCell>
                          {hasLocations && <TableCell className="text-sm">{r.location}</TableCell>}
                          <TableCell className="text-right font-bold text-amber-700">{r.quantity}</TableCell>
                          {canEdit && (
                            <TableCell className="space-x-1 whitespace-nowrap text-right">
                              <Button size="sm" variant="outline" className="h-8" onClick={() => prefill(r, "to_normal")}>
                                <ArrowLeft className="mr-1 h-3.5 w-3.5" /> To normal
                              </Button>
                              <Button size="sm" variant="outline" className="h-8 text-red-600" onClick={() => prefill(r, "write_off")}>
                                <Trash2 className="mr-1 h-3.5 w-3.5" /> Write off
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── History ── */}
        {tab === "history" && (
          <div className="space-y-3">
            {LocationFilter}
            {logsLoading ? (
              <p className="py-10 text-center text-sm text-gray-400">Loading…</p>
            ) : logs.length === 0 ? (
              <p className="py-10 text-center text-sm text-gray-400">No movements yet.</p>
            ) : (
              <ul className="divide-y rounded-md border">
                {logs.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-[#132A20]">
                        {l.product_name ?? "Product"}{l.variant_label ? ` · ${l.variant_label}` : ""}
                      </p>
                      <p className="text-xs text-gray-500">
                        {new Date(l.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                        {hasLocations && l.location ? ` · ${l.location}` : ""}
                        {l.reason ? ` · ${l.reason}` : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm font-bold ${
                        l.action === "to_normal" ? "text-emerald-700" : l.action === "write_off" ? "text-red-600" : "text-amber-700"
                      }`}>{l.quantity}</p>
                      <p className="text-[11px] text-gray-500">{ACTION_LABEL[l.action]}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}