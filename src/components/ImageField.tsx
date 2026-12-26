// 📁 safesight/src/components/ImageField.tsx
// Image preview with Upload / Change / Remove. Uploads to the public branding bucket and calls
// onChange with the new URL (or null). The caller saves the URL wherever it belongs.
import { useId, useState } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { removeImage, uploadImage, type BrandingFolder } from "@/lib/storage";

interface Props {
  label: string;
  hint?: string;
  value: string | null | undefined;
  folder: BrandingFolder;
  name?: string;
  onChange: (url: string | null) => Promise<void> | void;
  disabled?: boolean;
  shape?: "square" | "round" | "wide";
}

export default function ImageField({ label, hint, value, folder, name, onChange, disabled, shape = "square" }: Props) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const box = shape === "round" ? "h-20 w-20 rounded-full" : shape === "wide" ? "h-20 w-40 rounded-xl" : "h-20 w-20 rounded-xl";

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const url = await uploadImage(file, folder, { name });
      const old = value;
      await onChange(url);
      if (old) void removeImage(old);
    } catch (e: any) {
      toast({ title: "Couldn't upload", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      const old = value;
      await onChange(null);
      if (old) void removeImage(old);
    } catch (e: any) {
      toast({ title: "Couldn't remove", description: e?.message ?? String(e), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-4">
      <div className={`${box} flex shrink-0 items-center justify-center overflow-hidden border border-black/10 bg-[#FAF8F3]`}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin text-[#173B2E]/60" />
          : value ? <img src={value} alt={label} className="h-full w-full object-contain" />
          : <ImagePlus className="h-6 w-6 text-[#132A20]/30" />}
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium text-[#132A20]">{label}</p>
        {hint && <p className="text-xs text-[#132A20]/50">{hint}</p>}
        {!disabled && (
          <div className="mt-2 flex flex-wrap gap-2">
            <input id={id} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
              onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            <Button asChild variant="outline" size="sm" className="h-9 rounded-lg" disabled={busy}>
              <label htmlFor={id} className="cursor-pointer">{value ? "Change" : "Upload"}</label>
            </Button>
            {value && (
              <Button type="button" variant="ghost" size="sm" className="h-9 rounded-lg text-red-600 hover:bg-red-50 hover:text-red-700" disabled={busy} onClick={() => void clear()}>
                <Trash2 className="mr-1 h-4 w-4" /> Remove
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
