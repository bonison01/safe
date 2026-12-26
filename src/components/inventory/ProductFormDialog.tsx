// src/components/inventory/ProductFormDialog.tsx
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { Plus, Upload, Camera, X, MapPin, AlertTriangle, ArrowRight, ArrowLeft, Lock, Globe2, RotateCcw, ScanBarcode, Wand2 } from "lucide-react";
import { normalizeBarcode, isValidBarcode, generateBarcode, findByBarcode, BARCODE_RULE_TEXT } from "@/lib/barcode";
import { BarcodeImage } from "@/components/inventory/BarcodeImage";
import { CameraScanDialog } from "@/components/inventory/CameraScanDialog";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { priceAt, cleanLocationPrices, type LocationPrice, type PriceField } from "@/lib/locationPricing";
import type { InventoryProduct } from "@/lib/inventoryData";
import { moveStock, inventoryErrorText } from "@/lib/inventoryData";
import { uploadImage } from "@/lib/storage";
import { useCompany } from "@/hooks/useCompany";
import type { DefectStockRow } from "@/components/inventory/DefectStockDialog";

const MAX_PHOTOS = 5;

// Sentinel values for the category dropdown (SelectItem can't have an empty value)
const NO_CATEGORY = "__none__";
const CUSTOM_CATEGORY = "__custom__";

// Maps file extensions to a safe MIME type, used when the browser gives a blank file.type
const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
};

// ── Business-type / variant-field domain types & config ──────────────────
// Lives here since the add/edit form is the primary consumer; Inventory.tsx
// imports these back for the business-type selector, CSV headers, etc.

export type FieldType = "text" | "select" | "number";

export interface VariantField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  placeholder?: string;
}

export interface BusinessTypeConfig {
  label: string;
  icon: string;
  variantFields: VariantField[];
  defaultVariant: Record<string, any>;
}

export interface VariantRow {
  id: string;
  stock_quantity: number;
  unit_price: number;
  cost_price: number;
  hsn_code: string;
  min_stock_level: number;
  stock_by_location?: Record<string, number>;
  /** Prices that differ per location; anything missing uses the normal price */
  price_by_location?: Record<string, LocationPrice>;
  [key: string]: any;
}

export const BUSINESS_TYPES: Record<string, BusinessTypeConfig> = {
  clothing: {
    label: "Clothing & Apparel",
    icon: "👕",
    variantFields: [
      { key: "size", label: "Size", type: "select", options: ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] },
      { key: "color", label: "Color", type: "select", options: ["Red", "Green", "Blue", "Black", "White", "Yellow", "Grey", "Brown", "Navy", "Pink"] },
      { key: "brand", label: "Brand", type: "text", placeholder: "Brand name" },
    ],
    defaultVariant: { size: "M", color: "Black", brand: "Unbranded" },
  },
  electronics: {
    label: "Electronics & Computers",
    icon: "💻",
    variantFields: [
      { key: "model", label: "Model", type: "text", placeholder: "e.g. iPhone 15 Pro" },
      { key: "storage", label: "Storage/RAM", type: "select", options: ["4GB", "8GB", "16GB", "32GB", "64GB", "128GB", "256GB", "512GB", "1TB"] },
      { key: "color", label: "Color/Finish", type: "text", placeholder: "e.g. Space Grey" },
      { key: "warranty", label: "Warranty", type: "select", options: ["No Warranty", "3 Months", "6 Months", "1 Year", "2 Years", "3 Years"] },
    ],
    defaultVariant: { model: "", storage: "8GB", color: "", warranty: "1 Year" },
  },
  food: {
    label: "Food & Grocery",
    icon: "🛒",
    variantFields: [
      { key: "weight", label: "Weight/Size", type: "text", placeholder: "e.g. 500g, 1kg" },
      { key: "flavor", label: "Flavor/Variant", type: "text", placeholder: "e.g. Mango, Plain" },
      { key: "pack_size", label: "Pack Size", type: "select", options: ["Single", "Pack of 2", "Pack of 6", "Pack of 12", "Bulk"] },
    ],
    defaultVariant: { weight: "", flavor: "", pack_size: "Single" },
  },
  furniture: {
    label: "Furniture & Home",
    icon: "🪑",
    variantFields: [
      { key: "material", label: "Material", type: "select", options: ["Wood", "Metal", "Plastic", "Fabric", "Leather", "Glass", "Marble"] },
      { key: "color", label: "Color/Finish", type: "text", placeholder: "e.g. Walnut Brown" },
      { key: "dimensions", label: "Dimensions", type: "text", placeholder: "e.g. 120x60x75 cm" },
    ],
    defaultVariant: { material: "Wood", color: "", dimensions: "" },
  },
  medicine: {
    label: "Medicine & Pharma",
    icon: "💊",
    variantFields: [
      { key: "dosage", label: "Dosage", type: "text", placeholder: "e.g. 500mg, 10ml" },
      { key: "form", label: "Form", type: "select", options: ["Tablet", "Capsule", "Syrup", "Injection", "Cream", "Drops", "Powder"] },
      { key: "pack_size", label: "Pack Size", type: "text", placeholder: "e.g. Strip of 10" },
      { key: "expiry_months", label: "Shelf Life (months)", type: "number", placeholder: "12" },
    ],
    defaultVariant: { dosage: "", form: "Tablet", pack_size: "", expiry_months: 12 },
  },
  custom: {
    label: "Custom / Other",
    icon: "⚙️",
    variantFields: [
      { key: "variant_name", label: "Variant Name", type: "text", placeholder: "e.g. Large, Red, 2024 Model" },
      { key: "spec1", label: "Spec 1", type: "text", placeholder: "Custom field" },
      { key: "spec2", label: "Spec 2", type: "text", placeholder: "Custom field" },
    ],
    defaultVariant: { variant_name: "", spec1: "", spec2: "" },
  },
};

// ── Form-local helpers ─────────────────────────────────────────────────

export interface ProductFormData {
  name: string;
  description: string;
  sku: string;
  unit_price: number;
  cost_price: number;
  rate: number; // internal only, never rendered on the public store
  current_stock: number;
  min_stock_level: number;
  max_stock_level: number;
  unit: string;
  category: string;
  barcode: string;
  hsn_code: string;
  photo_urls: string[];
  variants: VariantRow[];
}

function parsePhotoUrls(product: InventoryProduct | null): string[] {
  const raw = product?.photo_url;
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    return [raw];
  } catch {
    return [raw];
  }
}

function parseVariants(product: InventoryProduct | null): VariantRow[] {
  try {
    return product?.variants ? JSON.parse(product.variants) : [];
  } catch {
    return [];
  }
}

const DEFECT_REASONS = ["Damaged", "Expired", "Manufacturing defect", "Customer return", "Wrong item", "Other"];

interface DefectInputState {
  location: string;
  qty: string;
}

const blankFormData = (defaultVariant: VariantRow): ProductFormData => ({
  name: "", description: "", sku: "", unit_price: 0, cost_price: 0,
  rate: 0,
  current_stock: 0, min_stock_level: 0, max_stock_level: 0,
  unit: "piece", category: "", barcode: "", hsn_code: "",
  photo_urls: [],
  variants: [defaultVariant],
});

/** What the form needs to know about other products (barcode check + "already in inventory" card) */
export interface ExistingProduct {
  id: string;
  name: string;
  barcode?: string | null;
  sku?: string | null;
  category?: string | null;
  unit?: string | null;
  unit_price?: number | null;
  current_stock?: number | null;
  photo_url?: string | null;
}

const firstPhoto = (raw?: string | null): string | null => {
  if (!raw) return null;
  try { const p = JSON.parse(raw); return Array.isArray(p) ? p[0] ?? null : raw; } catch { return raw; }
};

interface ProductFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingProduct: InventoryProduct | null;
  config: BusinessTypeConfig; // raw business-type config (icon/label only)
  effectiveConfig: BusinessTypeConfig; // config + custom fields merged
  customFields: VariantField[];
  storeLocations: string[];
  categories: string[]; // company categories (+ any already used by products)
  isAdmin: boolean;
  saving?: boolean;
  onSave: (data: ProductFormData) => void | Promise<void>;
  onManageLocations: () => void;
  // ── Defect stock (edit mode only) ──
  defectRows?: DefectStockRow[];
  canEditDefect?: boolean;
  defaultLocation?: string | null;
  /** The company's own default location (where older stock without a location breakdown lives) */
  companyDefaultLocation?: string | null;
  /** Limited staff: only these locations are shown and editable. Other locations' stock is kept as is. */
  editableLocations?: string[];
  /** Called after a defect move is saved, so the page can refresh its numbers */
  onDefectChanged?: () => void;
  /** false for location-limited staff: they can only change stock and prices at their locations */
  canEditShared?: boolean;
  /** The company's products, to check a barcode isn't already used */
  existingProducts?: ExistingProduct[];
  /** Adding a product whose barcode is already in inventory → open that product instead */
  onOpenExisting?: (productId: string, action: "edit" | "add_stock") => void;
  /** New product only: barcode to fill in (e.g. scanned on the Inventory page) */
  initialBarcode?: string | null;
}

export function ProductFormDialog({
  open, onOpenChange, editingProduct, config, effectiveConfig, customFields,
  storeLocations, categories, isAdmin, saving, onSave, onManageLocations,
  defectRows = [], canEditDefect = false, defaultLocation = null, onDefectChanged,
  companyDefaultLocation = null, editableLocations, canEditShared = true, existingProducts = [], initialBarcode = null, onOpenExisting,
}: ProductFormDialogProps) {
  // Locations shown in the form (limited staff only see theirs; the rest is saved untouched)
  const shownLocs = editableLocations ?? storeLocations;
  const hiddenLocCount = storeLocations.length - shownLocs.length;
  const { locations } = useCompany();
  const [formData, setFormData] = useState<ProductFormData>(() => blankFormData(makeDefaultVariant()));
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [customCategory, setCustomCategory] = useState(false); // true = typing a new category
  // What the form is editing: "shared" (details for every location) or one location's stock & prices
  const [scope, setScope] = useState<string>("shared");
  const photoInputRef = useRef<HTMLInputElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const [barcodeCamOpen, setBarcodeCamOpen] = useState(false);
  // "This product is already in your inventory" (new products only)
  const [dupProduct, setDupProduct] = useState<ExistingProduct | null>(null);
  const dismissedDupRef = useRef(""); // don't ask again for a code the person already dismissed

  // ── Defect stock state (one small form per variant, always visible) ──
  const [defectInputs, setDefectInputs] = useState<Record<string, DefectInputState>>({});
  const [defectSavingId, setDefectSavingId] = useState<string | null>(null);
  // "Why are these units defective?" prompt
  const [reasonFor, setReasonFor] = useState<VariantRow | null>(null);
  const [reasonChoice, setReasonChoice] = useState("");
  const [reasonDetails, setReasonDetails] = useState("");

  // ── Location helpers ──────────────────────────────────
  function normalizeVariantLocations(variant: VariantRow): VariantRow {
    if (storeLocations.length === 0) return variant;
    const existing = variant.stock_by_location || {};
    const hasAny = Object.keys(existing).length > 0;
    const filled: Record<string, number> = {};
    // Older stock without a location breakdown belongs to the company's default location
    const legacyLoc = companyDefaultLocation && storeLocations.includes(companyDefaultLocation) ? companyDefaultLocation : storeLocations[0];
    storeLocations.forEach((loc) => {
      filled[loc] = hasAny ? (existing[loc] ?? 0) : (loc === legacyLoc ? (variant.stock_quantity || 0) : 0);
    });
    return { ...variant, stock_by_location: filled };
  }

  function makeDefaultVariant(): VariantRow {
    return normalizeVariantLocations({
      id: Date.now().toString() + Math.random(),
      stock_quantity: 0, unit_price: 0, cost_price: 0, hsn_code: "", min_stock_level: 0,
      ...effectiveConfig.defaultVariant,
    });
  }

  // ── Initialize / reset form whenever the dialog opens ──
  useEffect(() => {
    if (!open) return;
    setCustomCategory(false);
    setDefectInputs({});
    setDupProduct(null);
    dismissedDupRef.current = "";
    setScope(canEditShared || shownLocs.length === 0
      ? "shared"
      : (defaultLocation && shownLocs.includes(defaultLocation) ? defaultLocation : shownLocs[0]));
    setReasonFor(null);
    if (editingProduct) {
      const variants = parseVariants(editingProduct).map(normalizeVariantLocations);
      setFormData({
        name: editingProduct.name, description: editingProduct.description || "", sku: editingProduct.sku || "",
        unit_price: editingProduct.unit_price, cost_price: editingProduct.cost_price || 0,
        rate: (editingProduct as any).rate || 0,
        current_stock: editingProduct.current_stock, min_stock_level: editingProduct.min_stock_level,
        max_stock_level: editingProduct.max_stock_level || 0, unit: editingProduct.unit,
        category: editingProduct.category || "", barcode: editingProduct.barcode || "",
        hsn_code: (editingProduct as any).hsn_code || "",
        photo_urls: parsePhotoUrls(editingProduct),
        variants: variants.length > 0 ? variants : [makeDefaultVariant()],
      });
    } else {
      setFormData({ ...blankFormData(makeDefaultVariant()), barcode: normalizeBarcode(initialBarcode) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingProduct]);

  // Total over the locations shown in the form
  const shownTotal = (variant: VariantRow): number =>
    editableLocations
      ? shownLocs.reduce((s, l) => s + (Number(variant.stock_by_location?.[l] ?? 0) || 0), 0)
      : getVariantStockTotal(variant);

  const getVariantStockTotal = (variant: VariantRow): number => {
    if (storeLocations.length > 0 && variant.stock_by_location && Object.keys(variant.stock_by_location).length > 0) {
      return Object.values(variant.stock_by_location).reduce((s, q) => s + (Number(q) || 0), 0);
    }
    return variant.stock_quantity || 0;
  };

  const addVariant = () => setFormData((p) => ({ ...p, variants: [...p.variants, makeDefaultVariant()] }));
  const updateVariant = (id: string, updates: Partial<VariantRow>) =>
    setFormData((p) => ({ ...p, variants: p.variants.map((v) => (v.id === id ? { ...v, ...updates } : v)) }));
  const removeVariant = (id: string) =>
    setFormData((p) => (p.variants.length === 1 ? p : { ...p, variants: p.variants.filter((v) => v.id !== id) }));

  const updateVariantLocationStock = (variantId: string, location: string, qty: number) => {
    setFormData((p) => ({
      ...p,
      variants: p.variants.map((v) => {
        if (v.id !== variantId) return v;
        const stock_by_location = { ...(v.stock_by_location || {}), [location]: qty };
        const stock_quantity = Object.values(stock_by_location).reduce((s, q) => s + (Number(q) || 0), 0);
        return { ...v, stock_by_location, stock_quantity };
      }),
    }));
  };

  // Set (or clear, when blank) a price for one location
  const updateLocationPrice = (variantId: string, location: string, field: PriceField, raw: string) => {
    setFormData((p) => ({
      ...p,
      variants: p.variants.map((v) => {
        if (v.id !== variantId) return v;
        const map = { ...(v.price_by_location || {}) };
        const cur = { ...(map[location] || {}) };
        if (raw === "" || isNaN(Number(raw))) delete cur[field]; else cur[field] = Number(raw);
        if (Object.keys(cur).length) map[location] = cur; else delete map[location];
        return { ...v, price_by_location: map };
      }),
    }));
  };
  const resetLocationPrices = (variantId: string, location: string) =>
    setFormData((p) => ({
      ...p,
      variants: p.variants.map((v) => {
        if (v.id !== variantId) return v;
        const map = { ...(v.price_by_location || {}) };
        delete map[location];
        return { ...v, price_by_location: map };
      }),
    }));
  const money = (x: number) => `₹${(Number(x) || 0).toLocaleString("en-IN")}`;

  // ── Defect stock helpers ───────────────────────────────
  const hasLocs = storeLocations.length > 0;
  // Variants that already exist in the database (new, unsaved variants can't hold defect stock yet)
  const savedVariantIds = new Set(parseVariants(editingProduct).map((v) => String(v.id)));
  const pickDefaultLoc = () =>
    hasLocs ? (defaultLocation && shownLocs.includes(defaultLocation) ? defaultLocation : (shownLocs[0] ?? "")) : "";

  const defectQtyAt = (variantId: string, loc: string) =>
    defectRows.find((r) => r.product_id === editingProduct?.id && r.variant_id === String(variantId) && r.location === loc)?.quantity ?? 0;
  const defectTotal = (variantId: string) =>
    defectRows
      .filter((r) => r.product_id === editingProduct?.id && r.variant_id === String(variantId))
      .reduce((s, r) => s + r.quantity, 0);
  const sellableInForm = (v: VariantRow, loc: string) =>
    hasLocs ? Number(v.stock_by_location?.[loc] ?? 0) || 0 : (v.stock_quantity || 0);
  const variantLabel = (v: VariantRow) =>
    effectiveConfig.variantFields.map((f) => v[f.key]).filter(Boolean).slice(0, 3).join(" / ") || "Default";

  const getDefectInput = (variantId: string): DefectInputState =>
    defectInputs[variantId] ?? { location: pickDefaultLoc(), qty: "" };
  const setDefectInput = (variantId: string, patch: Partial<DefectInputState>) =>
    setDefectInputs((prev) => ({ ...prev, [variantId]: { ...getDefectInput(variantId), ...prev[variantId], ...patch } }));

  // Returns the qty/location if the move is allowed, otherwise shows why and returns null
  const validateDefectMove = (v: VariantRow, action: "to_defect" | "to_normal") => {
    const input = getDefectInput(v.id);
    const qty = parseInt(input.qty, 10);
    const loc = hasLocs ? input.location : "";
    if (hasLocs && !loc) {
      toast({ title: "Choose a location", variant: "destructive" });
      return null;
    }
    if (isNaN(qty) || qty <= 0) {
      toast({ title: "Enter the number of units", description: "Quantity must be more than 0.", variant: "destructive" });
      return null;
    }
    const available = action === "to_defect" ? sellableInForm(v, loc) : defectQtyAt(v.id, loc);
    if (qty > available) {
      toast({
        title: "Not enough stock",
        description: action === "to_defect"
          ? `Only ${available} sellable unit(s)${hasLocs ? ` at ${loc}` : ""}.`
          : `Only ${available} defect unit(s)${hasLocs ? ` at ${loc}` : ""}.`,
        variant: "destructive",
      });
      return null;
    }
    return { qty, loc };
  };

  // Step 1 of "Move to defect": check the numbers, then ask why
  const askDefectReason = (v: VariantRow) => {
    if (!validateDefectMove(v, "to_defect")) return;
    setReasonChoice("");
    setReasonDetails("");
    setReasonFor(v);
  };

  const reasonText = () => [reasonChoice, reasonDetails.trim()].filter(Boolean).join(" — ");
  const reasonValid = !!reasonChoice && (reasonChoice !== "Other" || reasonDetails.trim().length >= 3);

  const submitDefect = async (v: VariantRow, action: "to_defect" | "to_normal", reason: string | null) => {
    if (!editingProduct || !canEditDefect) return false;
    const checked = validateDefectMove(v, action);
    if (!checked) return false;
    const { qty, loc } = checked;

    setDefectSavingId(v.id);
    const locName = loc || (companyDefaultLocation ?? storeLocations[0] ?? "");
    const locationId = locations.find((l) => l.name === locName)?.id;
    let failed: string | null = locationId ? null : "Choose a location";
    if (locationId) {
      try { await moveStock(String(v.id), locationId, action, qty, reason); }
      catch (e) { failed = inventoryErrorText(e); }
    }
    setDefectSavingId(null);
    if (failed) {
      toast({ title: "Couldn't move stock", description: failed, variant: "destructive" });
      return false;
    }

    // Keep the form's stock in step with the database, so "Update Product" doesn't undo the move
    const delta = action === "to_defect" ? -qty : qty;
    const next = Math.max(0, sellableInForm(v, loc) + delta);
    if (hasLocs) updateVariantLocationStock(v.id, loc, next);
    else updateVariant(v.id, { stock_quantity: next });
    // The saved stock moved too: shift the form's starting point so "Update Product" doesn't repeat it
    setFormData((p) => ({
      ...p,
      variants: p.variants.map((x) => x.id !== v.id || !x.stock_base_by_location ? x : {
        ...x, stock_base_by_location: { ...x.stock_base_by_location, [locName]: (Number(x.stock_base_by_location[locName]) || 0) + delta },
      }),
    }));

    toast({
      title: action === "to_defect" ? "Moved to defect stock ✅" : "Moved back to sellable stock ✅",
      description: `${qty} × ${variantLabel(v)}${hasLocs ? ` at ${loc}` : ""}${reason && action === "to_defect" ? ` · ${reason}` : ""}`,
    });
    setDefectInput(v.id, { qty: "" });
    onDefectChanged?.();
    return true;
  };

  // Step 2: reason given → save
  const confirmDefectReason = async () => {
    if (!reasonFor || !reasonValid) return;
    const ok = await submitDefect(reasonFor, "to_defect", reasonText());
    if (ok) setReasonFor(null);
  };

  // ── Multi-photo upload ─────────────────────────────────
  const handlePhotoUpload = async (files: FileList) => {
    const remaining = MAX_PHOTOS - formData.photo_urls.length;
    if (remaining <= 0) {
      toast({ title: "Limit reached", description: `Max ${MAX_PHOTOS} photos per product.`, variant: "destructive" });
      return;
    }
    const toUpload = Array.from(files).slice(0, remaining);
    setUploadingPhoto(true);
    const uploaded: string[] = [];
    for (const file of toUpload) {
      // Some files (AirDrop, screenshots) arrive with an empty file.type — fall back to the extension
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      const contentType = file.type || EXT_TO_MIME[ext] || "";

      if (!contentType.startsWith("image/")) {
        toast({ title: `${file.name} is not an image`, variant: "destructive" });
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast({ title: `${file.name} too large`, description: "Max 5MB per photo.", variant: "destructive" });
        continue;
      }
      try {
        // Public "branding" bucket, products/ folder (PNG, JPG or WebP)
        const typed = file.type ? file : new File([file], file.name, { type: contentType });
        uploaded.push(await uploadImage(typed, "products", { maxMb: 5, name: "product" }));
      } catch (err: any) {
        console.error("Photo upload failed:", err);
        toast({
          title: `Failed to upload ${file.name}`,
          description: err?.message || "Unknown storage error",
          variant: "destructive",
        });
      }
    }
    if (uploaded.length) {
      setFormData((p) => ({ ...p, photo_urls: [...p.photo_urls, ...uploaded] }));
      toast({ title: `${uploaded.length} photo${uploaded.length > 1 ? "s" : ""} uploaded ✅` });
    }
    setUploadingPhoto(false);
  };

  const removePhoto = (index: number) =>
    setFormData((p) => ({ ...p, photo_urls: p.photo_urls.filter((_, i) => i !== index) }));

  // ── Field renderer ─────────────────────────────────────
  const renderVariantField = (field: VariantField, variant: VariantRow) => {
    if (field.type === "select" && field.options) {
      return (
        <Select value={variant[field.key] ?? ""} onValueChange={(v) => updateVariant(variant.id, { [field.key]: v })}>
          <SelectTrigger className="h-8 text-sm"><SelectValue placeholder={`Select ${field.label}`} /></SelectTrigger>
          <SelectContent>{field.options.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
        </Select>
      );
    }
    return (
      <Input
        type={field.type === "number" ? "number" : "text"}
        className="h-8 text-sm"
        placeholder={field.placeholder}
        value={variant[field.key] ?? ""}
        onChange={(e) => updateVariant(variant.id, { [field.key]: field.type === "number" ? parseFloat(e.target.value) || 0 : e.target.value })}
      />
    );
  };

  // ── Barcode ────────────────────────────────────────────
  const barcodeCode = normalizeBarcode(formData.barcode);
  const barcodeClash = barcodeCode
    ? findByBarcode(existingProducts.filter((p) => p.id !== editingProduct?.id), barcodeCode)
    : undefined;
  const barcodeProblem = !barcodeCode
    ? null
    : !isValidBarcode(barcodeCode)
      ? BARCODE_RULE_TEXT
      : barcodeClash
        ? `Already used by “${barcodeClash.name}”. Each product needs its own barcode.`
        : null;

  const setBarcode = (raw: string) => setFormData((p) => ({ ...p, barcode: normalizeBarcode(raw) }));

  // New product + barcode that another product already has → offer to open that product
  const checkDuplicate = (raw: string) => {
    if (editingProduct) return;
    const code = normalizeBarcode(raw);
    if (!code || dismissedDupRef.current === code.toLowerCase()) return;
    const match = findByBarcode(existingProducts, code);
    if (match) setDupProduct(match);
  };
  // Scanned or picked → set it and check straight away
  const setBarcodeAndCheck = (raw: string) => { setBarcode(raw); checkDuplicate(raw); };

  // Typed by hand → check once the person stops typing for a moment
  useEffect(() => {
    if (!open || editingProduct || !barcodeCode) return;
    const t = setTimeout(() => checkDuplicate(barcodeCode), 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barcodeCode, open, editingProduct]);

  const dismissDuplicate = () => {
    if (dupProduct) dismissedDupRef.current = normalizeBarcode(barcodeCode).toLowerCase();
    setDupProduct(null);
  };
  const openExisting = (action: "edit" | "add_stock") => {
    if (!dupProduct || !onOpenExisting) return;
    const id = dupProduct.id;
    setDupProduct(null);
    onOpenExisting(id, action);
  };
  const useDifferentBarcode = () => {
    setDupProduct(null);
    setBarcode("");
    setTimeout(() => barcodeInputRef.current?.focus(), 50);
  };
  // Has the person already filled in anything that would be lost by leaving this form?
  const formHasInput = !!(formData.name.trim() || formData.description.trim() || formData.sku.trim() || formData.photo_urls.length);
  const generateNewBarcode = () => {
    setBarcode(generateBarcode(existingProducts.map((p) => p.barcode)));
    barcodeInputRef.current?.focus();
  };

  // A USB/Bluetooth scanner used while the form is open (and no text box is focused) fills the barcode
  useBarcodeScanner((code) => {
    setBarcodeAndCheck(code);
    toast({ title: "Barcode scanned", description: normalizeBarcode(code) });
  }, { enabled: open && canEditShared && scope === "shared" && !barcodeCamOpen && !reasonFor && !dupProduct });

  const handleSave = () => {
    if (!formData.name.trim()) return;
    if (barcodeProblem) {
      toast({ title: "Barcode problem", description: barcodeProblem, variant: "destructive" });
      setScope("shared");
      setTimeout(() => barcodeInputRef.current?.focus(), 50);
      return;
    }
    onSave({
      ...formData,
      variants: formData.variants.map((v) => {
        const price_by_location = cleanLocationPrices(v.price_by_location);
        const { price_by_location: _drop, ...rest } = v;
        return price_by_location ? { ...rest, price_by_location } : rest;
      }) as VariantRow[],
    });
  };
  const inLocation = scope !== "shared" && storeLocations.length > 0;
  // The company's default location. Its price IS the normal price (used anywhere without its own price).
  const defaultLoc = companyDefaultLocation && storeLocations.includes(companyDefaultLocation)
    ? companyDefaultLocation : (storeLocations[0] ?? null);
  // On the default location's tab, all-location users edit the normal price directly.
  // Location-limited staff can't change the normal price, so they set the default location's own price instead.
  const editsBasePrice = inLocation && scope === defaultLoc && canEditShared;

  const handleManageLocations = () => {
    onOpenChange(false);
    setTimeout(() => onManageLocations(), 150);
  };

  // If the product already has a category that isn't in the list (old data), keep it selectable.
  const categoryOptions =
    formData.category && !categories.some((c) => c.toLowerCase() === formData.category.toLowerCase())
      ? [formData.category, ...categories]
      : categories;

  const handleCategorySelect = (v: string) => {
    if (v === CUSTOM_CATEGORY) {
      setCustomCategory(true);
      setFormData((p) => ({ ...p, category: "" }));
    } else if (v === NO_CATEGORY) {
      setFormData((p) => ({ ...p, category: "" }));
    } else {
      setFormData((p) => ({ ...p, category: v }));
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editingProduct ? "Edit Product" : "Add New Product"}</DialogTitle>
          <DialogDescription>
            {config.icon} {config.label}
            {customFields.length > 0 && ` + ${customFields.length} custom field${customFields.length > 1 ? "s" : ""}`}
            {" — "}variant fields: {effectiveConfig.variantFields.map((f) => f.label).join(", ")}
          </DialogDescription>
        </DialogHeader>

        {/* ── What am I editing? ── */}
        {storeLocations.length > 0 && (
          <div className="rounded-xl border border-black/10 bg-[#FAF8F3] p-2.5">
            <p className="mb-2 px-0.5 text-xs font-semibold text-[#132A20]/70">Editing</p>
            <div role="tablist" aria-label="Editing scope" className="flex gap-1.5 overflow-x-auto pb-0.5">
              {canEditShared && (
                <button type="button" role="tab" aria-selected={scope === "shared"} onClick={() => setScope("shared")}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                    scope === "shared" ? "bg-[#173B2E] text-white" : "bg-white text-[#132A20]/70 ring-1 ring-black/10 hover:bg-black/[0.03]"}`}>
                  <Globe2 className="h-3.5 w-3.5" /> All locations
                </button>
              )}
              {shownLocs.map((loc) => {
                const custom = formData.variants.some((v) => v.price_by_location?.[loc] && Object.keys(v.price_by_location[loc]).length > 0);
                return (
                  <button key={loc} type="button" role="tab" aria-selected={scope === loc} onClick={() => setScope(loc)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                      scope === loc ? "bg-[#173B2E] text-white" : "bg-white text-[#132A20]/70 ring-1 ring-black/10 hover:bg-black/[0.03]"}`}>
                    <MapPin className="h-3.5 w-3.5" /> {loc}
                    {loc === defaultLoc && <span className={scope === loc ? "text-[#F2C14E]" : "text-[#E0AF3A]"} aria-label="default location">★</span>}
                    {custom && <span className={`h-1.5 w-1.5 rounded-full ${scope === loc ? "bg-[#F2C14E]" : "bg-[#E0AF3A]"}`} aria-label="has its own prices" />}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 px-0.5 text-[11px] leading-snug text-[#132A20]/55">
              {inLocation
                ? (editsBasePrice
                  ? <><b className="text-[#132A20]/80">{scope}</b> is your default location: its prices are the normal prices, used at every location that has no price of its own.</>
                  : <>Stock and prices here apply to <b className="text-[#132A20]/80">{scope}</b> only. Leave a price blank to use the {defaultLoc ? <>default location's price ({defaultLoc})</> : "normal price"}.</>)
                : <>Name, photos and variants apply to every location. Prices below are for {defaultLoc ? <b className="text-[#132A20]/80">{defaultLoc} (default)</b> : "all locations"}{defaultLoc ? " and any location without its own price" : ""}.</>}
            </p>
          </div>
        )}
        {!canEditShared && (
          <p className="flex items-start gap-2 rounded-xl bg-sky-50 px-3 py-2 text-xs text-sky-800">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            You can change stock and prices for your location{shownLocs.length === 1 ? "" : "s"} only. Name, photos, variants and normal prices are set by someone with access to all locations.
          </p>
        )}

        {/* ── One location: its stock and prices for each variant ── */}
        {inLocation && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline gap-x-2 rounded-xl border border-black/[0.06] bg-white px-3 py-2 text-sm">
              <span className="font-semibold text-[#132A20]">{formData.name || "New product"}</span>
              {formData.category && <span className="text-xs text-[#132A20]/50">{formData.category}</span>}
              <span className="text-xs text-[#132A20]/50">· {formData.unit}</span>
            </div>
            {formData.variants.map((variant, index) => {
              const eff = priceAt(variant, scope);
              // Default location (all-location users): the inputs ARE the normal price
              const own: LocationPrice = editsBasePrice
                ? { unit_price: variant.unit_price, cost_price: variant.cost_price, min_stock_level: variant.min_stock_level }
                : (variant.price_by_location?.[scope] || {});
              const hasOwn = !editsBasePrice && Object.keys(own).length > 0;
              const setPrice = (f: PriceField, raw: string) =>
                editsBasePrice
                  ? updateVariant(variant.id, { [f]: raw === "" ? 0 : (f === "min_stock_level" ? parseInt(raw) || 0 : parseFloat(raw) || 0) })
                  : updateLocationPrice(variant.id, scope, f, raw);
              const qty = Number(variant.stock_by_location?.[scope] ?? 0) || 0;
              return (
                <div key={variant.id} className="rounded-xl border border-black/10 bg-white p-3.5">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold text-[#132A20]">
                      <span className="mr-1.5 text-xs font-normal text-[#132A20]/45">#{index + 1}</span>{variantLabel(variant)}
                    </p>
                    {editsBasePrice ? (
                      variant.price_by_location?.[scope] && Object.keys(variant.price_by_location[scope]).length > 0 ? (
                        <button type="button" onClick={() => resetLocationPrices(variant.id, scope)}
                          title="Someone set a separate price for this location. Remove it so the normal price applies here."
                          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 hover:bg-amber-200">
                          <RotateCcw className="h-3 w-3" /> Separate {scope} price {money(eff.unit_price)} set · remove
                        </button>
                      ) : (
                        <span className="shrink-0 rounded-full bg-[#F2C14E]/25 px-2 py-0.5 text-[11px] font-medium text-[#132A20]">★ Default location · normal price</span>
                      )
                    ) : hasOwn ? (
                      <button type="button" onClick={() => resetLocationPrices(variant.id, scope)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#F2C14E]/25 px-2 py-0.5 text-[11px] font-medium text-[#132A20] hover:bg-[#F2C14E]/40">
                        <RotateCcw className="h-3 w-3" /> Use {defaultLoc ?? "normal"} prices
                      </button>
                    ) : (
                      <span className="shrink-0 rounded-full bg-black/[0.04] px-2 py-0.5 text-[11px] text-[#132A20]/55">Same as {defaultLoc ?? "normal"}</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
                    <div>
                      <Label className="mb-1 block text-xs">Stock at {scope}</Label>
                      <Input type="number" min={0} inputMode="numeric" className="h-9 font-semibold" value={qty}
                        onChange={(e) => updateVariantLocationStock(variant.id, scope, parseInt(e.target.value) || 0)} />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Selling price (₹)</Label>
                      <Input type="number" step="0.01" min={0} inputMode="decimal" className={`h-9 ${!editsBasePrice && own.unit_price !== undefined ? "border-[#E0AF3A] bg-[#F2C14E]/10 font-semibold" : ""}`}
                        placeholder={`${defaultLoc ? `${defaultLoc}: ` : "Normal "}${money(variant.unit_price)}`} value={own.unit_price ?? ""}
                        onChange={(e) => setPrice("unit_price", e.target.value)} />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Cost price (₹)</Label>
                      <Input type="number" step="0.01" min={0} inputMode="decimal" className={`h-9 ${!editsBasePrice && own.cost_price !== undefined ? "border-[#E0AF3A] bg-[#F2C14E]/10 font-semibold" : ""}`}
                        placeholder={`${defaultLoc ? `${defaultLoc}: ` : "Normal "}${money(variant.cost_price)}`} value={own.cost_price ?? ""}
                        onChange={(e) => setPrice("cost_price", e.target.value)} />
                    </div>
                    <div>
                      <Label className="mb-1 block text-xs">Low-stock alert at</Label>
                      <Input type="number" min={0} inputMode="numeric" className={`h-9 ${!editsBasePrice && own.min_stock_level !== undefined ? "border-[#E0AF3A] bg-[#F2C14E]/10 font-semibold" : ""}`}
                        placeholder={`${defaultLoc ? `${defaultLoc}: ` : "Normal "}${variant.min_stock_level || 0}`} value={own.min_stock_level ?? ""}
                        onChange={(e) => setPrice("min_stock_level", e.target.value)} />
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-[#132A20]/50">
                    Sells at <b className="text-[#132A20]/80">{money(eff.unit_price)}</b> in {scope}
                    {eff.cost_price > 0 && <> · margin {money(eff.unit_price - eff.cost_price)}</>}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        <div className={`${inLocation ? "hidden" : "grid"} grid-cols-1 gap-4 md:grid-cols-2`}>
        <fieldset disabled={!canEditShared} className="contents">

          {/* Multi-Photo Upload */}
          <div className="md:col-span-2">
            <Label className="mb-2 block">
              Product Photos
              <span className="ml-2 text-xs text-gray-400 font-normal">
                {formData.photo_urls.length}/{MAX_PHOTOS} — first photo is shown as the thumbnail
              </span>
            </Label>
            <div className="space-y-3">
              {formData.photo_urls.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {formData.photo_urls.map((url, i) => (
                    <div key={i} className="relative group">
                      <img src={url} alt={`Product photo ${i + 1}`} className="w-20 h-20 object-cover rounded-xl border border-gray-200 shadow-sm" />
                      {i === 0 && <span className="absolute bottom-0 left-0 right-0 bg-black/50 text-white text-[10px] text-center rounded-b-xl py-0.5 pointer-events-none">Main</span>}
                      <button type="button" onClick={() => removePhoto(i)} className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center hover:bg-red-600 opacity-0 group-hover:opacity-100 transition-opacity shadow">
                        <X className="w-3 h-3 text-white" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {formData.photo_urls.length < MAX_PHOTOS && (
                <div className="flex items-center gap-3">
                  <div className="w-20 h-20 border-2 border-dashed border-gray-300 rounded-xl flex flex-col items-center justify-center bg-gray-50 cursor-pointer hover:border-green-400 hover:bg-green-50 transition-colors shrink-0" onClick={() => canEditShared && photoInputRef.current?.click()}>
                    <Camera className="w-6 h-6 text-gray-400" />
                    <span className="text-xs text-gray-400 mt-1">Add</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Button type="button" variant="outline" size="sm" onClick={() => photoInputRef.current?.click()} disabled={uploadingPhoto}>
                      <Upload className="w-4 h-4 mr-2" />{uploadingPhoto ? "Uploading…" : "Upload Photos"}
                    </Button>
                    <p className="text-xs text-gray-400">JPG, PNG up to 5MB each · Max {MAX_PHOTOS} photos · Select multiple at once</p>
                  </div>
                  <input ref={photoInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { if (e.target.files?.length) handlePhotoUpload(e.target.files); e.target.value = ""; }} />
                </div>
              )}
            </div>
          </div>

          {/* Basic info */}
          <div>
            <Label>Product Name *</Label>
            <Input value={formData.name} onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))} placeholder="Enter product name" />
          </div>
          <div>
            <Label>SKU / Code</Label>
            <Input value={formData.sku} onChange={(e) => setFormData((p) => ({ ...p, sku: e.target.value }))} placeholder="Optional" />
          </div>

          {/* Barcode: scan / type / generate (empty = created automatically on save) */}
          <div className="md:col-span-2">
            <Label htmlFor="product-barcode" className="flex items-center gap-1.5">
              <ScanBarcode className="h-4 w-4 text-[#173B2E]" /> Barcode
            </Label>
            <div className="mt-1 flex gap-2">
              <Input
                id="product-barcode"
                ref={barcodeInputRef}
                value={formData.barcode}
                onChange={(e) => setBarcode(e.target.value)}
                // Scanners press Enter after the code: check it right away, and keep Enter from doing anything else
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); checkDuplicate(formData.barcode); } }}
                onBlur={() => checkDuplicate(formData.barcode)}
                placeholder="Scan, type, or leave empty"
                autoComplete="off"
                aria-invalid={!!barcodeProblem}
                aria-describedby="product-barcode-hint"
                className={`min-w-0 flex-1 font-mono ${barcodeProblem ? "border-red-400 focus-visible:ring-red-300" : ""}`}
              />
              <Button type="button" variant="outline" onClick={() => setBarcodeCamOpen(true)} aria-label="Scan barcode with camera" title="Scan with camera">
                <Camera className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Scan</span>
              </Button>
              <Button type="button" variant="outline" onClick={generateNewBarcode} aria-label="Generate a new barcode" title="Generate a new unique barcode">
                <Wand2 className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Generate</span>
              </Button>
            </div>
            <p id="product-barcode-hint" className={`mt-1 text-xs ${barcodeProblem ? "text-red-600" : "text-gray-400"}`}>
              {barcodeProblem
                ?? (barcodeCode
                  ? "This barcode is unique to this product. Scan it when billing to add the item."
                  : "Click the box and scan the barcode printed on the product, or leave it empty and a unique one is created when you save.")}
            </p>
            {barcodeCode && !barcodeProblem && (
              <div className="mt-2 inline-flex rounded-lg border border-gray-200 bg-white px-2">
                <BarcodeImage value={barcodeCode} height={36} width={1.6} className="h-auto max-w-full" />
              </div>
            )}
          </div>
          <div className="md:col-span-2">
            <Label>Description</Label>
            <Textarea value={formData.description} onChange={(e) => setFormData((p) => ({ ...p, description: e.target.value }))} rows={2} />
          </div>
          <div>
            <Label>Category</Label>
            {customCategory ? (
              <div className="flex gap-2">
                <Input
                  autoFocus
                  value={formData.category}
                  maxLength={60}
                  onChange={(e) => setFormData((p) => ({ ...p, category: e.target.value }))}
                  placeholder="Type a new category"
                />
                <Button type="button" variant="outline" className="shrink-0" onClick={() => setCustomCategory(false)}>
                  Pick from list
                </Button>
              </div>
            ) : (
              <Select value={formData.category || NO_CATEGORY} onValueChange={handleCategorySelect}>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                  {categoryOptions.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  <SelectItem value={CUSTOM_CATEGORY}>＋ New category…</SelectItem>
                </SelectContent>
              </Select>
            )}
          </div>
          <div>
            <Label>Unit</Label>
            <Select value={formData.unit} onValueChange={(v) => setFormData((p) => ({ ...p, unit: v }))}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="piece">Piece</SelectItem>
                <SelectItem value="kg">Kilogram</SelectItem>
                <SelectItem value="liter">Liter</SelectItem>
                <SelectItem value="meter">Meter</SelectItem>
                <SelectItem value="box">Box</SelectItem>
                <SelectItem value="set">Set</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Rate field — internal use, never sent to/rendered by the public store, admins only */}
          {isAdmin && (
            <div>
              <Label className="flex items-center gap-1.5">
                Rate (₹)
                <span className="text-[10px] font-normal text-gray-400 bg-gray-100 rounded-full px-1.5 py-0.5">internal only</span>
              </Label>
              <Input
                type="number" step="0.01"
                value={formData.rate}
                onChange={(e) => setFormData((p) => ({ ...p, rate: parseFloat(e.target.value) || 0 }))}
                placeholder="e.g. internal billing/contract rate"
              />
            </div>
          )}

        </fieldset>

          {/* Variants */}
          <div className="md:col-span-2 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-base font-semibold">Variants</Label>
              <span className="text-xs text-muted-foreground bg-gray-100 rounded-full px-2 py-0.5">
                {config.icon} {effectiveConfig.variantFields.map((f) => f.label).join(" · ")}
              </span>
            </div>
            {formData.variants.map((variant, index) => (
              <div key={variant.id} className="border rounded-xl p-4 bg-muted/20 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-muted-foreground">Variant #{index + 1}</span>
                  {canEditShared && formData.variants.length > 1 && (
                    <Button variant="ghost" size="sm" className="text-red-500 h-6 px-2 text-xs" onClick={() => removeVariant(variant.id)}>Remove</Button>
                  )}
                </div>
                <fieldset disabled={!canEditShared} className="contents">
                <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${Math.min(effectiveConfig.variantFields.length, 3)}, 1fr)` }}>
                  {effectiveConfig.variantFields.map((field) => (
                    <div key={field.key}>
                      <Label className="text-xs mb-1 block">
                        {field.label}
                        {customFields.some((cf) => cf.key === field.key) && <span className="ml-1 text-xs text-green-600">(custom)</span>}
                      </Label>
                      {renderVariantField(field, variant)}
                    </div>
                  ))}
                </div>
                {/* ── Pricing row ── */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-2 border-t border-gray-100">
                  <div>
                    <Label className="text-xs mb-1 block">{defaultLoc ? <>Price · {defaultLoc} <span className="text-[#E0AF3A]">★</span> (₹) *</> : "Unit Price (₹) *"}</Label>
                    <Input type="number" step="0.01" className="h-8 text-sm" value={variant.unit_price} onChange={(e) => updateVariant(variant.id, { unit_price: parseFloat(e.target.value) || 0 })} />
                  </div>
                  <div>
                    <Label className="text-xs mb-1 block">{defaultLoc ? <>Cost · {defaultLoc} (₹)</> : "Cost Price (₹)"}</Label>
                    <Input type="number" step="0.01" className="h-8 text-sm" value={variant.cost_price} onChange={(e) => updateVariant(variant.id, { cost_price: parseFloat(e.target.value) || 0 })} />
                  </div>
                  <div>
                    <Label className="text-xs mb-1 block">{defaultLoc ? <>Min stock · {defaultLoc}</> : "Min Stock"}</Label>
                    <Input type="number" className="h-8 text-sm" value={variant.min_stock_level} onChange={(e) => updateVariant(variant.id, { min_stock_level: parseInt(e.target.value) || 0 })} />
                  </div>
                  <div>
                    <Label className="text-xs mb-1 block">HSN Code</Label>
                    <Input className="h-8 text-sm" placeholder="e.g. 6109" value={variant.hsn_code} onChange={(e) => updateVariant(variant.id, { hsn_code: e.target.value })} />
                  </div>
                </div>

                {/* Locations with their own prices */}
                {storeLocations.length > 0 && variant.price_by_location && Object.keys(variant.price_by_location).length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-[#132A20]/50">Own prices:</span>
                    {Object.entries(variant.price_by_location).map(([loc, o]) => (
                      <button key={loc} type="button" onClick={() => setScope(loc)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#F2C14E]/25 px-2 py-0.5 font-medium text-[#132A20] hover:bg-[#F2C14E]/40">
                        <MapPin className="h-2.5 w-2.5" />{loc}{o.unit_price !== undefined ? ` ${money(o.unit_price)}` : ""}
                      </button>
                    ))}
                  </div>
                )}
                </fieldset>

                {/* ── Stock Qty — with or without locations ── */}
                <div className="pt-2 border-t border-gray-100 space-y-2">
                  {storeLocations.length === 0 ? (
                    /* No locations: plain single input */
                    <div className="flex items-center gap-3">
                      <div className="flex-1 max-w-[160px]">
                        <Label className="text-xs mb-1 block">Stock Qty</Label>
                        <Input
                          type="number" min={0} className="h-8 text-sm"
                          value={variant.stock_quantity}
                          onChange={(e) => updateVariant(variant.id, { stock_quantity: parseInt(e.target.value) || 0 })}
                        />
                      </div>
                      {editingProduct && savedVariantIds.has(String(variant.id)) && defectTotal(variant.id) > 0 && (
                        <p className="mt-5 text-xs text-gray-600">
                          + <b className="text-amber-700">{defectTotal(variant.id)}</b> defect = <b>{(variant.stock_quantity || 0) + defectTotal(variant.id)}</b> total
                        </p>
                      )}
                      <p className="text-xs text-gray-400 mt-5">
                        No store locations set. <button type="button" className="text-blue-600 underline underline-offset-2" onClick={handleManageLocations}>Add locations →</button>
                      </p>
                    </div>
                  ) : (
                    /* Locations: per-location inputs + live total */
                    <>
                      <div className="flex items-center justify-between">
                        <Label className="text-xs flex items-center gap-1 text-gray-600">
                          <MapPin className="w-3 h-3 text-blue-500" />
                          Stock by Location
                          {hiddenLocCount > 0 && (
                            <span className="ml-1 rounded-full bg-sky-50 px-1.5 text-[10px] font-medium text-sky-700">
                              your locations only · {hiddenLocCount} other{hiddenLocCount === 1 ? "" : "s"} unchanged
                            </span>
                          )}
                        </Label>
                        {/* Live total badge (sellable + defect) */}
                        {(() => {
                          const sellable = shownTotal(variant);
                          const defect = editingProduct && savedVariantIds.has(String(variant.id)) ? defectTotal(variant.id) : 0;
                          return (
                            <span className="flex flex-wrap items-center justify-end gap-1.5">
                              <span className="flex items-center gap-1 text-xs font-semibold bg-blue-50 border border-blue-200 text-blue-700 rounded-full px-2.5 py-0.5">
                                Sellable:&nbsp;<span className="text-base font-bold text-blue-800 leading-none">{sellable}</span>
                              </span>
                              {defect > 0 && (
                                <>
                                  <span className="flex items-center gap-1 text-xs font-semibold bg-amber-50 border border-amber-200 text-amber-800 rounded-full px-2.5 py-0.5">
                                    Defect:&nbsp;<span className="text-base font-bold leading-none">{defect}</span>
                                  </span>
                                  <span className="flex items-center gap-1 text-xs font-semibold bg-gray-100 border border-gray-200 text-gray-800 rounded-full px-2.5 py-0.5">
                                    Total:&nbsp;<span className="text-base font-bold leading-none">{sellable + defect}</span>&nbsp;units
                                  </span>
                                </>
                              )}
                              {defect === 0 && (
                                <span className="text-xs text-blue-700">units</span>
                              )}
                            </span>
                          );
                        })()}
                      </div>

                      {/* Location grid — 2 cols on mobile, up to 4 on desktop */}
                      <div
                        className="grid gap-2"
                        style={{ gridTemplateColumns: `repeat(${Math.max(1, Math.min(shownLocs.length, 4))}, minmax(0, 1fr))` }}
                      >
                        {shownLocs.map((loc) => {
                          const qty = variant.stock_by_location?.[loc] ?? 0;
                          const isZero = qty === 0;
                          return (
                            <div key={loc} className={`rounded-lg border p-2 transition-colors ${isZero ? "border-gray-200 bg-gray-50" : "border-blue-200 bg-blue-50"}`}>
                              <Label className="text-[10px] mb-1 flex items-center gap-1 font-medium truncate" title={loc}>
                                <MapPin className={`w-2.5 h-2.5 shrink-0 ${isZero ? "text-gray-400" : "text-blue-500"}`} />
                                <span className={isZero ? "text-gray-500" : "text-blue-700"}>{loc}</span>
                              </Label>
                              <Input
                                type="number" min={0}
                                className={`h-8 text-sm font-semibold ${isZero ? "" : "border-blue-300 bg-white"}`}
                                value={qty}
                                onChange={(e) => updateVariantLocationStock(variant.id, loc, parseInt(e.target.value) || 0)}
                              />
                            </div>
                          );
                        })}
                      </div>

                      {/* Per-location mini summary bar */}
                      {shownTotal(variant) > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {shownLocs.map((loc) => {
                            const qty = variant.stock_by_location?.[loc] ?? 0;
                            if (qty === 0) return null;
                            const pct = Math.round((qty / shownTotal(variant)) * 100);
                            return (
                              <span key={loc} className="flex items-center gap-1 text-[10px] bg-white border border-blue-100 text-blue-700 rounded-full px-2 py-0.5">
                                <span className="font-medium">{loc}</span>
                                <span className="text-blue-500">{qty}u</span>
                                <span className="text-gray-400">({pct}%)</span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* ── Defect / non-saleable stock (edit mode only) ── */}
                {editingProduct && (() => {
                  const saved = savedVariantIds.has(String(variant.id));
                  const total = saved ? defectTotal(variant.id) : 0;
                  const input = getDefectInput(variant.id);
                  const loc = hasLocs ? input.location : "";
                  const sellable = sellableInForm(variant, loc);
                  const defectHere = saved ? defectQtyAt(variant.id, loc) : 0;
                  const busy = defectSavingId === variant.id;
                  return (
                    <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                      <Label className="flex items-center gap-1 text-xs font-medium text-amber-800">
                        <AlertTriangle className="h-3.5 w-3.5" /> Defect / non-saleable
                        <span className="ml-1 rounded-full bg-amber-200/70 px-1.5 text-[11px] font-bold">{total}</span>
                      </Label>

                      {!saved ? (
                        <p className="text-[11px] text-amber-700/80">Save this new variant first, then you can move its stock to defect.</p>
                      ) : (
                        <>
                          {/* Defect count per location (click one to select it) */}
                          <div className="flex flex-wrap gap-1.5">
                            {hasLocs ? shownLocs.map((l) => {
                              const d = defectQtyAt(variant.id, l);
                              const on = l === input.location;
                              return (
                                <button key={l} type="button" onClick={() => setDefectInput(variant.id, { location: l })}
                                  className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                                    on ? "border-amber-500 bg-amber-500 text-white"
                                      : d > 0 ? "border-amber-300 bg-white text-amber-800 hover:bg-amber-100"
                                        : "border-amber-100 bg-white/60 text-gray-500 hover:bg-amber-50"
                                  }`}>
                                  <MapPin className="h-2.5 w-2.5" />{l} <b>{d}</b>
                                </button>
                              );
                            }) : (
                              <span className="rounded-full border border-amber-300 bg-white px-2 py-0.5 text-[11px] text-amber-800">Defect <b>{defectHere}</b></span>
                            )}
                          </div>

                          {canEditDefect && (
                            <>
                              <div className="grid grid-cols-2 gap-2 md:grid-cols-[1.4fr_1fr]">
                                {hasLocs && (
                                  <div className="col-span-2 md:col-span-1">
                                    <Label className="mb-1 block text-[10px] text-gray-500">Location</Label>
                                    <Select value={input.location} onValueChange={(val) => setDefectInput(variant.id, { location: val })}>
                                      <SelectTrigger className="h-8 bg-white text-sm"><SelectValue placeholder="Select location" /></SelectTrigger>
                                      <SelectContent>
                                        {shownLocs.map((l) => (
                                          <SelectItem key={l} value={l}>
                                            {l} · {sellableInForm(variant, l)} sellable · {defectQtyAt(variant.id, l)} defect
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                )}
                                <div>
                                  <Label className="mb-1 block text-[10px] text-gray-500">No. of units</Label>
                                  <Input type="number" min={1} step={1} inputMode="numeric" className="h-8 bg-white text-sm" placeholder="0"
                                    value={input.qty} onChange={(e) => setDefectInput(variant.id, { qty: e.target.value })} />
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="text-[11px] text-gray-500">
                                  {hasLocs ? `${loc}: ` : ""}<b className="text-[#132A20]">{sellable}</b> sellable · <b className="text-amber-700">{defectHere}</b> defect · saves immediately
                                </p>
                                <div className="flex gap-1.5">
                                  {defectHere > 0 && (
                                    <Button type="button" size="sm" variant="outline" disabled={busy}
                                      className="h-8 border-emerald-300 bg-white px-2.5 text-xs text-emerald-700 hover:bg-emerald-50"
                                      onClick={() => submitDefect(variant, "to_normal", "Back to sellable")}>
                                      <ArrowLeft className="mr-1 h-3 w-3" /> Back to sellable
                                    </Button>
                                  )}
                                  <Button type="button" size="sm" disabled={busy || sellable <= 0}
                                    className="h-8 bg-amber-500 px-3 text-xs text-white hover:bg-amber-600"
                                    onClick={() => askDefectReason(variant)}>
                                    {busy ? "Saving…" : <><ArrowRight className="mr-1 h-3 w-3" /> Move to defect</>}
                                  </Button>
                                </div>
                              </div>
                            </>
                          )}
                        </>
                      )}
                    </div>
                  );
                })()}
              </div>
            ))}
            {canEditShared && (
              <Button variant="outline" type="button" className="w-full" onClick={addVariant}>
                <Plus className="w-4 h-4 mr-2" /> Add Variant
              </Button>
            )}
          </div>
        </div>

        {/* ── Scan the product's barcode with the camera ── */}
        <CameraScanDialog
          open={barcodeCamOpen}
          onOpenChange={(o) => { setBarcodeCamOpen(o); if (!o) setTimeout(() => barcodeInputRef.current?.focus(), 50); }}
          onDetected={(code) => {
            setBarcode(code);
            // Let the camera window close first, then ask
            setTimeout(() => checkDuplicate(code), 200);
            return `Barcode ${code} added`;
          }}
          title="Scan product barcode"
        />

        {/* ── This barcode is already on a product ── */}
        <Dialog open={!!dupProduct} onOpenChange={(o) => { if (!o) dismissDuplicate(); }}>
          <DialogContent className="w-[calc(100%-1.5rem)] max-w-md rounded-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-[#132A20]">
                <ScanBarcode className="h-5 w-5 text-[#173B2E]" /> Already in your inventory
              </DialogTitle>
              <DialogDescription>
                A product with barcode <b className="font-mono text-[#132A20]">{barcodeCode}</b> already exists. Do you want to edit it instead?
              </DialogDescription>
            </DialogHeader>

            {dupProduct && (
              <div className="flex items-center gap-3 rounded-xl border border-black/10 bg-[#FAF8F3] p-3">
                {firstPhoto(dupProduct.photo_url) ? (
                  <img src={firstPhoto(dupProduct.photo_url) as string} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white text-xl font-semibold text-[#173B2E]/40">
                    {dupProduct.name.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-[#132A20]">{dupProduct.name}</p>
                  <p className="truncate text-xs text-[#132A20]/55">
                    {[dupProduct.sku && `SKU ${dupProduct.sku}`, dupProduct.category].filter(Boolean).join(" · ") || "No SKU or category"}
                  </p>
                  <p className="mt-1 text-sm text-[#132A20]">
                    <b>{Number(dupProduct.current_stock) || 0}</b> {dupProduct.unit || "units"} in stock
                    {dupProduct.unit_price != null && <> · {money(Number(dupProduct.unit_price))}</>}
                  </p>
                </div>
              </div>
            )}

            {formHasInput && (
              <p className="flex items-start gap-1.5 text-xs text-amber-700">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                What you've filled in for the new product won't be saved if you open the existing one.
              </p>
            )}

            <div className="flex flex-col gap-2">
              {onOpenExisting && (
                <Button onClick={() => openExisting("edit")} className="h-11 bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                  Yes, edit this product
                </Button>
              )}
              {onOpenExisting && (
                <Button variant="outline" onClick={() => openExisting("add_stock")} className="h-11">
                  <Plus className="mr-1.5 h-4 w-4" />Add stock to it instead
                </Button>
              )}
              <Button variant="ghost" onClick={useDifferentBarcode} className="h-11 text-[#132A20]/70">
                No, use a different barcode
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* ── Why are these units defective? ── */}
        <Dialog open={!!reasonFor} onOpenChange={(o) => { if (!o && !defectSavingId) setReasonFor(null); }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" /> Why are these units defective?
              </DialogTitle>
              <DialogDescription>
                {reasonFor && (() => {
                  const inp = getDefectInput(reasonFor.id);
                  return `${inp.qty} × ${variantLabel(reasonFor)}${hasLocs ? ` at ${inp.location}` : ""} will move from sellable to defect stock.`;
                })()}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              <div>
                <Label className="mb-1.5 block text-sm">Reason <span className="text-red-500">*</span></Label>
                <div className="flex flex-wrap gap-2">
                  {DEFECT_REASONS.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setReasonChoice(r)}
                      aria-pressed={reasonChoice === r}
                      className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                        reasonChoice === r ? "border-amber-500 bg-amber-500 text-white" : "border-gray-200 bg-white text-gray-700 hover:bg-amber-50"
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <Label htmlFor="defect-details" className="mb-1.5 block text-sm">
                  Details {reasonChoice === "Other" ? <span className="text-red-500">*</span> : <span className="font-normal text-gray-400">(optional)</span>}
                </Label>
                <Textarea
                  id="defect-details"
                  rows={3}
                  maxLength={300}
                  className="text-base sm:text-sm"
                  placeholder="e.g. Screen cracked during delivery, box water-damaged"
                  value={reasonDetails}
                  onChange={(e) => setReasonDetails(e.target.value)}
                />
              </div>
            </div>
            <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" disabled={!!defectSavingId} onClick={() => setReasonFor(null)}>Cancel</Button>
              <Button
                disabled={!reasonValid || !!defectSavingId}
                onClick={confirmDefectReason}
                className="bg-amber-500 text-white hover:bg-amber-600"
              >
                {defectSavingId ? "Saving…" : "Move to defect"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={handleSave} disabled={!formData.name.trim() || uploadingPhoto || saving || !!barcodeProblem}>
            {editingProduct ? "Update Product" : "Add Product"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}