// 📁 safesight/src/components/inventory/ProductHistoryDialog.tsx
// Everything that happened to ONE product (stock added, sold, edited, defect moves) with who,
// when and why. The same list as the Stock history tab, opened for one product.
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ExternalLink, History } from "lucide-react";
import type { InventoryProduct } from "@/lib/inventoryData";
import { InventoryChangesPanel, type InventoryChangesPanelProps } from "@/components/inventory/InventoryChangesPanel";

interface ProductHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: InventoryProduct | null;
  /** Stock now, across the locations this person can see */
  currentStock: number;
  /** Opens the full Stock history tab filtered to this product */
  onOpenFullHistory?: (productId: string) => void;
  /** Everything the history list needs except which product */
  panel: Omit<InventoryChangesPanelProps, "productId" | "onProductIdChange">;
}

export function ProductHistoryDialog({ open, onOpenChange, product, currentStock, onOpenFullHistory, panel }: ProductHistoryDialogProps) {
  if (!product) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[#132A20]">
            <History className="h-5 w-5 text-[#173B2E]" /> {product.name}
          </DialogTitle>
          <DialogDescription>
            History of this product · {currentStock} {product.unit || "unit"}(s) in stock now
          </DialogDescription>
        </DialogHeader>
        {onOpenFullHistory && (
          <div className="flex justify-end">
            <Button variant="outline" size="sm" className="h-9" onClick={() => onOpenFullHistory(product.id)}>
              <ExternalLink className="mr-1.5 h-4 w-4" /> Open in Stock history
            </Button>
          </div>
        )}
        <InventoryChangesPanel {...panel} productId={product.id} onProductIdChange={() => undefined} />
      </DialogContent>
    </Dialog>
  );
}
