// 📁 invoicenov2/src/components/hr/ExportPosterDialog.tsx
// "Download" for a job poster: PNG / JPG at a chosen size (WhatsApp, print, Instagram… or any width),
// or PDF on the design's own size, A4, A5 or Letter, in standard or high quality.
// Remembers your last choice.
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { Check, Download, FileImage, FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import { POSTER_TEMPLATES, type CompanyHeader, type JobPost } from "@/lib/jobPoster";
import { PAPER_SIZES, downloadPosterImage, downloadPosterPdf, type PaperSize } from "@/lib/jobPosterExport";
import { cx } from "@/components/hr/HrUi";

type Format = "png" | "jpeg" | "pdf";
type Pref = { format: Format; a4: string; square: string; custom: number; paper: PaperSize; quality: "standard" | "high" };
const KEY = "hr-poster-export";
const DEFAULT: Pref = { format: "png", a4: "1654", square: "1080", custom: 2000, paper: "poster", quality: "standard" };

// Width presets — A4-shaped designs and the square social post
const A4_SIZES = [
  { value: "1080", label: "Small", hint: "WhatsApp, email, status" },
  { value: "1654", label: "Medium", hint: "Sharp on any screen · A4 at 200 dpi" },
  { value: "2480", label: "Print", hint: "A4 at 300 dpi · for printing" },
  { value: "custom", label: "Custom", hint: "Any width" },
];
const SQUARE_SIZES = [
  { value: "720", label: "Small", hint: "Quick share" },
  { value: "1080", label: "Instagram", hint: "Instagram, LinkedIn, WhatsApp" },
  { value: "2160", label: "Large", hint: "Extra sharp" },
  { value: "custom", label: "Custom", hint: "Any width" },
];

export default function ExportPosterDialog({ open, onOpenChange, job, company, template, accent, initialFormat }: {
  open: boolean; onOpenChange: (o: boolean) => void; job: JobPost; company: CompanyHeader;
  template?: string | null; accent?: string | null; initialFormat?: Format;
}) {
  const [pref, setPref] = useState<Pref>(() => { try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT; } });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open && initialFormat) setPref((p) => ({ ...p, format: initialFormat })); }, [open, initialFormat]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch { /* private mode */ } }, [pref]);
  const set = (p: Partial<Pref>) => setPref((x) => ({ ...x, ...p }));

  const t = POSTER_TEMPLATES.find((x) => x.value === template) ?? POSTER_TEMPLATES[0];
  const square = t.width === t.height;
  const sizes = square ? SQUARE_SIZES : A4_SIZES;
  const sizeKey = square ? pref.square : pref.a4;
  const width = sizeKey === "custom" ? Math.max(300, Math.min(5000, Math.round(pref.custom || 0))) : Number(sizeKey);
  const height = Math.round((width * t.height) / t.width);
  const growing = t.value === "notice";
  const mp = (width * height) / 1e6;

  const summary = useMemo(() => pref.format === "pdf"
    ? `${PAPER_SIZES.find((p) => p.value === pref.paper)?.label} PDF · ${pref.quality === "high" ? "high quality" : "standard quality"}${growing ? " · more pages if the notice is long" : ""}`
    : `${pref.format === "png" ? "PNG" : "JPG"} · ${width} × ${growing ? `${height}+` : height} px`, [pref, width, height, growing]);

  const go = async () => {
    setBusy(true);
    try {
      if (pref.format === "pdf") await downloadPosterPdf(job, company, template, accent, { paper: pref.paper, quality: pref.quality });
      else {
        const r = await downloadPosterImage(job, company, template, accent, { format: pref.format, width });
        toast({ title: "Downloaded", description: `${r.width} × ${r.height} px · ${(r.bytes / 1024 / 1024).toFixed(1)} MB` });
      }
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: "Couldn't download", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const Choice = ({ on, onClick, title, hint, right }: { on: boolean; onClick: () => void; title: string; hint?: string; right?: string }) => (
    <button type="button" onClick={onClick}
      className={cx("flex w-full items-center gap-3 rounded-xl border p-3 text-left transition", on ? "border-[#173B2E] bg-[#173B2E]/[0.04] ring-1 ring-[#173B2E]" : "border-black/10 hover:bg-black/[0.02]")}>
      <span className={cx("flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2", on ? "border-[#173B2E] bg-[#173B2E]" : "border-black/20")}>{on && <Check className="h-3 w-3 text-white" />}</span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-[#132A20]">{title}</span>{hint && <span className="block text-xs text-[#132A20]/55">{hint}</span>}</span>
      {right && <span className="shrink-0 font-mono text-xs text-[#132A20]/55">{right}</span>}
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Download className="h-5 w-5 text-[#173B2E]" />Download {t.label.toLowerCase()}</DialogTitle>
          <DialogDescription>{job.title || "Job opening"}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          {/* Format */}
          <div className="grid grid-cols-3 gap-2">
            {([["png", "PNG", "Best quality", FileImage], ["jpeg", "JPG", "Smaller file", ImageIcon], ["pdf", "PDF", "Print & email", FileText]] as const).map(([v, l, h, I]) => (
              <button key={v} type="button" onClick={() => set({ format: v })}
                className={cx("rounded-xl border p-3 text-center transition", pref.format === v ? "border-[#173B2E] bg-[#173B2E] text-white shadow-sm" : "border-black/10 hover:bg-black/[0.02]")}>
                <I className={cx("mx-auto h-5 w-5", pref.format === v ? "text-[#F2C14E]" : "text-[#173B2E]")} />
                <div className="mt-1 text-sm font-bold">{l}</div>
                <div className={cx("text-[11px]", pref.format === v ? "text-white/75" : "text-[#132A20]/55")}>{h}</div>
              </button>
            ))}
          </div>

          {pref.format !== "pdf" ? (
            <div className="space-y-2">
              <div className="text-sm font-semibold text-[#132A20]">Image size</div>
              {sizes.map((s) => (
                <Choice key={s.value} on={sizeKey === s.value} onClick={() => set(square ? { square: s.value } : { a4: s.value })} title={s.label} hint={s.hint}
                  right={s.value === "custom" ? undefined : `${s.value} × ${Math.round((Number(s.value) * t.height) / t.width)}${growing ? "+" : ""}`} />
              ))}
              {sizeKey === "custom" && (
                <div className="flex items-center gap-2 rounded-xl bg-[#FAF8F3] p-3">
                  <Input type="number" min={300} max={5000} step={10} value={pref.custom} onChange={(e) => set({ custom: Number(e.target.value) })} className="w-28 bg-white" />
                  <span className="text-sm text-[#132A20]/70">px wide → {width} × {height}{growing ? "+" : ""} px</span>
                </div>
              )}
              {mp > 30 && <p className="text-xs text-amber-700">Very large image — it may take a few seconds.</p>}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="text-sm font-semibold text-[#132A20]">Paper size</div>
                {PAPER_SIZES.map((p) => <Choice key={p.value} on={pref.paper === p.value} onClick={() => set({ paper: p.value })} title={p.label} hint={p.hint} />)}
              </div>
              <div>
                <div className="mb-2 text-sm font-semibold text-[#132A20]">Quality</div>
                <div className="grid grid-cols-2 gap-2">
                  <Choice on={pref.quality === "standard"} onClick={() => set({ quality: "standard" })} title="Standard" hint="Smaller file" />
                  <Choice on={pref.quality === "high"} onClick={() => set({ quality: "high" })} title="High" hint="Best for printing" />
                </div>
              </div>
            </div>
          )}

          <div className="rounded-xl bg-[#FAF8F3] px-4 py-3 text-sm text-[#132A20]/75">{summary}</div>
          <Button onClick={go} disabled={busy} className="h-11 w-full rounded-xl bg-[#173B2E] text-base font-bold hover:bg-[#132A20]">
            {busy ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Making your file…</> : <><Download className="mr-2 h-4 w-4" />Download</>}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}