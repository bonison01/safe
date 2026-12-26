// src/components/inventory/RestockDialog.tsx
// "Add stock" dialog: pick product → variant → location → quantity.
// Saved as a stock movement; the database also writes the stock-history entry.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import type { InventoryProduct } from "@/lib/inventoryData";
import { moveStock, inventoryErrorText } from "@/lib/inventoryData";
import { useCompany } from "@/hooks/useCompany";
import type { VariantRow } from "@/components/inventory/ProductFormDialog";

interface RestockDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialProductId: string;            // "" = nothing preselected
  products: InventoryProduct[];
  canEdit: boolean;
  storeLocations: string[];
  defaultLocation: string | null;
  parseVariants: (p: InventoryProduct) => VariantRow[];
  getVariantLabel: (v: VariantRow) => string;
  getVariantStockTotal: (v: VariantRow) => number;
  getProductTotalStock: (p: InventoryProduct) => number;
  onDone: () => void;                  // refetch products after a successful save
}

export function RestockDialog(props: RestockDialogProps) {
  const {
    open, onOpenChange, initialProductId, products, canEdit, storeLocations, defaultLocation,
    parseVariants, getVariantLabel, getVariantStockTotal, getProductTotalStock, onDone,
  } = props;

  const hasLocations = storeLocations.length > 0;
  const { locations } = useCompany();

  const [productId, setProductId] = useState("");
  const [variantIdx, setVariantIdx] = useState("");
  const [location, setLocation] = useState("");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Reset the form each time the dialog opens
  useEffect(() => {
    if (!open) return;
    const prod = products.find((p) => p.id === initialProductId);
    setProductId(initialProductId);
    setVariantIdx(prod && parseVariants(prod).length === 1 ? "0" : ""); // single variant → preselect
    setLocation(defaultLocation ?? storeLocations[0] ?? "");
    setQty("");
    setNote("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialProductId]);

  const product = products.find((p) => p.id === productId) ?? null;
  const variants = product ? parseVariants(product) : [];
  const qtyNum = parseInt(qty, 10);

  const handleSave = async () => {
    if (!canEdit) {
      toast({ title: "Access denied", description: "You don't have permission to edit inventory.", variant: "destructive" });
      return;
    }
    if (!product) return;
    if (!qtyNum || qtyNum <= 0) { toast({ title: "Enter a quantity greater than 0", variant: "destructive" }); return; }
    if (variantIdx === "") { toast({ title: "Choose a variant", variant: "destructive" }); return; }
    const loc = hasLocations ? location : (defaultLocation ?? "");
    if (!loc) { toast({ title: "Choose a location", variant: "destructive" }); return; }
    const variant = variants[Number(variantIdx)];
    const locationId = locations.find((l) => l.name === loc)?.id;
    if (!variant || !locationId) { toast({ title: "Something changed", description: "Close this and try again.", variant: "destructive" }); return; }

    const oldTotal = getProductTotalStock(product);
    setSaving(true);
    try {
      await moveStock(String(variant.id), locationId, "restock", qtyNum, note.trim() || null);
      toast({ title: "Stock added ✅", description: `${product.name}: ${oldTotal} → ${oldTotal + qtyNum}` });
      onOpenChange(false);
      onDone();
    } catch (e) {
      console.error(e);
      toast({ title: "Couldn't add stock", description: inventoryErrorText(e), variant: "destructive" });
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!saving) onOpenChange(o); }}>
      <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle>Add stock</DialogTitle>
          <DialogDescription>Increase the stock of an existing product. This is recorded in its edit history.</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-sm">Product</Label>
            <Select value={productId || undefined} onValueChange={(v) => {
              setProductId(v);
              const p = products.find((x) => x.id === v);
              setVariantIdx(p && parseVariants(p).length === 1 ? "0" : "");
            }}>
              <SelectTrigger className="h-10"><SelectValue placeholder="Select a product" /></SelectTrigger>
              <SelectContent className="max-h-72">
                {products.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {variants.length > 0 && (
            <div className="space-y-1.5">
              <Label className="text-sm">Variant</Label>
              <Select value={variantIdx || undefined} onValueChange={setVariantIdx}>
                <SelectTrigger className="h-10"><SelectValue placeholder="Select a variant" /></SelectTrigger>
                <SelectContent>
                  {variants.map((v, i) => (
                    <SelectItem key={i} value={String(i)}>
                      {getVariantLabel(v)} · {getVariantStockTotal(v)} in stock
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {hasLocations && (
            <div className="space-y-1.5">
              <Label className="text-sm">Location</Label>
              <Select value={location || undefined} onValueChange={setLocation}>
                <SelectTrigger className="h-10"><SelectValue placeholder="Select a location" /></SelectTrigger>
                <SelectContent>
                  {storeLocations.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="restock-qty" className="text-sm">Quantity to add</Label>
            <Input id="restock-qty" type="number" inputMode="numeric" min={1} value={qty}
              onChange={(e) => setQty(e.target.value)} className="h-10 text-base sm:text-sm" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="restock-note" className="text-sm">Note (optional)</Label>
            <Input id="restock-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. New delivery from supplier" className="h-10 text-base sm:text-sm" />
          </div>
        </div>

        <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" className="h-11" disabled={saving} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button className="h-11 bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]"
            disabled={saving || !productId || !(qtyNum > 0)} onClick={handleSave}>
            {saving ? "Adding…" : "Add stock"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}