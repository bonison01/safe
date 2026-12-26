// src/components/inventory/CategoriesSection.tsx
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Plus, X, Tags } from "lucide-react";

interface CategoriesSectionProps {
  categories: string[];
  onChange: (categories: string[]) => void;
}

export const CategoriesSection = ({ categories, onChange }: CategoriesSectionProps) => {
  const [value, setValue] = useState("");

  const addCategory = () => {
    const name = value.trim();
    if (!name) return;
    if (categories.some((c) => c.toLowerCase() === name.toLowerCase())) {
      setValue("");
      return;
    }
    onChange([...categories, name]);
    setValue("");
  };

  const removeCategory = (name: string) => {
    onChange(categories.filter((c) => c !== name));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <div className="flex-1 h-px bg-border" />
        <span className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Product Categories</span>
        <div className="flex-1 h-px bg-border" />
      </div>

      <div>
        <p className="font-semibold text-sm flex items-center gap-2">
          <Tags className="w-4 h-4" /> Categories for your company
        </p>
        <p className="text-sm text-muted-foreground mt-1">
          e.g. Laptop, Accessories, Storage — these appear in the product form and the Category filter.
        </p>
      </div>

      <div className="flex gap-2">
        <Input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCategory(); } }}
          placeholder="Add a category…"
          className="h-9"
        />
        <Button type="button" variant="outline" onClick={addCategory} disabled={!value.trim()} className="h-9">
          <Plus className="w-4 h-4 mr-1.5" />Add
        </Button>
      </div>

      {categories.length === 0 ? (
        <p className="text-sm italic text-muted-foreground">
          No categories added. Categories already used by products still show up in the filter.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <span key={c} className="flex items-center gap-1.5 text-sm bg-muted/60 border rounded-full pl-3 pr-1.5 py-1">
              {c}
              <button type="button" onClick={() => removeCategory(c)} className="rounded-full p-0.5 hover:bg-black/10" aria-label={`Remove ${c}`}>
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};