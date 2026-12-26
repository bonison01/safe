// src/components/inventory/BusinessCategoriesCard.tsx
// Compact business-category picker. The choice is saved to the database
// (inventory_settings) so it follows the company to any device or session.
// The company's own categories live in inventory_business_types.
// Designed to sit inside a settings section: no outer card, no big header.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import {
  AlertCircle, ArrowDown, ArrowUp, Check, CheckCircle2, ChevronDown, Hash, List, Loader2,
  Lock, Pencil, Plus, RefreshCw, Search, Trash2, Type, X,
} from "lucide-react";
import {
  BUSINESS_TYPES,
  type BusinessTypeConfig, type VariantField, type FieldType,
} from "@/components/inventory/ProductFormDialog";

interface BusinessCategoriesCardProps {
  ownerId: string | null;
  canEdit?: boolean; // admins/owner or a custom role with "inventory_edit"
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

const buildDefaultVariant = (fields: VariantField[]): Record<string, any> =>
  Object.fromEntries(
    fields.map((f) => [f.key, f.type === "number" ? 0 : f.type === "select" ? (f.options?.[0] ?? "") : ""])
  );

const ICON_PRESETS = ["📦", "🛍️", "🔧", "📚", "🍽️", "🚗", "💄", "🌾", "🧴", "🖨️", "🧵", "💊"];
const FIELD_SUGGESTIONS = ["Size", "Color", "Brand", "Model", "Material", "Weight", "Expiry date", "Warranty"];

const TYPE_META: Record<FieldType, { label: string; icon: typeof Type }> = {
  text: { label: "Text", icon: Type },
  number: { label: "Number", icon: Hash },
  select: { label: "Dropdown", icon: List },
};

const INK = "text-[#132A20]";

export function BusinessCategoriesCard({ ownerId, canEdit = false }: BusinessCategoriesCardProps) {
  const [customTypes, setCustomTypes] = useState<Record<string, BusinessTypeConfig>>({});
  const [selected, setSelected] = useState("clothing");
  const [chosen, setChosen] = useState(true); // false = this company has never picked one
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  // ── Confirmations ──────────────────────────────────────
  const [confirmSwitch, setConfirmSwitch] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);

  // ── Editor ─────────────────────────────────────────────
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null); // null = creating new
  const [label, setLabel] = useState("");
  const [icon, setIcon] = useState("📦");
  const [fields, setFields] = useState<VariantField[]>([]);
  const [fieldLabel, setFieldLabel] = useState("");
  const [fieldType, setFieldType] = useState<FieldType>("text");
  const [fieldOptions, setFieldOptions] = useState("");
  const [saving, setSaving] = useState(false);

  const allTypes: Record<string, BusinessTypeConfig> = { ...BUSINESS_TYPES, ...customTypes };
  const activeConfig = chosen ? allTypes[selected] : undefined;

  useEffect(() => { if (ownerId) load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [ownerId]);

  // ── Database ───────────────────────────────────────────
  const load = async () => {
    if (!ownerId) return;
    // Never show the previous company's data while the new one loads
    setCustomTypes({});
    setSelected("clothing");
    setChosen(true);
    setLoadError(false);
    setLoading(true);
    try {
      const { data: rows, error } = await (supabase as any)
        .from("inventory_business_types")
        .select("key,label,icon,variant_fields,default_variant")
        .eq("owner_id", ownerId)
        .order("created_at");
      if (error) throw error;

      const custom: Record<string, BusinessTypeConfig> = {};
      ((rows || []) as any[]).forEach((r) => {
        const vf: VariantField[] = Array.isArray(r.variant_fields) ? r.variant_fields : [];
        custom[r.key] = {
          label: r.label,
          icon: r.icon || "📦",
          variantFields: vf,
          defaultVariant: r.default_variant && typeof r.default_variant === "object" ? r.default_variant : buildDefaultVariant(vf),
        };
      });
      setCustomTypes(custom);

      const { data: s, error: sError } = await (supabase as any)
        .from("inventory_settings")
        .select("business_type")
        .eq("owner_id", ownerId)
        .maybeSingle();
      if (sError) throw sError;

      const isValid = (k?: string | null) => !!k && (!!BUSINESS_TYPES[k] || !!custom[k]);
      if (s && isValid(s.business_type)) {
        setSelected(s.business_type);
        setChosen(true);
      } else {
        // One-time migration of the old browser-only choice into the database
        const local = localStorage.getItem(`inventory_business_type_${ownerId}`);
        if (isValid(local) && (await saveChoice(local as string))) {
          setSelected(local as string);
          setChosen(true);
        } else {
          setChosen(false);
        }
      }
    } catch (e: any) {
      console.error(e);
      setLoadError(true);
      toast({ title: "Couldn't load business categories", description: e?.message, variant: "destructive" });
    }
    setLoading(false);
  };

  // Saves the choice and confirms the row really exists in the database afterwards.
  const saveChoice = async (key: string): Promise<boolean> => {
    if (!ownerId) return false;
    const { data, error } = await (supabase as any)
      .from("inventory_settings")
      .upsert({ owner_id: ownerId, business_type: key, updated_at: new Date().toISOString() }, { onConflict: "owner_id" })
      .select("business_type")
      .maybeSingle();
    if (error || !data || data.business_type !== key) {
      console.error(error ?? "Upsert returned no row (check RLS policy on inventory_settings)");
      toast({
        title: "Couldn't save your business category",
        description: error?.message ?? "The database didn't confirm the change. Check the inventory_settings table and its policies.",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  // ── Selecting ──────────────────────────────────────────
  const extraFieldCount = () => {
    if (!ownerId) return 0;
    try {
      const parsed = JSON.parse(localStorage.getItem(`inventory_custom_fields_${ownerId}`) || "[]");
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch { return 0; }
  };

  const applySelect = async (key: string) => {
    setSavingKey(key);
    const ok = await saveChoice(key); // database first, UI second
    setSavingKey(null);
    if (!ok) return;
    setSelected(key);
    setChosen(true);
    if (ownerId) localStorage.removeItem(`inventory_custom_fields_${ownerId}`);
    toast({ title: `${allTypes[key]?.label ?? "Category"} selected`, description: "Saved to your account." });
  };

  const requestSelect = (key: string) => {
    if (!allTypes[key] || savingKey) return;
    if (chosen && key === selected) return;
    if (!canEdit) {
      toast({ title: "Access denied", description: "You don't have permission to change the business category.", variant: "destructive" });
      return;
    }
    // Only interrupt when switching would actually wipe something
    if (chosen && extraFieldCount() > 0) setConfirmSwitch(key);
    else void applySelect(key);
  };

  // ── Editor helpers ─────────────────────────────────────
  const resetFieldInputs = () => { setFieldLabel(""); setFieldType("text"); setFieldOptions(""); };

  const closeEditor = () => {
    setEditorOpen(false);
    setEditingKey(null);
    setLabel(""); setIcon("📦"); setFields([]);
    resetFieldInputs();
  };

  const openNew = () => {
    if (!canEdit) return;
    setEditingKey(null);
    setLabel(""); setIcon("📦"); setFields([]);
    resetFieldInputs();
    setEditorOpen(true);
  };

  const openEdit = (key: string) => {
    if (!canEdit) return;
    const cfg = customTypes[key];
    if (!cfg) return;
    setEditingKey(key);
    setLabel(cfg.label);
    setIcon(cfg.icon);
    setFields(cfg.variantFields.map((f) => ({ ...f })));
    resetFieldInputs();
    setEditorOpen(true);
  };

  const addFieldWith = (rawLabel: string, type: FieldType, rawOptions: string): boolean => {
    const l = rawLabel.trim();
    if (!l) { toast({ title: "Give the field a label", variant: "destructive" }); return false; }
    const options = rawOptions.split(",").map((o) => o.trim()).filter(Boolean);
    if (type === "select" && options.length === 0) {
      toast({ title: "Add at least one dropdown option", variant: "destructive" }); return false;
    }
    if (fields.some((f) => f.label.toLowerCase() === l.toLowerCase())) {
      toast({ title: "This category already has that field", variant: "destructive" }); return false;
    }
    const field: VariantField = {
      key: makeFieldKey(l, fields.map((f) => f.key)),
      label: l,
      type,
      ...(type === "select" ? { options } : {}),
      placeholder: `Enter ${l.toLowerCase()}`,
    };
    setFields((prev) => [...prev, field]);
    return true;
  };

  const addField = () => { if (addFieldWith(fieldLabel, fieldType, fieldOptions)) resetFieldInputs(); };
  const removeField = (idx: number) => setFields((prev) => prev.filter((_, i) => i !== idx));
  const moveField = (idx: number, dir: -1 | 1) =>
    setFields((prev) => {
      const j = idx + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[j]] = [next[j], next[idx]];
      return next;
    });

  const handleSave = async () => {
    if (!ownerId || saving) return;
    if (!canEdit) {
      toast({ title: "Access denied", description: "You don't have permission to edit business categories.", variant: "destructive" });
      return;
    }
    const name = label.trim().replace(/\s+/g, " ");
    const iconValue = icon.trim() || "📦";
    if (!name) { toast({ title: "Name your category", variant: "destructive" }); return; }
    if (fields.length === 0) { toast({ title: "Add at least one stock field", variant: "destructive" }); return; }
    if (Object.entries(allTypes).some(([k, c]) => k !== editingKey && c.label.toLowerCase() === name.toLowerCase())) {
      toast({ title: "A business category with this name already exists", variant: "destructive" });
      return;
    }

    setSaving(true);
    const defaultVariant = buildDefaultVariant(fields);

    if (editingKey) {
      const { error } = await (supabase as any)
        .from("inventory_business_types")
        .update({ label: name, icon: iconValue, variant_fields: fields, default_variant: defaultVariant, updated_at: new Date().toISOString() })
        .eq("owner_id", ownerId)
        .eq("key", editingKey);
      setSaving(false);
      if (error) {
        console.error(error);
        toast({ title: "Couldn't update the category", description: error.message, variant: "destructive" });
        return;
      }
      setCustomTypes((prev) => ({ ...prev, [editingKey]: { label: name, icon: iconValue, variantFields: fields, defaultVariant } }));
      toast({ title: `${name} updated` });
      closeEditor();
      return;
    }

    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || Date.now().toString(36);
    let newKey = `c_${slug}`;
    if (allTypes[newKey]) newKey = `${newKey}_${Date.now().toString(36)}`;
    const { error } = await (supabase as any).from("inventory_business_types").insert({
      owner_id: ownerId, key: newKey, label: name, icon: iconValue, variant_fields: fields, default_variant: defaultVariant,
    });
    setSaving(false);
    if (error) {
      if (error.code === "23505") toast({ title: "A business category with this name already exists", variant: "destructive" });
      else { console.error(error); toast({ title: "Couldn't add the category", description: error.message, variant: "destructive" }); }
      return;
    }
    setCustomTypes((prev) => ({ ...prev, [newKey]: { label: name, icon: iconValue, variantFields: fields, defaultVariant } }));
    toast({ title: `${name} added`, description: "Select it to use its stock fields." });
    closeEditor();
  };

  const handleRemove = async () => {
    const key = removeTarget;
    if (!ownerId || !key || !customTypes[key] || !canEdit) return;
    const name = customTypes[key].label;
    setRemoving(true);
    const { error } = await (supabase as any)
      .from("inventory_business_types")
      .delete()
      .eq("owner_id", ownerId)
      .eq("key", key);
    if (error) {
      setRemoving(false);
      console.error(error);
      toast({ title: "Couldn't remove the category", description: error.message, variant: "destructive" });
      return;
    }
    setCustomTypes((prev) => { const next = { ...prev }; delete next[key]; return next; });
    if (chosen && selected === key) {
      // The active category was deleted: fall back to the built-in default and save that too
      localStorage.removeItem(`inventory_custom_fields_${ownerId}`);
      if (await saveChoice("clothing")) { setSelected("clothing"); setChosen(true); }
      else setChosen(false);
    }
    setRemoving(false);
    setRemoveTarget(null);
    toast({ title: `${name} removed` });
  };

  // ── Derived list ───────────────────────────────────────
  const q = query.trim().toLowerCase();
  const entries = Object.entries(allTypes).filter(
    ([, cfg]) => !q || cfg.label.toLowerCase().includes(q) || cfg.variantFields.some((f) => f.label.toLowerCase().includes(q))
  );
  const showSearch = Object.keys(allTypes).length > 8;

  // ── Render ─────────────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <div className="h-10 animate-pulse rounded-xl bg-black/[0.05]" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-[54px] animate-pulse rounded-xl bg-black/[0.04]" />)}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/70 px-3 py-2.5">
        <p className="flex items-center gap-2 text-sm text-red-700"><AlertCircle className="h-4 w-4" />Couldn't load business categories.</p>
        <Button type="button" size="sm" variant="outline" onClick={load} className="h-8"><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Retry</Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Slim status strip */}
      {activeConfig ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-[#173B2E] px-3 py-2 text-white">
          <span className="text-xl leading-none">{activeConfig.icon}</span>
          <span className="text-sm font-semibold">{activeConfig.label}</span>
          <span className="hidden min-w-0 flex-1 truncate text-xs text-white/60 sm:block">
            {activeConfig.variantFields.map((f) => f.label).join(" · ")}
          </span>
          <span className="ml-auto flex items-center gap-1 text-xs text-[#F2C14E]">
            {savingKey ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            {savingKey ? "Saving…" : "Saved to your account"}
          </span>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[#F2C14E] bg-[#F2C14E]/10 px-3 py-2 text-sm text-[#132A20]/80">
          {canEdit ? "Pick how you track stock. It's saved to your account, so you only do this once." : "No category chosen yet. Ask an admin to pick one."}
        </div>
      )}

      {!canEdit && (
        <p className="flex items-center gap-1.5 text-xs text-[#132A20]/55"><Lock className="h-3 w-3" />View only. You can't change the category.</p>
      )}

      {showSearch && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search categories"
            aria-label="Search business categories" className="h-9 rounded-lg border-black/10 pl-9 text-sm" />
        </div>
      )}

      {/* Compact tiles */}
      <div role="radiogroup" aria-label="Business category" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {entries.map(([key, cfg]) => {
          const isCustom = !!customTypes[key];
          const isSelected = chosen && selected === key;
          const isSaving = savingKey === key;
          return (
            <div key={key} className="relative">
              <button
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={!!savingKey}
                onClick={() => requestSelect(key)}
                title={cfg.variantFields.map((f) => f.label).join(", ")}
                className={`flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 pr-7 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50 ${
                  isSelected ? "border-[#173B2E] bg-[#173B2E]/[0.05] ring-1 ring-[#173B2E]" : "border-black/10 bg-white hover:border-[#173B2E]/40"
                } ${!canEdit && !isSelected ? "cursor-default" : ""}`}
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F3] text-lg">{cfg.icon}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-sm font-medium leading-tight ${INK}`}>{cfg.label}</span>
                  <span className="block truncate text-[11px] text-[#132A20]/50">
                    {cfg.variantFields.length} field{cfg.variantFields.length === 1 ? "" : "s"}{isCustom ? " · yours" : ""}
                  </span>
                </span>
              </button>
              {isSaving ? (
                <Loader2 className="pointer-events-none absolute right-1.5 top-1.5 h-4 w-4 animate-spin text-[#173B2E]" />
              ) : isSelected ? (
                <span className="pointer-events-none absolute right-1.5 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#173B2E] text-[#F2C14E]">
                  <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                </span>
              ) : null}
              {isCustom && canEdit && (
                <button type="button" onClick={() => openEdit(key)} aria-label={`Edit ${cfg.label}`}
                  className="absolute bottom-1 right-1 rounded p-1 text-[#132A20]/40 hover:bg-black/5 hover:text-[#173B2E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">
                  <Pencil className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
        {canEdit && !q && (
          <button type="button" onClick={openNew}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#173B2E]/30 px-2.5 py-2 text-sm font-medium text-[#173B2E] hover:bg-[#173B2E]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/50">
            <Plus className="h-4 w-4" /> New category
          </button>
        )}
      </div>

      {entries.length === 0 && (
        <p className="py-4 text-center text-sm text-[#132A20]/55">
          No category matches “{query}”.{" "}
          {canEdit && <button type="button" onClick={openNew} className="font-medium text-[#173B2E] underline">Create it</button>}
        </p>
      )}

      <p className="text-xs text-[#132A20]/50">
        Editing a category never changes products you've already added. Switching clears the extra fields added in Inventory settings.
      </p>

      {/* ── Editor dialog ── */}
      <Dialog open={editorOpen} onOpenChange={(o) => { if (!o && !saving) closeEditor(); }}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className={INK}>{editingKey ? "Edit category" : "New business category"}</DialogTitle>
            <DialogDescription>Choose the fields each product variant needs. The preview shows how they'll appear.</DialogDescription>
          </DialogHeader>

          <div className="grid gap-6 md:grid-cols-[1.25fr_1fr]">
            <div className="space-y-5">
              <div className="grid grid-cols-[1fr_auto] gap-3">
                <div>
                  <Label htmlFor="bc-name" className="mb-1 block text-sm">Name</Label>
                  <Input id="bc-name" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Stationery, Hardware, Cosmetics…" className="h-10" />
                </div>
                <div>
                  <Label htmlFor="bc-icon" className="mb-1 block text-sm">Icon</Label>
                  <Input id="bc-icon" value={icon} maxLength={8} onChange={(e) => setIcon(e.target.value)} className="h-10 w-16 text-center text-lg" />
                </div>
              </div>
              <div className="-mt-2 flex flex-wrap gap-1">
                {ICON_PRESETS.map((ic) => (
                  <button key={ic} type="button" onClick={() => setIcon(ic)} aria-label={`Use ${ic}`}
                    className={`h-8 w-8 rounded-lg border text-base ${icon === ic ? "border-[#173B2E] bg-[#173B2E]/5" : "border-transparent hover:bg-black/5"}`}>{ic}</button>
                ))}
              </div>

              <div>
                <p className="mb-2 text-sm font-medium">Stock fields <span className="font-normal text-[#132A20]/50">({fields.length})</span></p>
                {fields.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-black/15 px-3 py-4 text-sm text-[#132A20]/50">No fields yet. Add one below or tap a suggestion.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {fields.map((f, idx) => {
                      const Meta = TYPE_META[f.type].icon;
                      return (
                        <li key={f.key} className="flex items-center gap-2 rounded-xl border border-black/10 bg-white px-2.5 py-1.5">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F3] text-[#173B2E]"><Meta className="h-3.5 w-3.5" /></span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-[#132A20]">{f.label}</p>
                            <p className="truncate text-xs text-[#132A20]/50">{TYPE_META[f.type].label}{f.options?.length ? ` · ${f.options.join(", ")}` : ""}</p>
                          </div>
                          <button type="button" onClick={() => moveField(idx, -1)} disabled={idx === 0} aria-label={`Move ${f.label} up`}
                            className="rounded p-1 text-[#132A20]/50 hover:bg-black/5 disabled:opacity-25"><ArrowUp className="h-4 w-4" /></button>
                          <button type="button" onClick={() => moveField(idx, 1)} disabled={idx === fields.length - 1} aria-label={`Move ${f.label} down`}
                            className="rounded p-1 text-[#132A20]/50 hover:bg-black/5 disabled:opacity-25"><ArrowDown className="h-4 w-4" /></button>
                          <button type="button" onClick={() => removeField(idx)} aria-label={`Remove ${f.label}`}
                            className="rounded p-1 text-[#132A20]/50 hover:bg-red-50 hover:text-red-600"><X className="h-4 w-4" /></button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="space-y-3 rounded-xl bg-[#FAF8F3] p-3">
                <div className="flex gap-2">
                  <Input value={fieldLabel} onChange={(e) => setFieldLabel(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addField(); } }}
                    placeholder="Field name, e.g. Warranty" aria-label="Field name" className="h-10 bg-white" />
                  <Button type="button" onClick={addField} className="h-10 shrink-0 bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]">
                    <Plus className="mr-1 h-4 w-4" /> Add
                  </Button>
                </div>
                <div role="radiogroup" aria-label="Field type" className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-black/10">
                  {(Object.keys(TYPE_META) as FieldType[]).map((t) => {
                    const Meta = TYPE_META[t].icon;
                    const on = fieldType === t;
                    return (
                      <button key={t} type="button" role="radio" aria-checked={on} onClick={() => setFieldType(t)}
                        className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${on ? "bg-[#173B2E] text-white" : "text-[#132A20]/70 hover:bg-black/5"}`}>
                        <Meta className="h-3.5 w-3.5" />{TYPE_META[t].label}
                      </button>
                    );
                  })}
                </div>
                {fieldType === "select" && (
                  <div>
                    <Input value={fieldOptions} onChange={(e) => setFieldOptions(e.target.value)} placeholder="Small, Medium, Large" aria-label="Dropdown options" className="h-10 bg-white" />
                    <p className="mt-1 text-xs text-[#132A20]/50">Separate options with commas.</p>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[#132A20]/50">Quick add:</span>
                  {FIELD_SUGGESTIONS.filter((s) => !fields.some((f) => f.label.toLowerCase() === s.toLowerCase())).slice(0, 6).map((s) => (
                    <button key={s} type="button" onClick={() => addFieldWith(s, "text", "")}
                      className="rounded-full border border-black/10 bg-white px-2.5 py-1 text-xs text-[#132A20]/80 hover:border-[#173B2E]/40">+ {s}</button>
                  ))}
                </div>
              </div>
            </div>

            <div className="md:sticky md:top-0 md:self-start">
              <p className="mb-2 text-sm font-medium">Preview</p>
              <div className="rounded-2xl border border-black/10 bg-[#FAF8F3] p-4">
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-xl">{icon.trim() || "📦"}</span>
                  <p className="truncate font-semibold text-[#132A20]">{label.trim() || "Category name"}</p>
                </div>
                <p className="mb-2 text-xs text-[#132A20]/50">Variant details</p>
                {fields.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#132A20]/40">Fields you add will appear here.</p>
                ) : (
                  <div className="space-y-2.5">
                    {fields.map((f) => (
                      <div key={f.key}>
                        <p className="mb-1 text-xs text-[#132A20]/60">{f.label}</p>
                        <div className="flex h-9 items-center justify-between rounded-md border border-black/10 bg-white px-3 text-sm text-[#132A20]/35">
                          <span className="truncate">{f.type === "select" ? (f.options?.[0] ?? "Select") : f.type === "number" ? "0" : f.placeholder}</span>
                          {f.type === "select" && <ChevronDown className="h-4 w-4 shrink-0" />}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 border-t border-black/5 pt-2 text-xs text-[#132A20]/50">Price and stock quantity are always included.</p>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {editingKey ? (
              <Button type="button" variant="ghost" disabled={saving}
                onClick={() => { const k = editingKey; closeEditor(); setRemoveTarget(k); }}
                className="text-red-600 hover:bg-red-50 hover:text-red-700">
                <Trash2 className="mr-1.5 h-4 w-4" />Remove
              </Button>
            ) : <span />}
            <div className="flex gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={closeEditor}>Cancel</Button>
              <Button type="button" disabled={saving || !label.trim() || fields.length === 0} onClick={handleSave}
                className="bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                {saving ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Saving</> : editingKey ? "Save changes" : "Create category"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm switch ── */}
      <Dialog open={!!confirmSwitch} onOpenChange={(o) => { if (!o) setConfirmSwitch(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className={INK}>Switch to {confirmSwitch ? allTypes[confirmSwitch]?.label : ""}?</DialogTitle>
            <DialogDescription>
              You've added {extraFieldCount()} extra field{extraFieldCount() === 1 ? "" : "s"} in Inventory settings. Switching removes them from the product form. Products you've already added keep their data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setConfirmSwitch(null)}>Keep current</Button>
            <Button type="button" className="bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]"
              onClick={() => { const k = confirmSwitch; setConfirmSwitch(null); if (k) void applySelect(k); }}>
              Switch category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Confirm remove ── */}
      <Dialog open={!!removeTarget} onOpenChange={(o) => { if (!o && !removing) setRemoveTarget(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className={INK}>Remove {removeTarget ? customTypes[removeTarget]?.label : ""}?</DialogTitle>
            <DialogDescription>
              {removeTarget && chosen && selected === removeTarget ? "This is your active category, so you'll be switched back to Clothing & Apparel. " : ""}
              Products already created keep their data.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={removing} onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button type="button" disabled={removing} onClick={handleRemove} className="bg-red-600 text-white hover:bg-red-700">
              {removing ? <><Loader2 className="mr-1.5 h-4 w-4 animate-spin" />Removing</> : "Remove category"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}