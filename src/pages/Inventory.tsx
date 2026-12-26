// 📁 safesight/src/pages/Inventory.tsx
// src/pages/Inventory.tsx
import { useState, useEffect, useRef, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import {
  Plus, Search, Upload, CheckCircle, XCircle, FileText, FileDown, Building2, Settings2, Copy,
  ExternalLink, Share2, MapPin, FileCode, X, PackageCheck, PackageX, PackageMinus, Boxes,
  MoreHorizontal, LayoutGrid, List, Star, PackagePlus, AlertTriangle, History, Package,
  Camera, ScanBarcode, Printer,
} from "lucide-react";
import { normalizeBarcode, isValidBarcode, generateBarcode, findByBarcode, BARCODE_RULE_TEXT } from "@/lib/barcode";
import { printBarcodeLabels } from "@/components/inventory/BarcodeImage";
import { CameraScanDialog } from "@/components/inventory/CameraScanDialog";
import { useBarcodeScanner } from "@/hooks/useBarcodeScanner";
import { useCompany } from "@/hooks/useCompany";
import { useRole } from "@/hooks/useRole";
import { useLocationAccess } from "@/hooks/useLocationAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { InventoryChangesPanel } from "@/components/inventory/InventoryChangesPanel";
import { priceAt } from "@/lib/locationPricing";
import {
  ProductFormDialog, BUSINESS_TYPES,
  type ProductFormData, type VariantField, type VariantRow, type BusinessTypeConfig,
} from "@/components/inventory/ProductFormDialog";
import { InventoryProductList, type StockStatusKey } from "@/components/inventory/InventoryProductList";
import { InventorySettingsDialog } from "@/components/inventory/InventorySettingsDialog";
import { ProductDetailDrawer } from "@/components/inventory/ProductDetailDrawer";
import { RestockDialog } from "@/components/inventory/RestockDialog";
import { DefectStockDialog, variantKey, type DefectStockRow } from "@/components/inventory/DefectStockDialog";
import { ProductHistoryDialog } from "@/components/inventory/ProductHistoryDialog";
import {
  loadInventory, saveProduct, deleteProduct, inventoryErrorText, type InventoryProduct,
} from "@/lib/inventoryData";

export type { InventoryProduct };

interface CSVPreviewRow {
  rowIndex: number;
  product_name: string;
  description: string;
  category: string;
  unit: string;
  stock_quantity: number;
  unit_price: number;
  cost_price: number;
  hsn_code: string;
  min_stock_level: number;
  barcode: string; // "" = create one automatically
  errors: string[];
  valid: boolean;
  [key: string]: any;
}

type StockFilter = "all" | StockStatusKey;

// Fields compared for the edit history. `rate` is internal/admin-only, so we
// record THAT it changed but never its values (log rows are visible to anyone
// who can see the product).
const DIFF_FIELDS = [
  "name", "description", "sku", "unit_price", "cost_price", "min_stock_level",
  "max_stock_level", "current_stock", "unit", "category", "barcode", "hsn_code",
] as const;

function downloadCSV(filename: string, rows: string[][]) {
  const content = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function downloadCSS(filename: string, cssContent: string) {
  const blob = new Blob([cssContent], { type: "text/css;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

function parseCSV(text: string): string[][] {
  return text.trim().split(/\r?\n/).map((line) => {
    const row: string[] = []; let current = ""; let inQuotes = false;
    for (const ch of line) {
      if (ch === '"') { inQuotes = !inQuotes; }
      else if (ch === "," && !inQuotes) { row.push(current.trim()); current = ""; }
      else { current += ch; }
    }
    row.push(current.trim()); return row;
  });
}

const INK = "text-[#132A20]";

// Stat tiles double as the stock filter
const TILES: { key: StockFilter; label: string; icon: typeof Boxes; active: string; count: string }[] = [
  { key: "all", label: "All products", icon: Boxes, active: "border-[#173B2E] bg-[#173B2E] text-white", count: "text-[#132A20]" },
  { key: "in", label: "In stock", icon: PackageCheck, active: "border-emerald-600 bg-emerald-600 text-white", count: "text-emerald-700" },
  { key: "low", label: "Low stock", icon: PackageMinus, active: "border-amber-500 bg-amber-500 text-white", count: "text-amber-700" },
  { key: "out", label: "Out of stock", icon: PackageX, active: "border-red-500 bg-red-500 text-white", count: "text-red-700" },
];

const Inventory = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { locations: allLocations, activeLocations, company, loading: companyLoading, refresh: refreshCompany } = useCompany();
  const { canDelete, isAdmin, can, role, isLoading: roleLoading } = useRole();
  // ← canEditInventory: admins/owner OR a custom-role user granted
  //   both "inventory" (view) and "inventory_edit" (write) permissions.
  //   Gates add/edit/import; delete stays on canDelete; the internal
  //   `rate` field stays gated on isAdmin only (see below).
  const canEditInventory = can("inventory_edit");
  // Staff can be limited to some store locations (set in Team settings)
  const { restricted: locationRestricted, filterLocations } = useLocationAccess();
  // Stock history (who changed what): owner, admins, managers, or custom staff given "Stock history"
  const perms = usePermissions();
  const canSeeHistory = perms.has("inventory_history");

  // ── Products / Stock history tabs ──────────────────────
  const [tab, setTab] = useState<"products" | "history">("products");
  const [historyProduct, setHistoryProduct] = useState("all");
  const [historyKey, setHistoryKey] = useState(0); // bumps after every reload so history refreshes too
  const openHistory = (productId = "all") => {
    setHistoryProduct(productId);
    setTab("history");
    setDetailId(null); // close the details panel if it was open
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  // History of one particular product (the clock icon on each product / in its details panel)
  const [historyForId, setHistoryForId] = useState<string | null>(null);
  const openProductHistory = canSeeHistory
    ? (p: InventoryProduct) => { setDetailId(null); setHistoryForId(p.id); }
    : undefined;

  // ── View mode ──────────────────────────────────────────
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");

  // ── Public store link ──────────────────────────────────
  const publicStoreUrl = user ? `${window.location.origin}/store` : "";
  const [linkCopied, setLinkCopied] = useState(false);
  const [showShare, setShowShare] = useState(false);

  const handleCopyStoreLink = () => {
    if (!publicStoreUrl) return;
    navigator.clipboard.writeText(publicStoreUrl).then(() => {
      setLinkCopied(true);
      toast({ title: "Store link copied", description: "Share it so customers can browse your live catalog." });
      setTimeout(() => setLinkCopied(false), 2500);
    });
  };

  const handleOpenStore = () => { if (publicStoreUrl) window.open(publicStoreUrl, "_blank"); };

  const handleCopyLocationLink = (location: string) => {
    if (!publicStoreUrl) return;
    const link = `${publicStoreUrl}?location=${encodeURIComponent(location)}`;
    navigator.clipboard.writeText(link).then(() => {
      toast({ title: `${location} link copied`, description: "Customers opening it will see stock for this location." });
    });
  };

  // ── Business type & custom fields ─────────────────────
  const [businessType, setBusinessType] = useState("clothing");
  // false = this company has never picked a business category (nothing is saved in the DB yet)
  const [businessTypeChosen, setBusinessTypeChosen] = useState(true);
  const [showTypeSelector, setShowTypeSelector] = useState(false);
  const [customFields, setCustomFields] = useState<VariantField[]>([]);

  // ── Store locations (the locations table; owner and admins manage them) ──
  const storeLocations = useMemo(() => activeLocations.map((l) => l.name), [activeLocations]);
  const defaultLocation = (activeLocations.find((l) => l.is_default) ?? activeLocations[0])?.name ?? null;
  // The location whose stock is on screen: a location name, or "all"
  const [viewLocation, setViewLocation] = useState("all");
  // Open on the default location once it is known
  const openedOnDefault = useRef(false);
  useEffect(() => {
    if (!openedOnDefault.current && defaultLocation) { openedOnDefault.current = true; setViewLocation(defaultLocation); }
  }, [defaultLocation]);

  // ── Product categories (product_categories table) ──────
  const [categoryRows, setCategoryRows] = useState<{ id: string; name: string }[]>([]);
  const storeCategories = categoryRows.map((c) => c.name);

  // Built-in business types + the company's own (stored in business_types)
  const [customBusinessTypes, setCustomBusinessTypes] = useState<Record<string, BusinessTypeConfig>>({});
  const businessTypes: Record<string, BusinessTypeConfig> = { ...BUSINESS_TYPES, ...customBusinessTypes };

  const config = businessTypes[businessType] ?? BUSINESS_TYPES.clothing;

  const effectiveConfig = {
    ...config,
    variantFields: [...config.variantFields, ...customFields],
    defaultVariant: {
      ...config.defaultVariant,
      ...Object.fromEntries(customFields.map((f) => [f.key, f.type === "number" ? 0 : ""])),
    },
  };

  // ── Products state ─────────────────────────────────────
  const [products, setProducts, hasProducts] = useCachedState<InventoryProduct[]>(`inventory:${isAdmin}`, []);
  const [searchTerm, setSearchTerm] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("in");
  const [isLoading, setIsLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingProduct, setEditingProduct] = useState<InventoryProduct | null>(null);
  // Product whose details panel is open (kept by id so it refreshes after an edit)
  const [detailId, setDetailId] = useState<string | null>(null);

  // ── Actions menu ───────────────────────────────────────
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  // ── Edit-reason flow ───────────────────────────────────
  const [pendingEditData, setPendingEditData] = useState<ProductFormData | null>(null);
  const [editNote, setEditNote] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // ── Add stock (restock) ────────────────────────────────
  const [restockOpen, setRestockOpen] = useState(false);
  const [restockProductId, setRestockProductId] = useState("");

  // ── Defect / non-saleable stock ────────────────────────
  const [defectOpen, setDefectOpen] = useState(false);
  const [defectProductId, setDefectProductId] = useState("");
  const [defectRows, setDefectRows] = useCachedState<DefectStockRow[]>("inventory-defects", []);

  // ── Barcodes ───────────────────────────────────────────
  const [scanOpen, setScanOpen] = useState(false);
  const [bulkBarcodes, setBulkBarcodes] = useState(false);
  // Barcode scanned that no product has yet → filled into the "Add product" form
  const [newProductBarcode, setNewProductBarcode] = useState<string | null>(null);

  // ── CSV ────────────────────────────────────────────────
  const [showCSVDialog, setShowCSVDialog] = useState(false);
  const [csvPreviewRows, setCSVPreviewRows] = useState<CSVPreviewRow[]>([]);
  const [csvImporting, setCSVImporting] = useState(false);
  const [csvFileName, setCSVFileName] = useState("");
  const csvInputRef = useRef<HTMLInputElement>(null);

  // ── Load saved view settings (kept in this browser) ────
  useEffect(() => {
    const savedFields = localStorage.getItem("inventory_custom_fields");
    if (savedFields) { try { setCustomFields(JSON.parse(savedFields)); } catch { /* ignore a corrupt value */ } }
    const savedView = localStorage.getItem("inventory_view_mode");
    if (savedView === "grid" || savedView === "list") setViewMode(savedView);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchCategories(); loadBusinessTypes(); }, []);
  // Stock is kept per location, so products load once the locations are known
  const locationKey = allLocations.map((l) => `${l.id}:${l.name}:${l.is_active}`).join("|");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!companyLoading && !roleLoading) fetchProducts(); }, [companyLoading, roleLoading, locationKey, isAdmin]);

  const saveCustomFields = (fields: VariantField[]) => {
    setCustomFields(fields);
    localStorage.setItem("inventory_custom_fields", JSON.stringify(fields));
  };

  // ── Locations ──────────────────────────────────────────
  // Called by the settings dialog with the full new list of location names.
  // Removed locations are turned off, not deleted, so their stock history stays.
  const saveStoreLocations = async (names: string[]) => {
    if (!isAdmin) {
      toast({ title: "Only the owner or an admin can change locations", description: "They can do it here or in Company settings.", variant: "destructive" });
      return;
    }
    const clean = [...new Set(names.map((n) => n.trim().replace(/\s+/g, " ")).filter(Boolean))];
    if (clean.length === 0) { toast({ title: "Keep at least one location", variant: "destructive" }); return; }
    const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
    try {
      for (const [i, name] of clean.entries()) {
        const existing = allLocations.find((l) => same(l.name, name));
        if (existing) {
          if (!existing.is_active || existing.sort_order !== i) {
            const { error } = await supabase.from("locations").update({ is_active: true, sort_order: i }).eq("id", existing.id);
            if (error) throw error;
          }
        } else {
          const { error } = await supabase.from("locations").insert({ name, sort_order: i });
          if (error) throw error;
        }
      }
      let keptDefault = false;
      for (const l of activeLocations.filter((x) => !clean.some((n) => same(n, x.name)))) {
        if (l.is_default) { keptDefault = true; continue; }
        const { error } = await supabase.from("locations").update({ is_active: false }).eq("id", l.id);
        if (error) throw error;
      }
      toast(keptDefault
        ? { title: "Locations saved", description: "The default location can't be removed. Choose another default in Company settings first." }
        : { title: "Locations saved ✅" });
    } catch (e: any) {
      console.error(e);
      toast({ title: "Couldn't save locations", description: e?.message, variant: "destructive" });
    }
    await refreshCompany();
  };

  // ── Categories (product_categories table) ──────────────
  const fetchCategories = async () => {
    const { data, error } = await supabase.from("product_categories").select("id, name").eq("is_active", true).order("name");
    if (error) { console.error(error); toast({ title: "Error", description: "Failed to load categories.", variant: "destructive" }); return; }
    setCategoryRows(data ?? []);
  };

  const handleAddCategory = async (rawName: string): Promise<boolean> => {
    if (!canEditInventory) {
      toast({ title: "Access denied", description: "You don't have permission to edit categories.", variant: "destructive" });
      return false;
    }
    const name = rawName.trim().replace(/\s+/g, " ");
    if (!name) { toast({ title: "Category name required", variant: "destructive" }); return false; }
    if (storeCategories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      toast({ title: "Category already exists", variant: "destructive" });
      return false;
    }
    const { error } = await supabase.from("product_categories").insert({ name });
    if (error) {
      if (error.code === "23505") toast({ title: "Category already exists", variant: "destructive" });
      else { console.error(error); toast({ title: "Error", description: "Failed to add category.", variant: "destructive" }); }
      return false;
    }
    await fetchCategories();
    toast({ title: `"${name}" added ✅` });
    return true;
  };

  const handleRemoveCategory = async (name: string) => {
    if (!canEditInventory) {
      toast({ title: "Access denied", description: "You don't have permission to edit categories.", variant: "destructive" });
      return;
    }
    const row = categoryRows.find((c) => c.name === name);
    if (!row) return;
    const inUse = products.filter((p) => p.category === name).length;
    if (inUse && !confirm(`${inUse} product(s) use "${name}". Remove it? Those products will have no category.`)) return;
    const { error } = await supabase.from("product_categories").delete().eq("id", row.id);
    if (error) {
      console.error(error);
      toast({ title: "Error", description: "Failed to remove category.", variant: "destructive" });
      return;
    }
    setCategoryRows((prev) => prev.filter((c) => c.id !== row.id));
    toast({ title: `"${name}" removed` });
    if (inUse) fetchProducts();
  };

  // ── Business categories (business_types table + company_settings.business_type) ──
  const buildDefaultVariant = (fields: VariantField[]): Record<string, any> =>
    Object.fromEntries(
      fields.map((f) => [f.key, f.type === "number" ? 0 : f.type === "select" ? (f.options?.[0] ?? "") : ""])
    );

  // Remembers the selected business category. Returns true only if the database accepted it.
  const saveBusinessTypeChoice = async (key: string): Promise<boolean> => {
    const { error } = await supabase.rpc("inventory_set_business_type", { p_key: key });
    if (error) {
      console.error(error);
      toast({ title: "Error", description: "Couldn't save the selected business category.", variant: "destructive" });
      return false;
    }
    await refreshCompany();
    return true;
  };

  const [businessTypesLoaded, setBusinessTypesLoaded] = useState(false);
  const loadBusinessTypes = async () => {
    const { data, error } = await supabase.from("business_types")
      .select("key,label,icon,variant_fields,default_variant").order("created_at");
    if (error) { console.error(error); toast({ title: "Failed to load inventory settings", description: error.message, variant: "destructive" }); return; }
    const custom: Record<string, BusinessTypeConfig> = {};
    (data ?? []).forEach((r) => {
      const fields = (Array.isArray(r.variant_fields) ? r.variant_fields : []) as unknown as VariantField[];
      custom[r.key] = {
        label: r.label,
        icon: r.icon || "📦",
        variantFields: fields,
        defaultVariant: r.default_variant && typeof r.default_variant === "object" && !Array.isArray(r.default_variant)
          ? (r.default_variant as Record<string, any>) : buildDefaultVariant(fields),
      };
    });
    setCustomBusinessTypes(custom);
    setBusinessTypesLoaded(true);
  };

  // The saved choice (company_settings.business_type). Anything unknown = not chosen yet.
  useEffect(() => {
    if (!company || !businessTypesLoaded) return;
    const k = company.business_type;
    if (k && (BUSINESS_TYPES[k] || customBusinessTypes[k])) { setBusinessType(k); setBusinessTypeChosen(true); }
    else setBusinessTypeChosen(false);
  }, [company?.business_type, businessTypesLoaded, customBusinessTypes]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectBusinessType = async (key: string) => {
    if (!businessTypes[key]) return;
    if (!canEditInventory) {
      toast({ title: "Access denied", description: "You don't have permission to change the business category.", variant: "destructive" });
      return;
    }
    if (businessTypeChosen && key === businessType) return;
    // Save to the database first; only update the screen if it worked
    if (!(await saveBusinessTypeChoice(key))) return;
    setBusinessType(key);
    setBusinessTypeChosen(true);
    setCustomFields([]);
    localStorage.removeItem("inventory_custom_fields");
    toast({ title: `Switched to ${businessTypes[key].label}` });
  };

  // key === null → create a new business category, otherwise update the one with that key
  const handleSaveBusinessType = async (
    key: string | null,
    input: { label: string; icon: string; variantFields: VariantField[] }
  ): Promise<boolean> => {
    if (!canEditInventory) {
      toast({ title: "Access denied", description: "You don't have permission to edit business categories.", variant: "destructive" });
      return false;
    }
    const label = input.label.trim().replace(/\s+/g, " ");
    const icon = input.icon.trim() || "📦";
    if (!label) { toast({ title: "Name required", variant: "destructive" }); return false; }
    if (input.variantFields.length === 0) { toast({ title: "Add at least one field", variant: "destructive" }); return false; }
    if (Object.entries(businessTypes).some(([k, c]) => k !== key && c.label.toLowerCase() === label.toLowerCase())) {
      toast({ title: "A business category with this name already exists", variant: "destructive" });
      return false;
    }

    const variantFields = input.variantFields;
    const defaultVariant = buildDefaultVariant(variantFields);

    if (key) {
      const { error } = await supabase.from("business_types")
        .update({ label, icon, variant_fields: variantFields as any, default_variant: defaultVariant })
        .eq("key", key);
      if (error) {
        console.error(error);
        toast({ title: "Error", description: "Failed to update business category.", variant: "destructive" });
        return false;
      }
      setCustomBusinessTypes((prev) => ({ ...prev, [key]: { label, icon, variantFields, defaultVariant } }));
      toast({ title: `"${label}" updated ✅` });
      return true;
    }

    const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || Date.now().toString(36);
    let newKey = `c_${slug}`;
    if (businessTypes[newKey]) newKey = `${newKey}_${Date.now().toString(36)}`.slice(0, 40);
    const { error } = await supabase.from("business_types").insert({
      key: newKey, label, icon, variant_fields: variantFields as any, default_variant: defaultVariant,
    });
    if (error) {
      if (error.code === "23505") toast({ title: "A business category with this name already exists", variant: "destructive" });
      else { console.error(error); toast({ title: "Error", description: "Failed to add business category.", variant: "destructive" }); }
      return false;
    }
    setCustomBusinessTypes((prev) => ({ ...prev, [newKey]: { label, icon, variantFields, defaultVariant } }));
    toast({ title: `"${label}" added ✅`, description: "Select it to use its stock fields." });
    return true;
  };

  const handleRemoveBusinessType = async (key: string) => {
    if (!canEditInventory) {
      toast({ title: "Access denied", description: "You don't have permission to edit business categories.", variant: "destructive" });
      return;
    }
    if (!customBusinessTypes[key]) return;
    const label = customBusinessTypes[key].label;
    const { error } = await supabase.from("business_types").delete().eq("key", key);
    if (error) {
      console.error(error);
      toast({ title: "Error", description: "Failed to remove business category.", variant: "destructive" });
      return;
    }
    setCustomBusinessTypes((prev) => { const next = { ...prev }; delete next[key]; return next; });
    if (businessTypeChosen && businessType === key) {
      // The selected category was deleted: fall back to the built-in default and save that too
      setBusinessType("clothing");
      setCustomFields([]);
      localStorage.removeItem("inventory_custom_fields");
      const saved = await saveBusinessTypeChoice("clothing");
      setBusinessTypeChosen(saved);
    }
    toast({ title: `"${label}" removed` });
  };

  const switchViewMode = (mode: "list" | "grid") => {
    setViewMode(mode);
    localStorage.setItem("inventory_view_mode", mode);
  };

  // ── Products, stock and defect stock ───────────────────
  const fetchProducts = async () => {
    setIsLoading(true);
    try {
      const { products: list, defects } = await loadInventory(allLocations, isAdmin);
      setProducts(list);
      setDefectRows(defects);
      setHistoryKey((k) => k + 1);
    } catch (e: any) {
      console.error(e);
      toast({ title: "Error", description: e?.message || "Failed to fetch products.", variant: "destructive" });
    }
    setIsLoading(false);
  };

  // ── Stock maths ────────────────────────────────────────
  const hasLocations = storeLocations.length > 0;
  // Location-limited staff change only stock & prices at their locations. Shared details
  // (name, photos, variants, normal prices), new products, imports and deletes need all-location access.
  const canEditShared = canEditInventory && !(locationRestricted && hasLocations);
  const canDeleteProduct = canDelete && canEditShared;
  // The locations this person may see and change (everything unless limited in Team settings)
  const visibleLocations = filterLocations(storeLocations);
  const noLocationAccess = hasLocations && locationRestricted && visibleLocations.length === 0;
  // The company's real default location (used where stock without a location breakdown lives)
  const companyDefault = defaultLocation && storeLocations.includes(defaultLocation) ? defaultLocation : (storeLocations[0] ?? null);
  // The default this person works with: the company default if they can use it, else their first location
  const effectiveDefault = companyDefault && visibleLocations.includes(companyDefault) ? companyDefault : (visibleLocations[0] ?? companyDefault);
  // The location actually on screen ("all" = every location this person can see)
  // If the chosen location isn't one this person can see (e.g. the company default for
  // Guwahati-only staff), show their own default location instead of "all".
  const activeView = !hasLocations ? "all"
    : visibleLocations.includes(viewLocation) ? viewLocation
    : viewLocation === "all" && visibleLocations.length > 1 ? "all"
    : (effectiveDefault && visibleLocations.includes(effectiveDefault) ? effectiveDefault : "all");

  // Total across every location (used for exports and the "All locations" view)
  const getVariantStockTotal = (variant: VariantRow): number => {
    if (hasLocations && variant.stock_by_location && Object.keys(variant.stock_by_location).length > 0) {
      return Object.values(variant.stock_by_location).reduce((s, q) => s + (Number(q) || 0), 0);
    }
    return variant.stock_quantity || 0;
  };

  const parseVariants = (product: any): VariantRow[] => { try { return product.variants ? JSON.parse(product.variants) : []; } catch { return []; } };

  // Single source of truth for a product's total stock, used by exports and counts.
  const getProductTotalStock = (product: InventoryProduct): number => {
    const variants = parseVariants(product);
    return variants.length > 0
      ? variants.reduce((s, v) => s + getVariantStockTotal(v), 0)
      : product.current_stock;
  };

  // Stock of one variant at one location. Stock that has no location data (added before locations
  // were set up) is counted under the default location.
  const getVariantQtyAt = (v: VariantRow, loc: string): number => {
    if (!hasLocations) return getVariantStockTotal(v);
    // "all" for a limited person = only their locations
    if (loc === "all") return locationRestricted ? visibleLocations.reduce((s, l) => s + getVariantQtyAt(v, l), 0) : getVariantStockTotal(v);
    const byLoc = v.stock_by_location;
    if (byLoc && Object.keys(byLoc).length > 0) return Number(byLoc[loc] ?? 0) || 0;
    return loc === companyDefault ? (v.stock_quantity || 0) : 0;
  };

  const getProductStockAt = (p: InventoryProduct, loc: string): number => {
    if (!hasLocations) return getProductTotalStock(p);
    if (loc === "all") return locationRestricted ? visibleLocations.reduce((s, l) => s + getProductStockAt(p, l), 0) : getProductTotalStock(p);
    const variants = parseVariants(p);
    if (variants.length > 0) return variants.reduce((s, v) => s + getVariantQtyAt(v, loc), 0);
    return loc === companyDefault ? p.current_stock : 0;
  };

  const getViewStatus = (p: InventoryProduct): StockStatusKey => {
    const q = getProductStockAt(p, activeView);
    if (q <= 0) return "out";
    if (q <= p.min_stock_level) return "low";
    return "in";
  };

  const getVariantLabel = (variant: VariantRow) =>
    effectiveConfig.variantFields.map((f) => variant[f.key]).filter(Boolean).slice(0, 3).join(" / ") || "Default";

  // ── Parse photo_url field ──────────────────────────────
  const parsePhotoUrls = (product: InventoryProduct): string[] => {
    const raw = product.photo_url;
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
      return [raw];
    } catch {
      return [raw];
    }
  };

  // Status over the combined stock (exports)
  const getStockStatus = (product: InventoryProduct) => {
    const total = getProductTotalStock(product);
    if (total === 0) return { status: "Out of Stock", variant: "destructive" as const };
    if (total <= product.min_stock_level) return { status: "Low Stock", variant: "secondary" as const };
    return { status: "In Stock", variant: "default" as const };
  };

  // ── Filtering (relative to the location on screen) ─────
  const q = searchTerm.trim().toLowerCase();
  const filteredProducts = products.filter((p) => {
    if (q && !(p.name.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q) || p.barcode?.toLowerCase().includes(q))) return false;
    if (categoryFilter !== "all" && p.category !== categoryFilter) return false;
    if (stockFilter !== "all" && getViewStatus(p) !== stockFilter) return false;
    return true;
  });

  // Defect units for the location on screen (rows saved before locations existed have location '')
  // Defect rows this person may see (limited staff: only their locations)
  const visibleDefectRows = locationRestricted && hasLocations
    ? defectRows.filter((r) => !r.location || visibleLocations.includes(r.location))
    : defectRows;
  const defectUnitsInView = visibleDefectRows.reduce(
    (s, r) => s + (activeView === "all" || r.location === activeView ? r.quantity : 0), 0);

  // Defect units for one product / variant at a location ("all" = every location this person can see)
  const getDefectAt = (p: InventoryProduct, loc: string): number =>
    visibleDefectRows.reduce((s, r) => s + (r.product_id === p.id && (loc === "all" || !hasLocations || r.location === loc) ? r.quantity : 0), 0);
  const getVariantDefectAt = (p: InventoryProduct, v: VariantRow, index: number, loc: string): number => {
    const vid = variantKey(v, index);
    return visibleDefectRows.reduce((s, r) =>
      s + (r.product_id === p.id && r.variant_id === vid && (loc === "all" || !hasLocations || r.location === loc) ? r.quantity : 0), 0);
  };

  const stockCounts: Record<StockFilter, number> = { all: products.length, in: 0, low: 0, out: 0 };
  let unitsInView = 0;
  products.forEach((p) => { stockCounts[getViewStatus(p)]++; unitsInView += getProductStockAt(p, activeView); });

  // ── Edit history: build a diff between old product and new data ──
  const buildChanges = (oldP: any, newData: Record<string, any>) => {
    const norm = (v: any) => (v === undefined || v === "" ? null : v);
    const changes: Record<string, { old: any; new: any } | { changed: true }> = {};
    DIFF_FIELDS.forEach((k) => {
      if (norm(oldP[k]) !== norm(newData[k])) changes[k] = { old: norm(oldP[k]), new: norm(newData[k]) };
    });
    if (norm(oldP.rate) !== norm(newData.rate) && isAdmin) changes.rate = { changed: true };
    if ((oldP.variants ?? null) !== (newData.variants ?? null)) changes.variants = { changed: true };
    if ((oldP.photo_url ?? null) !== (newData.photo_url ?? null)) changes.photos = { changed: true };
    return changes;
  };

  // ── Barcodes ───────────────────────────────────────────
  // Every product gets one barcode that no other product of this company uses.
  // Empty → a new one is created automatically.
  const resolveBarcode = (raw: unknown, selfId?: string | null): { code: string; generated: boolean } | { error: string } => {
    const code = normalizeBarcode(raw);
    if (!code) return { code: generateBarcode(products.map((p) => p.barcode)), generated: true };
    if (!isValidBarcode(code)) return { error: `Invalid barcode "${code}". ${BARCODE_RULE_TEXT}` };
    const clash = findByBarcode(products.filter((p) => p.id !== selfId), code);
    if (clash) return { error: `Barcode ${code} is already used by “${clash.name}”. Each product needs its own barcode.` };
    return { code, generated: false };
  };

  const isBarcodeClash = (e: any) =>
    e?.code === "23505" && /barcode/i.test(`${e?.message ?? ""} ${e?.details ?? ""}`);

  // Gives one product a new barcode. `taken` is shared during bulk runs so codes never repeat.
  const assignBarcode = async (p: InventoryProduct, taken: Set<string>): Promise<string | null> => {
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = generateBarcode(taken);
      taken.add(code);
      if (!p.default_variant_id) return null;
      const { error } = await supabase.from("product_variants").update({ barcode: code }).eq("id", p.default_variant_id);
      if (!error) return code;
      if (!isBarcodeClash(error)) { console.error(error); return null; }
    }
    return null;
  };

  const handleGenerateBarcode = async (p: InventoryProduct) => {
    if (!canEditShared) {
      toast({ title: "Ask someone with access to all locations", description: "Barcodes are shared by every location.", variant: "destructive" });
      return;
    }
    const code = await assignBarcode(p, new Set(products.map((x) => normalizeBarcode(x.barcode)).filter(Boolean)));
    if (code) { toast({ title: "Barcode created ✅", description: `${p.name}: ${code}` }); fetchProducts(); }
    else toast({ title: "Couldn't create a barcode", description: "Please try again.", variant: "destructive" });
  };

  const missingBarcode = products.filter((p) => !normalizeBarcode(p.barcode));

  const handleGenerateMissingBarcodes = async () => {
    if (!canEditShared || missingBarcode.length === 0) return;
    if (!confirm(`Create barcodes for ${missingBarcode.length} product(s) that don't have one?`)) return;
    setBulkBarcodes(true);
    const taken = new Set(products.map((x) => normalizeBarcode(x.barcode)).filter(Boolean));
    let ok = 0, fail = 0;
    for (const p of missingBarcode) { (await assignBarcode(p, taken)) ? ok++ : fail++; }
    setBulkBarcodes(false);
    toast({
      title: "Barcodes created",
      description: `${ok} product(s) now have a barcode${fail ? `, ${fail} failed` : ""}.`,
      variant: fail ? "destructive" : "default",
    });
    fetchProducts();
  };

  // Labels for what's on screen (filters apply)
  const handlePrintLabels = (list: InventoryProduct[]) => {
    const withCode = list.filter((p) => normalizeBarcode(p.barcode));
    if (withCode.length === 0) {
      toast({ title: "No barcodes to print", description: "Create barcodes for these products first.", variant: "destructive" });
      return;
    }
    const ok = printBarcodeLabels(withCode.map((p) => ({
      name: p.name,
      code: normalizeBarcode(p.barcode),
      price: `₹${(Number(p.unit_price) || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`,
    })));
    if (!ok) toast({ title: "Pop-up blocked", description: "Allow pop-ups for this site to print labels.", variant: "destructive" });
    else if (withCode.length < list.length) toast({ title: `${list.length - withCode.length} product(s) skipped`, description: "They don't have a barcode yet." });
  };

  // A scanned code (scanner, camera or search box) → open that product
  const handleScannedCode = (raw: string): string => {
    const code = normalizeBarcode(raw);
    const p = findByBarcode(products, code);
    if (p) {
      setTab("products");
      setDetailId(p.id);
      return `Found ${p.name}`;
    }
    if (canEditShared && isValidBarcode(code)) {
      // Start a new product with this barcode already filled in
      setScanOpen(false);
      setDetailId(null);
      setEditingProduct(null);
      setNewProductBarcode(code);
      setShowAddDialog(true);
      toast({ title: "New barcode", description: `No product has ${code} yet. Add the product — the barcode is filled in.` });
      return `New barcode ${code}: add the product`;
    }
    toast({ title: "No product with this barcode", description: `${code} isn't on any product yet.`, variant: "destructive" });
    return `No product with barcode ${code}`;
  };

  // ── Save product (called by ProductFormDialog) ─────────
  // New products save immediately; edits are held until the user explains the change.
  const handleSaveProduct = async (formData: ProductFormData) => {
    if (!canEditInventory) { // ← guard: admins/owner or custom role w/ inventory_edit
      toast({ title: "Access denied", description: "You don't have permission to edit inventory.", variant: "destructive" });
      return;
    }
    if (!formData.name.trim()) return;

    // Check the barcode before asking for an edit reason
    const bc = resolveBarcode(formData.barcode, editingProduct?.id);
    if ("error" in bc) { toast({ title: "Barcode problem", description: bc.error, variant: "destructive" }); return; }

    if (editingProduct) {
      setEditNote("");
      setPendingEditData(formData); // opens the "reason for edit" dialog
      return;
    }
    await persistProduct(formData);
  };

  const persistProduct = async (formData: ProductFormData, note?: string): Promise<boolean> => {
    const bc = resolveBarcode(formData.barcode, editingProduct?.id);
    if ("error" in bc) { toast({ title: "Barcode problem", description: bc.error, variant: "destructive" }); return false; }
    try {
      // The database function saves the product, its variants, location prices and stock in one go,
      // records each stock change and writes the history entry. Limited staff: only their locations change.
      await saveProduct({
        id: editingProduct?.id ?? null,
        name: formData.name,
        description: formData.description || null,
        unit: formData.unit,
        category: formData.category || null,
        hsn_code: formData.hsn_code || null,
        photo_urls: formData.photo_urls,
        min_stock_level: parseInt(String(formData.min_stock_level)) || 0,
        max_stock_level: formData.max_stock_level ? parseInt(String(formData.max_stock_level)) : null,
        barcode: bc.code,
        sku: formData.sku || null,
        // Only admins see the rate; for anyone else leave it out (sending it would wipe it)
        ...(isAdmin ? { rate: formData.rate ? parseFloat(String(formData.rate)) : null } : {}),
        note: note ?? null,
        variants: formData.variants,
      });
      toast(editingProduct
        ? { title: "Product updated ✅" }
        : { title: "Product added ✅", description: bc.generated ? `Barcode ${bc.code} created for it.` : undefined });
      setShowAddDialog(false); setEditingProduct(null);
      fetchProducts(); fetchCategories();
      return true;
    } catch (e: any) {
      toast({ title: "Couldn't save product", description: inventoryErrorText(e), variant: "destructive" });
      return false;
    }
  };

  const handleConfirmEdit = async () => {
    const note = editNote.trim();
    if (!pendingEditData || note.length < 3) return;
    setSavingEdit(true);
    const ok = await persistProduct(pendingEditData, note);
    setSavingEdit(false);
    if (ok) { setPendingEditData(null); setEditNote(""); }
    // on failure the dialog stays open so nothing typed is lost
  };

  // ── Delete ─────────────────────────────────────────────
  const handleDeleteProduct = async (id: string) => {
    if (!canDeleteProduct) {
      toast({ title: "Access denied", description: "Only admins with access to all locations can delete products.", variant: "destructive" });
      return;
    }
    if (!confirm("Delete this product?")) return;
    try {
      const result = await deleteProduct(id);
      toast(result === "deleted"
        ? { title: "Product deleted" }
        : { title: "Product removed", description: "It has stock history, so it's archived: hidden everywhere, but its history is kept." });
      setDetailId((cur) => (cur === id ? null : cur));
      fetchProducts();
    } catch (e: any) { toast({ title: "Couldn't delete", description: inventoryErrorText(e), variant: "destructive" }); }
  };

  const handleEdit = (product: InventoryProduct) => {
    if (!canEditInventory) { // ← guard: admins/owner or custom role w/ inventory_edit
      toast({ title: "Access denied", description: "You don't have permission to edit inventory.", variant: "destructive" });
      return;
    }
    setEditingProduct(product);
    setShowAddDialog(true);
  };

  const handleOpenAddDialog = () => {
    if (!canEditShared) {
      toast({ title: "Ask someone with access to all locations", description: "New products are shared by every location.", variant: "destructive" });
      return;
    }
    // The business category is only changed from Inventory settings, never prompted here
    setEditingProduct(null);
    setNewProductBarcode(null);
    setShowAddDialog(true);
  };

  // Opens the Add stock dialog, optionally with a product preselected
  const openRestock = (productId = "") => {
    if (!canEditInventory) return;
    setRestockProductId(productId);
    setRestockOpen(true);
  };

  // Opens the Defect stock dialog, optionally with a product preselected
  const openDefect = (productId = "") => {
    setDefectProductId(productId);
    setDefectOpen(true);
  };

  const clearFilters = () => { setSearchTerm(""); setCategoryFilter("all"); setStockFilter("all"); };

  // ── CSV: Download sample ───────────────────────────────
  const handleDownloadSample = () => {
    const baseHeaders = ["product_name", "description", "category", "unit", "barcode"];
    const variantHeaders = effectiveConfig.variantFields.map((f) => f.key);
    const stockHeaders = ["stock_quantity", "unit_price", "cost_price", "hsn_code", "min_stock_level"];
    const locationHeaders = storeLocations.map((loc) => `stock_${loc.toLowerCase().replace(/\s+/g, "_")}`);
    const headers = [...baseHeaders, ...variantHeaders, ...stockHeaders, ...locationHeaders];
    const sampleDefaults: Record<string, string> = {
      product_name: "Sample Product", description: "Product description",
      category: storeCategories[0] ?? businessType, unit: "piece", stock_quantity: "10",
      unit_price: "499", cost_price: "250", hsn_code: "6109", min_stock_level: "5",
    };
    effectiveConfig.variantFields.forEach((f) => {
      const defaultVal = effectiveConfig.defaultVariant[f.key];
      sampleDefaults[f.key] = defaultVal !== undefined && defaultVal !== "" ? String(defaultVal) : f.options?.[0] ?? `sample_${f.key}`;
    });
    storeLocations.forEach((loc) => {
      sampleDefaults[`stock_${loc.toLowerCase().replace(/\s+/g, "_")}`] = "5";
    });
    const sampleRow = headers.map((h) => sampleDefaults[h] ?? "");
    downloadCSV("inventory_sample.csv", [headers, sampleRow]);
    toast({ title: "Downloaded", description: "inventory_sample.csv saved with your variant fields. Leave “barcode” empty to create one automatically." });
  };

  // ── CSV: Export all products with every field + locations ──────────────────
  const handleExportCSV = () => {
    if (products.length === 0) {
      toast({ title: "Nothing to export", description: "Add some products first.", variant: "destructive" });
      return;
    }

    const baseHeaders = ["product_id", "product_name", "description", "sku", "category", "unit", "barcode",
      "min_stock_level", "max_stock_level", "total_stock", "stock_status",
      ...(isAdmin ? ["rate"] : []), // ← rate column: admins only (data-sensitivity gate, not the edit gate)
      "created_at"];
    const variantHeaders = effectiveConfig.variantFields.map((f) => f.key);
    const pricingHeaders = ["unit_price", "cost_price", "hsn_code", "variant_stock"];
    const locationHeaders = storeLocations.map((loc) => `location_${loc.toLowerCase().replace(/\s+/g, "_")}`);

    const headers = [...baseHeaders, ...variantHeaders, ...pricingHeaders, ...locationHeaders];

    const rows: string[][] = [headers];

    products.forEach((product) => {
      const pv = parseVariants(product);
      const totalQty = getProductTotalStock(product);
      const ss = getStockStatus(product);
      const rateColumn = isAdmin ? [String((product as any).rate ?? "")] : []; // ← admins only

      if (pv.length === 0) {
        // No variants — single row
        const locationValues = storeLocations.map(() => "");
        rows.push([
          product.id,
          product.name,
          product.description ?? "",
          product.sku ?? "",
          product.category ?? "",
          product.unit,
          product.barcode ?? "",
          String(product.min_stock_level),
          String(product.max_stock_level ?? ""),
          String(totalQty),
          ss.status,
          ...rateColumn,
          new Date(product.created_at).toLocaleDateString("en-IN"),
          // variant fields empty
          ...effectiveConfig.variantFields.map(() => ""),
          String(product.unit_price),
          String(product.cost_price ?? ""),
          (product as any).hsn_code ?? "",
          String(product.current_stock),
          ...locationValues,
        ]);
      } else {
        pv.forEach((v) => {
          const variantTotal = getVariantStockTotal(v);
          const locationValues = storeLocations.map((loc) =>
            String(v.stock_by_location?.[loc] ?? 0)
          );
          rows.push([
            product.id,
            product.name,
            product.description ?? "",
            product.sku ?? "",
            product.category ?? "",
            product.unit,
            product.barcode ?? "",
            String(product.min_stock_level),
            String(product.max_stock_level ?? ""),
            String(totalQty),
            ss.status,
            ...rateColumn,
            new Date(product.created_at).toLocaleDateString("en-IN"),
            // variant-specific fields
            ...effectiveConfig.variantFields.map((f) => String(v[f.key] ?? "")),
            String(v.unit_price),
            String(v.cost_price ?? ""),
            String(v.hsn_code ?? ""),
            String(variantTotal),
            ...locationValues,
          ]);
        });
      }
    });

    downloadCSV(`inventory_export_${new Date().toISOString().slice(0, 10)}.csv`, rows);
    toast({ title: "Export ready ✅", description: `${products.length} product(s) exported to CSV.` });
  };

  // ── CSS: Export inventory as CSS custom properties ─────────────────────────
  const handleExportCSS = () => {
    if (products.length === 0) {
      toast({ title: "Nothing to export", description: "Add some products first.", variant: "destructive" });
      return;
    }

    const lines: string[] = [];
    const exportDate = new Date().toISOString();

    lines.push(`/*`);
    lines.push(` * Inventory Export — CSS Custom Properties`);
    lines.push(` * Business Type : ${config.label}`);
    lines.push(` * Exported      : ${exportDate}`);
    lines.push(` * Products      : ${products.length}`);
    if (storeLocations.length > 0) {
      lines.push(` * Locations     : ${storeLocations.join(", ")}`);
    }
    lines.push(` *`);
    lines.push(` * Usage example:`);
    lines.push(` *   background-image: url(var(--product-1-photo));`);
    lines.push(` *   content: var(--product-1-name);`);
    lines.push(` */`);
    lines.push(``);

    // Global summary on :root
    lines.push(`:root {`);
    lines.push(`  /* ── Inventory summary ── */`);
    lines.push(`  --inventory-total-products: ${products.length};`);
    lines.push(`  --inventory-business-type: "${config.label}";`);
    lines.push(`  --inventory-exported-at: "${exportDate}";`);
    if (storeLocations.length > 0) {
      lines.push(`  --inventory-locations: "${storeLocations.join(", ")}";`);
      lines.push(`  --inventory-location-count: ${storeLocations.length};`);
    }
    lines.push(`}`);
    lines.push(``);

    products.forEach((product, productIdx) => {
      const pv = parseVariants(product);
      const totalQty = getProductTotalStock(product);
      const ss = getStockStatus(product);
      const photos = parsePhotoUrls(product);
      const slug = `product-${productIdx + 1}`;
      // CSS-safe product name as a comment heading
      const safeName = product.name.replace(/\*\//g, "");

      lines.push(`/* ── ${String(productIdx + 1).padStart(2, "0")}. ${safeName} ── */`);
      lines.push(`[data-product-id="${product.id}"],`);
      lines.push(`.${slug} {`);

      // Core product fields
      lines.push(`  /* Core */`);
      lines.push(`  --${slug}-id: "${product.id}";`);
      lines.push(`  --${slug}-name: "${product.name.replace(/"/g, '\\"')}";`);
      if (product.description) lines.push(`  --${slug}-description: "${product.description.replace(/"/g, '\\"').replace(/\n/g, " ")}";`);
      if (product.sku) lines.push(`  --${slug}-sku: "${product.sku}";`);
      if (product.category) lines.push(`  --${slug}-category: "${product.category}";`);
      if (product.barcode) lines.push(`  --${slug}-barcode: "${product.barcode}";`);
      lines.push(`  --${slug}-unit: "${product.unit}";`);

      // Stock
      lines.push(`  /* Stock */`);
      lines.push(`  --${slug}-total-stock: ${totalQty};`);
      lines.push(`  --${slug}-min-stock: ${product.min_stock_level};`);
      if (product.max_stock_level != null) lines.push(`  --${slug}-max-stock: ${product.max_stock_level};`);
      lines.push(`  --${slug}-stock-status: "${ss.status}";`);

      // Pricing (product-level fallback) — rate is intentionally NOT emitted here,
      // since this CSS file is also used to theme/drive the public store surface.
      lines.push(`  /* Pricing */`);
      lines.push(`  --${slug}-unit-price: ${product.unit_price};`);
      if (product.cost_price != null) lines.push(`  --${slug}-cost-price: ${product.cost_price};`);

      // Photos
      if (photos.length > 0) {
        lines.push(`  /* Photos */`);
        photos.forEach((url, pi) => {
          lines.push(`  --${slug}-photo-${pi + 1}: url("${url}");`);
        });
        lines.push(`  --${slug}-photo: url("${photos[0]}"); /* main photo shorthand */`);
        lines.push(`  --${slug}-photo-count: ${photos.length};`);
      }

      // Timestamps
      lines.push(`  /* Meta */`);
      lines.push(`  --${slug}-created-at: "${new Date(product.created_at).toLocaleDateString("en-IN")}";`);
      lines.push(`  --${slug}-updated-at: "${new Date(product.updated_at).toLocaleDateString("en-IN")}";`);

      // Location stock on product level (sum per location across all variants)
      if (storeLocations.length > 0 && pv.length > 0) {
        lines.push(`  /* Location stock totals */`);
        storeLocations.forEach((loc) => {
          const locTotal = pv.reduce((s, v) => s + (Number(v.stock_by_location?.[loc] ?? 0)), 0);
          const locSlug = loc.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
          lines.push(`  --${slug}-stock-${locSlug}: ${locTotal};`);
        });
      }

      lines.push(`}`);
      lines.push(``);

      // Per-variant sub-selectors
      if (pv.length > 0) {
        pv.forEach((v, vi) => {
          const varSlug = `${slug}-v${vi + 1}`;
          const variantTotal = getVariantStockTotal(v);
          const variantLabel = getVariantLabel(v);

          lines.push(`/* Variant ${vi + 1}: ${variantLabel} */`);
          lines.push(`[data-product-id="${product.id}"][data-variant-index="${vi}"],`);
          lines.push(`.${varSlug} {`);

          // Variant-type fields
          effectiveConfig.variantFields.forEach((f) => {
            const val = v[f.key];
            if (val !== undefined && val !== "") {
              const cssPropKey = f.key.replace(/_/g, "-");
              lines.push(`  --${varSlug}-${cssPropKey}: "${String(val).replace(/"/g, '\\"')}";`);
            }
          });

          // Pricing
          lines.push(`  --${varSlug}-unit-price: ${v.unit_price};`);
          if (v.cost_price > 0) {
            lines.push(`  --${varSlug}-cost-price: ${v.cost_price};`);
            const margin = Math.round(((v.unit_price - v.cost_price) / v.unit_price) * 100);
            lines.push(`  --${varSlug}-margin-pct: ${margin};`);
          }

          // Stock
          lines.push(`  --${varSlug}-stock: ${variantTotal};`);
          lines.push(`  --${varSlug}-min-stock: ${v.min_stock_level ?? 0};`);
          if (v.hsn_code) lines.push(`  --${varSlug}-hsn-code: "${v.hsn_code}";`);

          // Per-location stock for this variant
          if (storeLocations.length > 0 && v.stock_by_location) {
            storeLocations.forEach((loc) => {
              const qty = Number(v.stock_by_location?.[loc] ?? 0);
              const locSlug = loc.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
              lines.push(`  --${varSlug}-stock-${locSlug}: ${qty};`);
            });
          }

          lines.push(`}`);
          lines.push(``);
        });
      }
    });

    const cssContent = lines.join("\n");
    downloadCSS(`inventory_export_${new Date().toISOString().slice(0, 10)}.css`, cssContent);
    toast({ title: "CSS export ready ✅", description: `${products.length} product(s) exported as CSS custom properties.` });
  };

  // ── CSV: Parse file ────────────────────────────────────
  const handleCSVFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEditInventory) { // ← guard: importing inserts products
      toast({ title: "Access denied", description: "You don't have permission to import products.", variant: "destructive" });
      e.target.value = "";
      return;
    }
    const file = e.target.files?.[0]; if (!file) return;
    setCSVFileName(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      const allRows = parseCSV(text);
      if (allRows.length < 2) { toast({ title: "Error", description: "CSV needs header + data rows.", variant: "destructive" }); return; }
      const headers = allRows[0].map((h) => h.toLowerCase().trim());
      const get = (row: string[], name: string) => { const i = headers.indexOf(name); return i >= 0 ? (row[i] || "").trim() : ""; };
      const seenInFile = new Map<string, number>(); // barcode → first row using it
      const preview: CSVPreviewRow[] = allRows.slice(1).map((row, i) => {
        const variantData: Record<string, any> = {};
        effectiveConfig.variantFields.forEach((f) => {
          const val = get(row, f.key);
          variantData[f.key] = f.type === "number" ? parseFloat(val) || 0 : val;
        });
        // Also read per-location stock columns if present
        const locationStock: Record<string, number> = {};
        storeLocations.forEach((loc) => {
          const colKey = `stock_${loc.toLowerCase().replace(/\s+/g, "_")}`;
          const val = get(row, colKey);
          if (val !== "") locationStock[loc] = parseInt(val) || 0;
        });
        const obj: CSVPreviewRow = {
          rowIndex: i + 2, product_name: get(row, "product_name"), description: get(row, "description"),
          category: get(row, "category"), unit: get(row, "unit") || "piece",
          stock_quantity: parseInt(get(row, "stock_quantity")) || 0,
          unit_price: parseFloat(get(row, "unit_price")) || 0,
          cost_price: parseFloat(get(row, "cost_price")) || 0,
          hsn_code: get(row, "hsn_code"), min_stock_level: parseInt(get(row, "min_stock_level")) || 0,
          barcode: normalizeBarcode(get(row, "barcode")),
          stock_by_location: Object.keys(locationStock).length > 0 ? locationStock : undefined,
          ...variantData, errors: [], valid: true,
        };
        const errors: string[] = [];
        if (!obj.product_name) errors.push("Product name required");
        if (isNaN(obj.unit_price) || obj.unit_price < 0) errors.push("Invalid unit price");
        if (obj.barcode) {
          const key = obj.barcode.toLowerCase();
          const clash = findByBarcode(products, obj.barcode);
          if (!isValidBarcode(obj.barcode)) errors.push("Invalid barcode");
          else if (clash) errors.push(`Barcode used by “${clash.name}”`);
          else if (seenInFile.has(key)) errors.push(`Same barcode as row ${seenInFile.get(key)}`);
          else seenInFile.set(key, i + 2);
        }
        obj.errors = errors; obj.valid = errors.length === 0; return obj;
      });
      setCSVPreviewRows(preview); setShowCSVDialog(true);
    };
    reader.readAsText(file); e.target.value = "";
  };

  // ── CSV: Import ────────────────────────────────────────
  const handleCSVImport = async () => {
    if (!canEditInventory) { // ← guard
      toast({ title: "Access denied", description: "You don't have permission to import products.", variant: "destructive" });
      return;
    }
    const valid = csvPreviewRows.filter((r) => r.valid);
    if (!valid.length) { toast({ title: "No valid rows", variant: "destructive" }); return; }
    setCSVImporting(true);
    let ok = 0, fail = 0, made = 0;
    // Barcodes already used (existing products + the ones in this file) so new ones never repeat
    const takenCodes = new Set<string>([
      ...products.map((p) => normalizeBarcode(p.barcode).toLowerCase()),
      ...valid.map((r) => r.barcode.toLowerCase()),
    ].filter(Boolean));
    for (const row of valid) {
      let barcode = row.barcode;
      if (!barcode) { barcode = generateBarcode(takenCodes); takenCodes.add(barcode); made++; }
      const variantFieldValues: Record<string, any> = {};
      effectiveConfig.variantFields.forEach((f) => {
        variantFieldValues[f.key] = row[f.key] ?? effectiveConfig.defaultVariant[f.key] ?? "";
      });

      // Determine stock: if we have per-location data, compute total from that
      let stockQty = row.stock_quantity;
      let stockByLocation: Record<string, number> | undefined = row.stock_by_location;
      if (stockByLocation && Object.keys(stockByLocation).length > 0) {
        stockQty = Object.values(stockByLocation).reduce((s, q) => s + q, 0);
      }

      const variant = {
        id: Date.now().toString() + Math.random(), stock_quantity: stockQty,
        unit_price: row.unit_price, cost_price: row.cost_price, hsn_code: row.hsn_code,
        min_stock_level: row.min_stock_level,
        ...(stockByLocation ? { stock_by_location: stockByLocation } : {}),
        ...variantFieldValues,
      };
      try {
        await saveProduct({
          name: row.product_name, description: row.description || null, unit: row.unit,
          category: row.category || null, hsn_code: row.hsn_code || null,
          min_stock_level: row.min_stock_level, barcode, source: "import",
          note: `CSV import${csvFileName ? `: ${csvFileName}` : ""}`,
          variants: [variant],
        });
        ok++;
      } catch (e) { console.error(e); fail++; }
    }
    toast({
      title: "Import complete",
      description: `${ok} imported${fail ? `, ${fail} failed` : ""}.${made ? ` Barcodes created for products without one.` : ""}`,
      variant: fail ? "destructive" : "default",
    });
    setShowCSVDialog(false); setCSVPreviewRows([]); setCSVFileName(""); fetchProducts(); fetchCategories();
    setCSVImporting(false);
  };

  const validCount = csvPreviewRows.filter((r) => r.valid).length;
  const invalidCount = csvPreviewRows.filter((r) => !r.valid).length;
  // Company-configured categories + any category already used by a product
  const categories = [
    ...new Set([...storeCategories, ...(products.map((p) => p.category).filter(Boolean) as string[])]),
  ].sort((a, b) => a.localeCompare(b));

  // Shared by the Stock history tab and the one-product history dialog
  const historyPanelProps = {
    currentUserId: user?.id,
    products: [...products].sort((a, b) => a.name.localeCompare(b.name)).map((p) => ({ id: p.id, name: p.name })),
    variantFields: effectiveConfig.variantFields.map((f) => ({ key: f.key, label: f.label })),
    getVariantLabel,
    onOpenProduct: (id: string) => { setHistoryForId(null); setDetailId(id); },
    canSeeActivityLog: perms.has("activity_log"),
    refreshKey: historyKey,
    categories,
    locations: visibleLocations,
    locationRestricted: locationRestricted && hasLocations,
  };

  const menuItems = [
    ...(canEditInventory ? [{ label: "Add stock", icon: PackagePlus, onClick: () => openRestock() }] : []),
    { label: "Defect stock", icon: AlertTriangle, onClick: () => openDefect() },
    ...(canEditShared ? [{ label: "Import CSV", icon: Upload, onClick: () => csvInputRef.current?.click() }] : []),
    { label: "Export CSV", icon: FileDown, onClick: handleExportCSV },
    { label: "Export CSS", icon: FileCode, onClick: handleExportCSS },
    { label: "Sample CSV", icon: FileText, onClick: handleDownloadSample },
    { label: "Scan barcode", icon: ScanBarcode, onClick: () => setScanOpen(true) },
    { label: "Print barcode labels", icon: Printer, onClick: () => handlePrintLabels(filteredProducts) },
    ...(canEditShared && missingBarcode.length > 0
      ? [{ label: bulkBarcodes ? "Creating barcodes…" : `Create missing barcodes (${missingBarcode.length})`, icon: ScanBarcode, onClick: () => { if (!bulkBarcodes) handleGenerateMissingBarcodes(); } }]
      : []),
    ...(canSeeHistory ? [{ label: "Stock history", icon: History, onClick: () => openHistory() }] : []),
    { label: "Inventory settings", icon: Settings2, onClick: () => setShowTypeSelector(true) },
  ];

  // USB / Bluetooth scanner: scanning anywhere on this page opens the product
  // (paused while a form or dialog is open so scans go where the person is typing)
  useBarcodeScanner((code) => { handleScannedCode(code); }, {
    enabled: !showAddDialog && !pendingEditData && !restockOpen && !defectOpen && !showCSVDialog
      && !showTypeSelector && !showShare && !scanOpen && !historyForId,
  });

  // ── Render ─────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#FAF8F3]">
      <div className="w-full px-3 py-5 sm:px-6 sm:py-8 lg:px-10">

        {/* ── Header ── */}
        <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className={`text-2xl font-bold tracking-tight sm:text-3xl ${INK}`}>Inventory</h1>
            <button type="button" onClick={() => setShowTypeSelector(true)}
              className="mt-1 inline-flex items-center gap-1.5 rounded-md text-sm text-[#132A20]/60 hover:text-[#173B2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40">
              {businessTypeChosen ? <><span>{config.icon}</span><span>{config.label}</span></> : <span>Choose business category</span>}
              {customFields.length > 0 && <span className="rounded-full bg-[#173B2E] px-1.5 text-[10px] font-semibold text-white">+{customFields.length}</span>}
              <Settings2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            {user && publicStoreUrl && (
              <Button variant="outline" onClick={() => setShowShare(true)} aria-label="Share store" className="h-10 rounded-xl bg-white">
                <Share2 className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Share store</span>
              </Button>
            )}
            {canEditInventory && (
              <Button variant="outline" onClick={() => openRestock()} aria-label="Add stock" className="h-10 rounded-xl bg-white">
                <PackagePlus className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Add stock</span>
              </Button>
            )}
            <Button variant="outline" onClick={() => openDefect()} aria-label="Defect stock" className="relative h-10 rounded-xl bg-white">
              <AlertTriangle className="h-4 w-4 text-amber-500 sm:mr-1.5" /><span className="hidden sm:inline">Defect stock</span>
              {defectUnitsInView > 0 && (
                <span className="absolute -right-1.5 -top-1.5 min-w-[20px] rounded-full bg-amber-500 px-1.5 text-center text-[11px] font-bold leading-5 text-white">
                  {defectUnitsInView > 999 ? "999+" : defectUnitsInView}
                </span>
              )}
            </Button>
            {canEditShared && (
              <Button onClick={handleOpenAddDialog} className="h-10 shrink-0 rounded-xl bg-[#173B2E] px-4 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                <Plus className="mr-1.5 h-4 w-4" />Add product
              </Button>
            )}
            <div className="relative" ref={menuRef}>
              <Button variant="outline" onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen} aria-label="More actions"
                className="h-10 w-10 rounded-xl bg-white p-0">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
              {menuOpen && (
                <div role="menu" className="absolute right-0 z-30 mt-2 w-52 overflow-hidden rounded-xl border border-black/10 bg-white py-1 shadow-lg">
                  {menuItems.map(({ label, icon: Icon, onClick }) => (
                    <button key={label} type="button" role="menuitem" onClick={() => { setMenuOpen(false); onClick(); }}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm text-[#132A20] hover:bg-black/[0.04] active:bg-black/[0.06]">
                      <Icon className="h-4 w-4 text-[#173B2E]/70" />{label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <input ref={csvInputRef} type="file" accept=".csv" className="hidden" onChange={handleCSVFile} />
          </div>
        </header>

        {noLocationAccess && (
          <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            You don't have access to any store location here. Ask the owner to add one for you in Team settings.
          </div>
        )}

        {/* ── Location switcher ── */}
        <section className="mb-4 rounded-2xl border border-black/10 bg-white p-3 shadow-sm sm:p-4" aria-label="Stock location">
          {hasLocations ? (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <span className="flex shrink-0 items-center gap-1.5 text-sm font-semibold text-[#132A20]">
                  <MapPin className="h-4 w-4 text-[#173B2E]" />Stock at
                </span>
                <div role="tablist" aria-label="Choose location" className="-mx-1 flex min-w-0 items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
                  {visibleLocations.map((loc) => {
                    const on = activeView === loc;
                    const isDef = loc === effectiveDefault;
                    return (
                      <button key={loc} type="button" role="tab" aria-selected={on} onClick={() => setViewLocation(loc)}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50 sm:py-1.5 ${
                          on ? "bg-[#173B2E] text-white" : "bg-[#FAF8F3] text-[#132A20]/75 hover:bg-black/[0.06]"
                        }`}>
                        {loc}
                        {isDef && <Star className={`h-3 w-3 ${on ? "fill-[#F2C14E] text-[#F2C14E]" : "fill-[#F2C14E] text-[#E0AF3A]"}`} aria-label="Default location" />}
                      </button>
                    );
                  })}
                  {visibleLocations.length > 1 && <button type="button" role="tab" aria-selected={activeView === "all"} onClick={() => setViewLocation("all")}
                    className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50 sm:py-1.5 ${
                      activeView === "all" ? "bg-[#173B2E] text-white" : "bg-[#FAF8F3] text-[#132A20]/75 hover:bg-black/[0.06]"
                    }`}>
                    {locationRestricted ? "All my locations" : "All locations"}
                  </button>}
                </div>
              </div>
              <p className="mt-2 text-xs text-[#132A20]/55">
                {activeView === "all"
                  ? `Combined stock across ${visibleLocations.length} ${locationRestricted ? "of your " : ""}location${visibleLocations.length === 1 ? "" : "s"}`
                  : `Showing only stock at ${activeView}${activeView === effectiveDefault ? " (your default location)" : ""}`}
                {" · "}<b className="font-semibold text-[#132A20]/75">{unitsInView.toLocaleString("en-IN")}</b> units
                {defectUnitsInView > 0 && (
                  <>
                    {" · "}
                    <button type="button" onClick={() => openDefect()} className="font-medium text-amber-700 underline-offset-2 hover:underline">
                      {defectUnitsInView.toLocaleString("en-IN")} defect
                    </button>
                    {" · "}<b className="font-semibold text-[#132A20]/75">{(unitsInView + defectUnitsInView).toLocaleString("en-IN")}</b> total incl. defect
                  </>
                )}
                {!locationRestricted && (
                  <>
                    {" · "}
                    <button type="button" onClick={() => navigate("/business-settings#inventory")} className="font-medium text-[#173B2E] underline-offset-2 hover:underline">
                      Change default
                    </button>
                  </>
                )}
              </p>
              {locationRestricted && (
                <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800">
                  <MapPin className="h-3 w-3" />You have access to: {visibleLocations.join(", ")}
                </p>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#173B2E]/70" />
                <div>
                  <p className="text-sm font-semibold text-[#132A20]">Track stock by location</p>
                  <p className="text-xs text-[#132A20]/55">Add stores or warehouses and pick a default. Inventory will then show that location's stock first.</p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={() => navigate("/business-settings#inventory")} className="h-9">Add locations</Button>
            </div>
          )}
        </section>

        {/* ── Products / Stock history ── */}
        {canSeeHistory && (
          <div role="tablist" aria-label="Inventory view" className="mb-4 inline-flex rounded-xl bg-white p-1 ring-1 ring-black/10">
            {([["products", Package, "Products"], ["history", History, "Stock history"]] as const).map(([key, Icon, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key}
                onClick={() => (key === "history" ? openHistory(historyProduct) : setTab("products"))}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40 ${
                  tab === key ? "bg-[#173B2E] text-white" : "text-[#132A20]/65 hover:bg-black/[0.04]"
                }`}>
                <Icon className="h-4 w-4" />{label}
              </button>
            ))}
          </div>
        )}

        {tab === "history" && canSeeHistory ? (
          <>
          {historyProduct !== "all" && (
            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl border border-[#173B2E]/15 bg-white px-3.5 py-2.5 text-sm shadow-sm">
              <History className="h-4 w-4 shrink-0 text-[#173B2E]" />
              <span className="min-w-0 flex-1 truncate text-[#132A20]">
                History of <b className="font-semibold">{products.find((p) => p.id === historyProduct)?.name ?? "this product"}</b>
              </span>
              <button type="button" onClick={() => setHistoryProduct("all")}
                className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#173B2E] hover:bg-black/[0.04]">
                Show all products
              </button>
              <button type="button" onClick={() => setTab("products")}
                className="rounded-lg bg-[#173B2E] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#0d251c]">
                Back to products
              </button>
            </div>
          )}
          <InventoryChangesPanel {...historyPanelProps} productId={historyProduct} onProductIdChange={setHistoryProduct} />
          </>
        ) : (
        <>
        {/* ── Stat tiles (also the stock filter) ── */}
        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Filter by stock status">
          {TILES.map(({ key, label, icon: Icon, active, count }) => {
            const on = stockFilter === key;
            return (
              <button key={key} type="button" onClick={() => setStockFilter(key)} aria-pressed={on}
                className={`flex items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50 ${
                  on ? active : "border-black/10 bg-white hover:border-black/25"
                }`}>
                <Icon className={`h-5 w-5 shrink-0 ${on ? "text-white/90" : "text-[#132A20]/35"}`} />
                <span className="min-w-0">
                  <span className={`block text-xl font-bold leading-none ${on ? "text-white" : count}`}>{stockCounts[key]}</span>
                  <span className={`mt-1 block truncate text-xs ${on ? "text-white/80" : "text-[#132A20]/55"}`}>{label}</span>
                </span>
              </button>
            );
          })}
        </div>

        {/* ── Toolbar ── */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative w-full min-w-0 sm:min-w-[200px] sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#173B2E]/40" />
            <Input placeholder="Search by name, SKU or barcode" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                // A scanner types the code into the box and presses Enter → open that product
                if (e.key !== "Enter") return;
                const p = findByBarcode(products, searchTerm);
                if (p) { e.preventDefault(); setSearchTerm(""); setDetailId(p.id); }
              }}
              aria-label="Search products" className="h-11 rounded-xl border-black/10 bg-white pl-9 pr-9 text-base focus-visible:ring-[#173B2E]/30 sm:h-10 sm:text-sm" />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm("")} aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#173B2E]/40 hover:text-[#173B2E]">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <Button type="button" variant="outline" onClick={() => setScanOpen(true)} aria-label="Scan barcode" title="Scan barcode"
            className="h-11 rounded-xl border-black/10 bg-white px-3 sm:h-10">
            <Camera className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Scan</span>
          </Button>
          <div className="flex-1 sm:flex-none">
            <Select value={categoryFilter} onValueChange={setCategoryFilter}>
              <SelectTrigger className="h-10 w-full rounded-xl border-black/10 bg-white text-sm sm:w-[170px]" aria-label="Category"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All categories</SelectItem>
                {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div role="group" aria-label="View" className="inline-flex rounded-xl bg-white p-0.5 ring-1 ring-black/10">
            {([["list", List, "List view"], ["grid", LayoutGrid, "Grid view"]] as const).map(([mode, Icon, label]) => (
              <button key={mode} type="button" onClick={() => switchViewMode(mode)} aria-pressed={viewMode === mode} aria-label={label}
                className={`rounded-[10px] p-2.5 transition-colors sm:p-2 ${viewMode === mode ? "bg-[#173B2E] text-white" : "text-[#132A20]/55 hover:bg-black/5"}`}>
                <Icon className="h-4 w-4" />
              </button>
            ))}
          </div>
        </div>

        <p className="mb-2 text-xs text-[#132A20]/55" aria-live="polite">
          Showing {filteredProducts.length} of {products.length} products
          {(searchTerm || categoryFilter !== "all" || stockFilter !== "all") && (
            <>{" · "}<button type="button" onClick={clearFilters} className="font-medium text-[#173B2E] hover:underline">Clear filters</button></>
          )}
        </p>

        {/* ── Products ── */}
        <InventoryProductList
          products={filteredProducts}
          totalProducts={products.length}
          isLoading={isLoading && !hasProducts}
          viewMode={viewMode}
          viewLocation={activeView}
          locations={visibleLocations}
          canEdit={canEditInventory}
          canDelete={canDeleteProduct}
          getVariantPrice={(v, loc) => priceAt(v, loc ?? activeView)}
          getProductStockAt={getProductStockAt}
          getVariantQtyAt={getVariantQtyAt}
          getStatus={getViewStatus}
          getVariants={parseVariants}
          getVariantLabel={getVariantLabel}
          getPhoto={(p) => parsePhotoUrls(p)[0] ?? null}
          onOpen={(p) => setDetailId(p.id)}
          onEdit={handleEdit}
          onAddStock={(p) => openRestock(p.id)}
          onHistory={openProductHistory}
          onDelete={handleDeleteProduct}
          onAdd={handleOpenAddDialog}
          onClearFilters={clearFilters}
          getDefectAt={getDefectAt}
          getVariantDefectAt={getVariantDefectAt}
        />
        </>
        )}

        {/* ── Product details panel ── */}
        <ProductDetailDrawer
          product={products.find((p) => p.id === detailId) ?? null}
          onClose={() => setDetailId(null)}
          locations={visibleLocations}
          defaultLocation={effectiveDefault}
          viewLocation={activeView}
          variantFields={effectiveConfig.variantFields}
          canEdit={canEditInventory}
          canDelete={canDeleteProduct}
          isAdmin={isAdmin}
          getVariantPrice={(v, loc) => priceAt(v, loc ?? activeView)}
          getPhotos={parsePhotoUrls}
          getVariants={parseVariants}
          getProductStockAt={getProductStockAt}
          getVariantQtyAt={getVariantQtyAt}
          getVariantLabel={getVariantLabel}
          getStatus={getViewStatus}
          onEdit={(p) => { setDetailId(null); handleEdit(p); }}
          onAddStock={(p) => { setDetailId(null); openRestock(p.id); }}
          onHistory={openProductHistory}
          onGenerateBarcode={canEditShared ? handleGenerateBarcode : undefined}
          onPrintLabel={(p) => handlePrintLabels([p])}
          onDelete={handleDeleteProduct}
          getDefectAt={getDefectAt}
          getVariantDefectAt={getVariantDefectAt}
        />

        {/* ── Scan a barcode with the camera → open that product ── */}
        <CameraScanDialog open={scanOpen} onOpenChange={setScanOpen} onDetected={handleScannedCode} title="Find product by barcode" />

        {/* ── History of one product (clock icon) ── */}
        {canSeeHistory && (() => {
          const hp = products.find((p) => p.id === historyForId) ?? null;
          return (
            <ProductHistoryDialog
              open={!!hp}
              onOpenChange={(o) => { if (!o) setHistoryForId(null); }}
              product={hp}
              currentStock={hp ? getProductStockAt(hp, "all") : 0}
              onOpenFullHistory={(id) => { setHistoryForId(null); openHistory(id); }}
              panel={historyPanelProps}
            />
          );
        })()}

        {/* ── Business Type / Locations / Categories / Custom Fields settings (extracted component) ── */}
        {/* businessType is "" until the company has chosen, so no card shows as selected */}
        <InventorySettingsDialog
          open={showTypeSelector}
          onOpenChange={setShowTypeSelector}
          businessType={businessTypeChosen ? businessType : ""}
          onSelectBusinessType={handleSelectBusinessType}
          businessTypes={businessTypes}
          customBusinessTypeKeys={Object.keys(customBusinessTypes)}
          onSaveBusinessType={handleSaveBusinessType}
          onRemoveBusinessType={handleRemoveBusinessType}
          canManageBusinessTypes={canEditInventory}
          config={config}
          customFields={customFields}
          onSaveCustomFields={saveCustomFields}
          storeLocations={storeLocations}
          onSaveStoreLocations={saveStoreLocations}
          storeCategories={storeCategories}
          onAddCategory={handleAddCategory}
          onRemoveCategory={handleRemoveCategory}
          canManageCategories={canEditInventory}
        />

        {/* ── Share store ── */}
        <Dialog open={showShare} onOpenChange={setShowShare}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle className={INK}>
                Share your store
              </DialogTitle>
              <DialogDescription>Customers can browse your live catalog at this link.</DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input readOnly value={publicStoreUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Store link" className="h-10 font-mono text-xs" />
              <Button onClick={handleCopyStoreLink} className={`h-10 shrink-0 ${linkCopied ? "bg-emerald-600 hover:bg-emerald-600" : "bg-[#173B2E] hover:bg-[#0d251c]"} text-white`}>
                {linkCopied ? <><CheckCircle className="mr-1.5 h-4 w-4" />Copied</> : <><Copy className="mr-1.5 h-4 w-4" />Copy</>}
              </Button>
            </div>
            {hasLocations && (
              <div>
                <p className="mb-2 text-sm font-medium text-[#132A20]">Links for a single location</p>
                <ul className="space-y-1.5">
                  {visibleLocations.map((loc) => (
                    <li key={loc}>
                      <button type="button" onClick={() => handleCopyLocationLink(loc)}
                        className="flex min-h-[44px] w-full items-center gap-2 rounded-xl border border-black/10 px-3 py-2 text-left text-sm hover:bg-black/[0.03] active:bg-black/[0.05]">
                        <MapPin className="h-4 w-4 text-[#173B2E]/60" />
                        <span className="flex-1 truncate">{loc}</span>
                        {loc === effectiveDefault && <Star className="h-3.5 w-3.5 fill-[#F2C14E] text-[#E0AF3A]" aria-label="Default location" />}
                        <Copy className="h-3.5 w-3.5 text-[#132A20]/40" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <DialogFooter>
              <Button variant="outline" className="h-11 w-full sm:w-auto" onClick={handleOpenStore}><ExternalLink className="mr-1.5 h-4 w-4" />Preview store</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── CSV Preview Dialog ── */}
        <Dialog open={showCSVDialog} onOpenChange={(o) => { if (!o) { setShowCSVDialog(false); setCSVPreviewRows([]); setCSVFileName(""); } }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-5xl overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />CSV import preview</DialogTitle>
              <DialogDescription>
                Review rows before importing. Variant columns detected for: {config.icon} {config.label}
                {customFields.length > 0 && ` + ${customFields.length} custom field(s)`}
                {storeLocations.length > 0 && ` · Locations: ${storeLocations.join(", ")}`}
              </DialogDescription>
            </DialogHeader>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-muted/40 p-3 text-sm">
              <span className="max-w-full truncate font-medium text-muted-foreground">{csvFileName}</span>
              <span className="flex items-center gap-1 text-green-600"><CheckCircle className="h-4 w-4" />{validCount} valid</span>
              {invalidCount > 0 && <span className="flex items-center gap-1 text-red-600"><XCircle className="h-4 w-4" />{invalidCount} errors</span>}
            </div>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>Product</TableHead>
                    <TableHead>Category</TableHead>
                    {effectiveConfig.variantFields.map((f) => <TableHead key={f.key} className="text-xs">{f.label}</TableHead>)}
                    <TableHead>Stock</TableHead>
                    {storeLocations.map((loc) => <TableHead key={loc} className="text-xs">{loc}</TableHead>)}
                    <TableHead>Unit ₹</TableHead>
                    <TableHead>HSN</TableHead>
                    <TableHead>Barcode</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {csvPreviewRows.map((row) => (
                    <TableRow key={row.rowIndex} className={!row.valid ? "bg-red-50" : ""}>
                      <TableCell className="text-xs text-muted-foreground">{row.rowIndex}</TableCell>
                      <TableCell><div className="text-sm font-medium">{row.product_name || <span className="italic text-red-500">missing</span>}</div></TableCell>
                      <TableCell className="text-sm">{row.category || "-"}</TableCell>
                      {effectiveConfig.variantFields.map((f) => <TableCell key={f.key} className="text-sm">{row[f.key] || "-"}</TableCell>)}
                      <TableCell className="text-sm">{row.stock_quantity}</TableCell>
                      {storeLocations.map((loc) => (
                        <TableCell key={loc} className="text-sm">{row.stock_by_location?.[loc] ?? "-"}</TableCell>
                      ))}
                      <TableCell className="text-sm">₹{row.unit_price.toFixed(2)}</TableCell>
                      <TableCell className="text-sm">{row.hsn_code || "-"}</TableCell>
                      <TableCell className="whitespace-nowrap font-mono text-xs">{row.barcode || <span className="font-sans italic text-muted-foreground">auto</span>}</TableCell>
                      <TableCell>
                        {row.valid
                          ? <Badge className="border-green-200 bg-green-100 text-xs text-green-800">✓ Valid</Badge>
                          : <div className="space-y-1">{row.errors.map((e, i) => <Badge key={i} variant="destructive" className="block text-xs">{e}</Badge>)}</div>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <DialogFooter className="flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button variant="outline" className="h-11" onClick={() => csvInputRef.current?.click()}><Upload className="mr-2 h-4 w-4" />Choose another file</Button>
              <Button disabled={csvImporting || validCount === 0} onClick={handleCSVImport} className="h-11 bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                {csvImporting ? "Importing…" : `Import ${validCount} product(s)`}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* ── Add / Edit Dialog (extracted component) ── */}
        <ProductFormDialog
          open={showAddDialog}
          onOpenChange={(o) => { setShowAddDialog(o); if (!o) { setEditingProduct(null); setNewProductBarcode(null); } }}
          editingProduct={editingProduct}
          existingProducts={products}
          initialBarcode={newProductBarcode}
          onOpenExisting={(id, action) => {
            const p = products.find((x) => x.id === id);
            if (!p) return;
            // Close the "Add product" form, then open the existing product
            setShowAddDialog(false);
            setNewProductBarcode(null);
            setEditingProduct(null);
            setTimeout(() => { action === "edit" ? handleEdit(p) : openRestock(p.id); }, 150);
          }}
          config={config}
          effectiveConfig={effectiveConfig}
          customFields={customFields}
          storeLocations={storeLocations}
          categories={categories}
          isAdmin={isAdmin}
          onSave={handleSaveProduct}
          onManageLocations={() => setShowTypeSelector(true)}
          editableLocations={locationRestricted ? visibleLocations : undefined}
          companyDefaultLocation={companyDefault}
          defectRows={visibleDefectRows}
          canEditDefect={canEditInventory}
          defaultLocation={effectiveDefault}
          onDefectChanged={() => { fetchProducts(); }}
          canEditShared={canEditShared}
        />

        {/* ── Add stock (restock) ── */}
        <RestockDialog
          open={restockOpen}
          onOpenChange={setRestockOpen}
          initialProductId={restockProductId}
          products={products}
          canEdit={canEditInventory}
          storeLocations={visibleLocations}
          defaultLocation={effectiveDefault}
          parseVariants={parseVariants}
          getVariantLabel={getVariantLabel}
          getVariantStockTotal={getVariantStockTotal}
          getProductTotalStock={getProductTotalStock}
          onDone={() => { fetchProducts(); }}
        />

        {/* ── Defect / non-saleable stock ── */}
        <DefectStockDialog
          open={defectOpen}
          onOpenChange={setDefectOpen}
          products={products}
          canEdit={canEditInventory}
          storeLocations={visibleLocations}
          defaultLocation={effectiveDefault}
          viewLocation={activeView}
          initialProductId={defectProductId}
          defectRows={visibleDefectRows}
          parseVariants={parseVariants}
          getVariantLabel={getVariantLabel}
          getVariantQtyAt={getVariantQtyAt}
          onDone={() => { fetchProducts(); }}
        />

        {/* ── Reason for edit ── */}
        <Dialog open={!!pendingEditData} onOpenChange={(o) => { if (!o && !savingEdit) setPendingEditData(null); }}>
          <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl">
            <DialogHeader>
              <DialogTitle>Why are you editing this product?</DialogTitle>
              <DialogDescription>
                Add a short note describing what you changed and why. It's saved in the product's edit history.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="edit-note" className="text-sm">Edit description <span className="text-red-500">*</span></Label>
              <Textarea
                id="edit-note"
                autoFocus
                rows={4}
                maxLength={500}
                className="text-base sm:text-sm"
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="e.g. Corrected price after supplier revision; recounted stock at Main Store"
              />
              <p className="text-right text-[11px] text-muted-foreground">{editNote.length}/500</p>
            </div>
            <DialogFooter className="flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" className="h-11" disabled={savingEdit} onClick={() => setPendingEditData(null)}>Back to editing</Button>
              <Button
                disabled={savingEdit || editNote.trim().length < 3}
                onClick={handleConfirmEdit}
                className="h-11 bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]"
              >
                {savingEdit ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

      </div>
    </div>
  );
};

export default Inventory;