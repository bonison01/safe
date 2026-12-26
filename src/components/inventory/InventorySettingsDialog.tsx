// src/components/inventory/InventorySettingsDialog.tsx
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { Settings2, Plus, X, CheckCircle, MapPin, Tags, Pencil, Trash2 } from "lucide-react";
import { type BusinessTypeConfig, type VariantField, type FieldType } from "./ProductFormDialog";

interface BusinessTypeInput {
  label: string;
  icon: string;
  variantFields: VariantField[];
}

interface InventorySettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessType: string;
  onSelectBusinessType: (key: string) => void;
  // ── Business categories: built-in + the company's own (stored in the database) ──
  businessTypes: Record<string, BusinessTypeConfig>;
  customBusinessTypeKeys: string[];
  onSaveBusinessType: (key: string | null, input: BusinessTypeInput) => Promise<boolean>;
  onRemoveBusinessType: (key: string) => Promise<void>;
  canManageBusinessTypes: boolean;
  config: BusinessTypeConfig; // raw config for the currently-selected business type
  customFields: VariantField[];
  onSaveCustomFields: (fields: VariantField[]) => void;
  storeLocations: string[];
  onSaveStoreLocations: (locations: string[]) => void;
  // ── Company product categories (stored in the database) ──
  storeCategories: string[];
  onAddCategory: (name: string) => Promise<boolean>;
  onRemoveCategory: (name: string) => Promise<void>;
  canManageCategories: boolean;
}

// Keys that would clash with CSV columns / variant properties
const RESERVED_FIELD_KEYS = new Set([
  "id", "product_name", "description", "category", "unit", "stock_quantity", "unit_price",
  "cost_price", "hsn_code", "min_stock_level", "stock_by_location",
]);

const makeFieldKey = (label: string, existingKeys: string[]) => {
  let base = label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "field";
  if (RESERVED_FIELD_KEYS.has(base)) base = `${base}_field`;
  let key = base;
  let n = 2;
  while (existingKeys.includes(key)) key = `${base}_${n++}`;
  return key;
};

const ICON_PRESETS = ["📦", "🛍️", "🔧", "📚", "🍽️", "🚗", "💄", "🌾", "🧴", "🖨️"];

export function InventorySettingsDialog({
  open, onOpenChange, businessType, onSelectBusinessType,
  businessTypes, customBusinessTypeKeys, onSaveBusinessType, onRemoveBusinessType, canManageBusinessTypes,
  config, customFields, onSaveCustomFields, storeLocations, onSaveStoreLocations,
  storeCategories, onAddCategory, onRemoveCategory, canManageCategories,
}: InventorySettingsDialogProps) {
  // ── Custom field editor (local UI state) ────────────────
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState("");
  const [newFieldType, setNewFieldType] = useState<FieldType>("text");
  const [newFieldOptions, setNewFieldOptions] = useState("");

  // ── Location editor (local UI state) ────────────────────
  const [showLocationEditor, setShowLocationEditor] = useState(false);
  const [newLocationName, setNewLocationName] = useState("");

  // ── Category editor (local UI state) ────────────────────
  const [showCategoryEditor, setShowCategoryEditor] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [savingCategory, setSavingCategory] = useState(false);

  // ── Business category editor (local UI state) ───────────
  const [showBTEditor, setShowBTEditor] = useState(false);
  const [btEditingKey, setBtEditingKey] = useState<string | null>(null); // null = creating new
  const [btLabel, setBtLabel] = useState("");
  const [btIcon, setBtIcon] = useState("📦");
  const [btFields, setBtFields] = useState<VariantField[]>([]);
  const [btFieldLabel, setBtFieldLabel] = useState("");
  const [btFieldType, setBtFieldType] = useState<FieldType>("text");
  const [btFieldOptions, setBtFieldOptions] = useState("");
  const [btSaving, setBtSaving] = useState(false);

  const resetBTFieldInputs = () => { setBtFieldLabel(""); setBtFieldType("text"); setBtFieldOptions(""); };

  const closeBTEditor = () => {
    setShowBTEditor(false);
    setBtEditingKey(null);
    setBtLabel(""); setBtIcon("📦"); setBtFields([]);
    resetBTFieldInputs();
  };

  const openNewBT = () => {
    setBtEditingKey(null);
    setBtLabel(""); setBtIcon("📦"); setBtFields([]);
    resetBTFieldInputs();
    setShowBTEditor(true);
  };

  const openEditBT = (key: string) => {
    const cfg = businessTypes[key];
    if (!cfg) return;
    setBtEditingKey(key);
    setBtLabel(cfg.label);
    setBtIcon(cfg.icon);
    setBtFields(cfg.variantFields.map((f) => ({ ...f })));
    resetBTFieldInputs();
    setShowBTEditor(true);
  };

  const addBTField = () => {
    const label = btFieldLabel.trim();
    if (!label) { toast({ title: "Field label required", variant: "destructive" }); return; }
    if (btFieldType === "select" && !btFieldOptions.trim()) { toast({ title: "Add at least one option", variant: "destructive" }); return; }
    if (btFields.some((f) => f.label.toLowerCase() === label.toLowerCase())) {
      toast({ title: "A field with this label already exists", variant: "destructive" }); return;
    }
    const field: VariantField = {
      key: makeFieldKey(label, btFields.map((f) => f.key)),
      label,
      type: btFieldType,
      ...(btFieldType === "select" ? { options: btFieldOptions.split(",").map((o) => o.trim()).filter(Boolean) } : {}),
      placeholder: `Enter ${label.toLowerCase()}`,
    };
    setBtFields((prev) => [...prev, field]);
    resetBTFieldInputs();
  };

  const removeBTField = (idx: number) => setBtFields((prev) => prev.filter((_, i) => i !== idx));

  const saveBT = async () => {
    if (btSaving) return;
    setBtSaving(true);
    const ok = await onSaveBusinessType(btEditingKey, { label: btLabel, icon: btIcon, variantFields: btFields });
    setBtSaving(false);
    if (ok) closeBTEditor();
  };

  const handleRemoveBT = async (key: string) => {
    const label = businessTypes[key]?.label ?? "this business category";
    if (!confirm(`Remove "${label}"? Products already created keep their data.`)) return;
    await onRemoveBusinessType(key);
    if (btEditingKey === key) closeBTEditor();
  };

  const addLocation = () => {
    const name = newLocationName.trim();
    if (!name) { toast({ title: "Location name required", variant: "destructive" }); return; }
    if (storeLocations.some((l) => l.toLowerCase() === name.toLowerCase())) {
      toast({ title: "Location already exists", variant: "destructive" }); return;
    }
    onSaveStoreLocations([...storeLocations, name]);
    setNewLocationName(""); setShowLocationEditor(false);
    toast({ title: `"${name}" added ✅` });
  };

  const removeLocation = (name: string) => {
    onSaveStoreLocations(storeLocations.filter((l) => l !== name));
    toast({ title: `"${name}" removed` });
  };

  const addCategory = async () => {
    if (savingCategory) return;
    setSavingCategory(true);
    const ok = await onAddCategory(newCategoryName);
    setSavingCategory(false);
    if (ok) { setNewCategoryName(""); setShowCategoryEditor(false); }
  };

  const addCustomField = () => {
    if (!newFieldLabel.trim()) { toast({ title: "Label required", variant: "destructive" }); return; }
    if (newFieldType === "select" && !newFieldOptions.trim()) { toast({ title: "Add at least one option", variant: "destructive" }); return; }
    const key = `custom_${newFieldLabel.toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, "")}_${Date.now()}`;
    const newField: VariantField = {
      key, label: newFieldLabel.trim(), type: newFieldType,
      ...(newFieldType === "select" ? { options: newFieldOptions.split(",").map((o) => o.trim()).filter(Boolean) } : {}),
      placeholder: `Enter ${newFieldLabel.trim().toLowerCase()}`,
    };
    onSaveCustomFields([...customFields, newField]);
    setNewFieldLabel(""); setNewFieldOptions(""); setNewFieldType("text");
    setShowCustomEditor(false);
    toast({ title: `"${newField.label}" field added ✅` });
  };

  const removeCustomField = (idx: number) => {
    const field = customFields[idx];
    onSaveCustomFields(customFields.filter((_, i) => i !== idx));
    toast({ title: `"${field.label}" removed` });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) {
          setShowCustomEditor(false); setShowLocationEditor(false);
          setShowCategoryEditor(false); setNewCategoryName("");
          closeBTEditor();
        }
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Settings2 className="w-5 h-5" />Inventory Settings</DialogTitle>
          <DialogDescription>Choose your business category and customize its stock fields.</DialogDescription>
        </DialogHeader>

        {/* Business categories */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-gray-700">Business category</p>
            <p className="text-xs text-gray-500 mt-0.5">Each category has its own stock fields. Add your own and choose the fields it needs.</p>
          </div>
          {canManageBusinessTypes && (
            <Button size="sm" variant="outline" onClick={openNewBT} className="text-orange-700 border-orange-300 hover:bg-orange-50 shrink-0">
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Business Category
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {Object.entries(businessTypes).map(([key, cfg]) => {
            const isCustom = customBusinessTypeKeys.includes(key);
            return (
              <div key={key} className="relative">
                <button
                  onClick={() => onSelectBusinessType(key)}
                  className={`w-full flex items-center gap-3 p-4 rounded-xl border-2 text-left transition-all ${businessType === key ? "border-green-500 bg-green-50 shadow-sm" : "border-gray-200 hover:border-gray-300 hover:bg-gray-50"}`}>
                  <span className="text-2xl">{cfg.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-sm text-gray-800 flex items-center gap-1.5">
                      <span className="truncate">{cfg.label}</span>
                      {isCustom && <span className="text-[10px] bg-orange-100 text-orange-700 rounded px-1.5 py-0.5 shrink-0">custom</span>}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{cfg.variantFields.map((f) => f.label).join(", ")}</p>
                  </div>
                  {businessType === key && <CheckCircle className="w-4 h-4 text-green-500 shrink-0" />}
                </button>
                {isCustom && canManageBusinessTypes && (
                  <div className="absolute top-1 right-1 flex gap-0.5">
                    <button type="button" onClick={() => openEditBT(key)} className="p-1 rounded text-gray-400 hover:text-green-600 hover:bg-white/80" aria-label={`Edit ${cfg.label}`}>
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => handleRemoveBT(key)} className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-white/80" aria-label={`Remove ${cfg.label}`}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {showBTEditor && canManageBusinessTypes && (
          <div className="border-2 border-orange-200 rounded-xl p-4 bg-orange-50 space-y-3">
            <p className="text-sm font-semibold text-orange-800">{btEditingKey ? "Edit Business Category" : "New Business Category"}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-xs mb-1 block">Name *</Label>
                <Input placeholder="e.g. Stationery, Hardware, Cosmetics" value={btLabel} maxLength={60} onChange={(e) => setBtLabel(e.target.value)} className="h-8 text-sm bg-white" />
              </div>
              <div>
                <Label className="text-xs mb-1 block">Icon</Label>
                <Input value={btIcon} maxLength={8} onChange={(e) => setBtIcon(e.target.value)} className="h-8 text-sm bg-white" />
              </div>
            </div>
            <div className="flex flex-wrap gap-1">
              {ICON_PRESETS.map((ic) => (
                <button key={ic} type="button" onClick={() => setBtIcon(ic)}
                  className={`w-8 h-8 rounded-md border text-base ${btIcon === ic ? "border-orange-400 bg-white" : "border-transparent hover:bg-white/70"}`}>{ic}</button>
              ))}
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs block">Stock fields for this category *</Label>
              {btFields.length === 0 && <p className="text-xs text-gray-400 italic">No fields yet. Add the fields each product variant needs (e.g. Size, Brand, Expiry).</p>}
              {btFields.map((field, idx) => (
                <div key={field.key} className="flex items-center justify-between bg-white border border-orange-200 rounded-lg px-3 py-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${field.type === "select" ? "bg-blue-100 text-blue-700" : field.type === "number" ? "bg-purple-100 text-purple-700" : "bg-gray-200 text-gray-600"}`}>{field.type}</span>
                    <span className="text-sm font-medium text-gray-800">{field.label}</span>
                    {field.options && <span className="text-xs text-gray-400">({field.options.slice(0, 3).join(", ")}{field.options.length > 3 ? "…" : ""})</span>}
                  </div>
                  <button type="button" onClick={() => removeBTField(idx)} className="text-red-400 hover:text-red-600 p-1 ml-2 shrink-0" aria-label={`Remove ${field.label}`}>
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-dashed border-orange-300 p-3 space-y-2 bg-white/60">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-xs mb-1 block">Field label</Label>
                  <Input placeholder="e.g. Size, Brand, Warranty" value={btFieldLabel} onChange={(e) => setBtFieldLabel(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addBTField(); } }} className="h-8 text-sm bg-white" />
                </div>
                <div>
                  <Label className="text-xs mb-1 block">Type</Label>
                  <Select value={btFieldType} onValueChange={(v: FieldType) => setBtFieldType(v)}>
                    <SelectTrigger className="h-8 text-sm bg-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="text">Text (free input)</SelectItem>
                      <SelectItem value="number">Number</SelectItem>
                      <SelectItem value="select">Dropdown (options)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {btFieldType === "select" && (
                <div>
                  <Label className="text-xs mb-1 block">Dropdown options <span className="text-gray-400">(comma separated)</span></Label>
                  <Input placeholder="e.g. Small, Medium, Large" value={btFieldOptions} onChange={(e) => setBtFieldOptions(e.target.value)} className="h-8 text-sm bg-white" />
                </div>
              )}
              <Button type="button" size="sm" variant="outline" onClick={addBTField} className="text-orange-700 border-orange-300 hover:bg-orange-50">
                <Plus className="w-3.5 h-3.5 mr-1" /> Add field
              </Button>
            </div>

            <div className="flex gap-2">
              <Button size="sm" className="bg-orange-600 hover:bg-orange-700 text-white" disabled={btSaving || !btLabel.trim() || btFields.length === 0} onClick={saveBT}>
                {btSaving ? "Saving…" : btEditingKey ? "Save changes" : "Add category"}
              </Button>
              <Button size="sm" variant="outline" disabled={btSaving} onClick={closeBTEditor}>Cancel</Button>
            </div>
          </div>
        )}

        {/* Store Locations */}
        <div className="flex items-center gap-3 my-1">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-xs text-gray-400 uppercase tracking-wide">Store Locations</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-700">Track stock by location</p>
              <p className="text-xs text-gray-500 mt-0.5">e.g. Delhi, Imphal, Guwahati — split variant stock per location and get location-specific store links.</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setShowLocationEditor(true)} className="text-blue-700 border-blue-300 hover:bg-blue-50 shrink-0">
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Location
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {storeLocations.map((loc) => (
              <span key={loc} className="flex items-center gap-1.5 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium rounded-full pl-3 pr-1.5 py-1">
                <MapPin className="w-3 h-3" /> {loc}
                <button onClick={() => removeLocation(loc)} className="text-blue-400 hover:text-red-500 transition-colors ml-1 p-0.5"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {storeLocations.length === 0 && <p className="text-xs text-gray-400 text-center py-2 italic">No locations added. Stock is tracked as a single total per variant.</p>}
          </div>
          {showLocationEditor && (
            <div className="flex gap-2 mt-2">
              <Input placeholder="e.g. Delhi, Imphal, Guwahati" value={newLocationName} onChange={(e) => setNewLocationName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addLocation(); }} className="h-8 text-sm" />
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white" onClick={addLocation}>Add</Button>
              <Button size="sm" variant="outline" onClick={() => { setShowLocationEditor(false); setNewLocationName(""); }}>Cancel</Button>
            </div>
          )}
        </div>

        {/* Product Categories */}
        <div className="flex items-center gap-3 my-1">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-xs text-gray-400 uppercase tracking-wide">Product Categories</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-gray-700">Categories for your company</p>
              <p className="text-xs text-gray-500 mt-0.5">e.g. Laptop, Accessories, Storage — used in the product form and the Category filter. Saved to your account.</p>
            </div>
            {canManageCategories && (
              <Button size="sm" variant="outline" onClick={() => setShowCategoryEditor(true)} className="text-purple-700 border-purple-300 hover:bg-purple-50 shrink-0">
                <Plus className="w-3.5 h-3.5 mr-1" /> Add Category
              </Button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {storeCategories.map((cat) => (
              <span key={cat} className="flex items-center gap-1.5 bg-purple-50 border border-purple-200 text-purple-700 text-xs font-medium rounded-full pl-3 pr-1.5 py-1">
                <Tags className="w-3 h-3" /> {cat}
                {canManageCategories && (
                  <button onClick={() => onRemoveCategory(cat)} className="text-purple-400 hover:text-red-500 transition-colors ml-1 p-0.5" aria-label={`Remove ${cat}`}>
                    <X className="w-3 h-3" />
                  </button>
                )}
              </span>
            ))}
            {storeCategories.length === 0 && <p className="text-xs text-gray-400 text-center py-2 italic">No categories added yet. Categories already used by products still show in the filter.</p>}
          </div>
          {showCategoryEditor && canManageCategories && (
            <div className="flex gap-2 mt-2">
              <Input
                autoFocus
                placeholder="e.g. Laptop, Accessories, Storage"
                value={newCategoryName}
                maxLength={60}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") addCategory(); }}
                className="h-8 text-sm"
              />
              <Button size="sm" className="bg-purple-600 hover:bg-purple-700 text-white" disabled={savingCategory || !newCategoryName.trim()} onClick={addCategory}>
                {savingCategory ? "Adding…" : "Add"}
              </Button>
              <Button size="sm" variant="outline" disabled={savingCategory} onClick={() => { setShowCategoryEditor(false); setNewCategoryName(""); }}>Cancel</Button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 my-1">
          <div className="flex-1 h-px bg-gray-200" />
          <span className="text-xs text-gray-400 uppercase tracking-wide">Customize Fields</span>
          <div className="flex-1 h-px bg-gray-200" />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-gray-700">Fields for {config.icon} {config.label}</p>
            <Button size="sm" variant="outline" onClick={() => setShowCustomEditor(true)} className="text-green-700 border-green-300 hover:bg-green-50">
              <Plus className="w-3.5 h-3.5 mr-1" /> Add Field
            </Button>
          </div>
          <div className="space-y-1.5">
            {config.variantFields.map((field) => (
              <div key={field.key} className="flex items-center justify-between bg-gray-50 border border-gray-200 rounded-lg px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${field.type === "select" ? "bg-blue-100 text-blue-700" : field.type === "number" ? "bg-purple-100 text-purple-700" : "bg-gray-200 text-gray-600"}`}>{field.type}</span>
                  <span className="text-sm font-medium text-gray-800">{field.label}</span>
                  {field.options && <span className="text-xs text-gray-400">({field.options.slice(0, 3).join(", ")}{field.options.length > 3 ? "…" : ""})</span>}
                </div>
                <span className="text-xs text-gray-400 italic">built-in</span>
              </div>
            ))}
            {customFields.map((field, idx) => (
              <div key={field.key} className="flex items-center justify-between bg-green-50 border border-green-200 rounded-lg px-3 py-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${field.type === "select" ? "bg-blue-100 text-blue-700" : field.type === "number" ? "bg-purple-100 text-purple-700" : "bg-gray-200 text-gray-600"}`}>{field.type}</span>
                  <span className="text-sm font-medium text-gray-800">{field.label}</span>
                  {field.options && <span className="text-xs text-gray-400">({field.options.slice(0, 3).join(", ")}{field.options.length > 3 ? "…" : ""})</span>}
                  <span className="text-xs bg-green-200 text-green-700 rounded px-1.5 py-0.5">custom</span>
                </div>
                <button onClick={() => removeCustomField(idx)} className="text-red-400 hover:text-red-600 transition-colors p-1 ml-2 shrink-0">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
            {customFields.length === 0 && <p className="text-xs text-gray-400 text-center py-2 italic">No custom fields yet. Click "Add Field" to add one.</p>}
          </div>
          {showCustomEditor && (
            <div className="border-2 border-green-200 rounded-xl p-4 bg-green-50 space-y-3 mt-2">
              <p className="text-sm font-semibold text-green-800">New Custom Field</p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-xs mb-1 block">Field Label *</Label>
                  <Input placeholder="e.g. Material, Warranty, SKU" value={newFieldLabel} onChange={(e) => setNewFieldLabel(e.target.value)} className="h-8 text-sm" />
                </div>
                <div>
                  <Label className="text-xs mb-1 block">Field Type</Label>
                  <Select value={newFieldType} onValueChange={(v: FieldType) => setNewFieldType(v)}>
                    <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="text">Text (free input)</SelectItem>
                      <SelectItem value="number">Number</SelectItem>
                      <SelectItem value="select">Dropdown (options)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {newFieldType === "select" && (
                <div>
                  <Label className="text-xs mb-1 block">Dropdown Options <span className="text-gray-400">(comma separated)</span></Label>
                  <Input placeholder="e.g. Small, Medium, Large, XL" value={newFieldOptions} onChange={(e) => setNewFieldOptions(e.target.value)} className="h-8 text-sm" />
                </div>
              )}
              <div className="flex gap-2">
                <Button size="sm" className="bg-green-600 hover:bg-green-700 text-white" onClick={addCustomField}>Add Field</Button>
                <Button size="sm" variant="outline" onClick={() => { setShowCustomEditor(false); setNewFieldLabel(""); setNewFieldOptions(""); setNewFieldType("text"); }}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
        <p className="text-xs text-gray-400 text-center">Extra fields added here are saved per account. Switching business category clears them.</p>
      </DialogContent>
    </Dialog>
  );
}