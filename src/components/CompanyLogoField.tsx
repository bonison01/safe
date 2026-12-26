// 📁 invoicenov2/src/components/CompanyLogoField.tsx
// Company logo: preview + upload / change / remove (owner and admins), used in Business settings → Business profile.
// The file goes to business-docs/{owner id}/logo-<time>.<ext>; the address is saved with set_company_logo()
// (supabase/company_logo.sql). Shown on job pages, the careers page, the job board and the navbar.
// useCompanyLogo() reads it for any screen and updates when it changes.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";

// No SVG: the storage bucket is public and SVG files can carry scripts
const LOGO_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const LOGO_EVENT = "mateng:company-logo";

/** The company's logo URL (null = none), kept in step with changes made anywhere in the app */
export function useCompanyLogo(ownerId?: string | null) {
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setLogo(null);
    if (!ownerId) return;
    (supabase as any).from("business_settings").select("logo_url").eq("user_id", ownerId).maybeSingle()
      .then(({ data }: any) => { if (alive) setLogo(data?.logo_url ?? null); });
    const onChange = (e: Event) => { const d = (e as CustomEvent).detail; if (d?.ownerId === ownerId) setLogo(d.url); };
    window.addEventListener(LOGO_EVENT, onChange);
    return () => { alive = false; window.removeEventListener(LOGO_EVENT, onChange); };
  }, [ownerId]);
  return logo;
}

export default function CompanyLogoField({ ownerId, canEdit, companyName }: { ownerId: string; canEdit: boolean; companyName?: string }) {
  const logo = useCompanyLogo(ownerId);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const inputId = "company-logo-file";

  const announce = (url: string | null) => window.dispatchEvent(new CustomEvent(LOGO_EVENT, { detail: { ownerId, url } }));
  const save = async (url: string | null) => {
    const { error } = await (supabase as any).rpc("set_company_logo", { p_owner: ownerId, p_url: url });
    if (error) throw new Error(/set_company_logo/.test(error.message) ? "Run supabase/company_logo.sql in Supabase first." : error.message);
  };
  const dropOld = () => {
    const old = logo?.split("/business-docs/")[1];
    if (old && decodeURIComponent(old).startsWith(`${ownerId}/logo-`)) supabase.storage.from("business-docs").remove([decodeURIComponent(old)]).catch(() => {});
  };

  const upload = async (file: File) => {
    const ext = LOGO_TYPES[file.type];
    if (!ext) return toast({ title: "Choose a PNG, JPG or WebP image", variant: "destructive" });
    if (file.size > 2 * 1024 * 1024) return toast({ title: "The logo is larger than 2 MB", description: "Use a smaller image.", variant: "destructive" });
    setBusy("upload");
    try {
      const path = `${ownerId}/logo-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from("business-docs").upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw new Error(error.message);
      const url = supabase.storage.from("business-docs").getPublicUrl(path).data.publicUrl;
      await save(url);
      dropOld();
      announce(url);
      toast({ title: "Logo saved", description: "It now shows on your job pages, careers page and the menu." });
    } catch (e: any) {
      toast({ title: "Couldn't save the logo", description: e.message, variant: "destructive" });
    } finally { setBusy(null); }
  };
  const remove = async () => {
    setBusy("remove");
    try { await save(null); dropOld(); announce(null); toast({ title: "Logo removed" }); }
    catch (e: any) { toast({ title: "Couldn't remove the logo", description: e.message, variant: "destructive" }); }
    finally { setBusy(null); }
  };

  const box = (
    <>
      {logo ? <img src={logo} alt={`${companyName ?? "Company"} logo`} className="h-full w-full bg-white object-contain p-1.5" />
        : <span className="flex flex-col items-center gap-1 text-xs font-medium text-[#132A20]/50"><ImagePlus className="h-6 w-6" />{canEdit ? "Add logo" : "No logo"}</span>}
      {busy === "upload" && <span className="absolute inset-0 flex items-center justify-center bg-white/80"><Loader2 className="h-5 w-5 animate-spin text-[#173B2E]" /></span>}
    </>
  );
  const boxCls = "relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-black/15 bg-[#FAF8F3]";

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
      {canEdit ? (
        <label htmlFor={inputId} className={`${boxCls} cursor-pointer hover:border-[#173B2E]/50`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) upload(f); }}>{box}</label>
      ) : <div className={boxCls}>{box}</div>}
      <div className="min-w-0">
        {canEdit ? (
          <>
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" className="bg-[#173B2E] hover:bg-[#132A20]" disabled={!!busy}>
                <label htmlFor={inputId} className="cursor-pointer"><ImagePlus className="mr-1.5 h-4 w-4" />{logo ? "Change logo" : "Upload logo"}</label>
              </Button>
              {logo && (
                <Button size="sm" variant="outline" onClick={remove} disabled={!!busy}>
                  {busy === "remove" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Trash2 className="mr-1.5 h-4 w-4" />}Remove
                </Button>
              )}
            </div>
            <p className="mt-2 text-xs text-[#132A20]/55">PNG, JPG or WebP, up to 2 MB. A square image works best. Saved straight away.</p>
            <input id={inputId} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) upload(f); }} />
          </>
        ) : <p className="text-xs text-[#132A20]/55">Only the owner or an admin can change the logo.</p>}
      </div>
    </div>
  );
}