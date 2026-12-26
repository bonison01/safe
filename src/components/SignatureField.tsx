// 📁 invoicenov2/src/components/SignatureField.tsx
// A signature for letters: upload a photo / scan of a signature, or draw one with a finger or mouse.
// Uploaded photos are cleaned up in the browser: the white paper is made see-through and the empty
// edges are trimmed, so the signature prints large and clean on any letterhead.
// Saved as a PNG in business-docs/<owner id>/signatures/ ; onChange gets its public address (or null).
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { Eraser, Loader2, PenLine, Trash2, Upload } from "lucide-react";

const TYPES = ["image/png", "image/jpeg", "image/webp"];

// ── Image helpers ────────────────────────────────────────────────────────────
const loadImage = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Couldn't read that image")); i.src = src; });

/** Trim to the drawn/ink pixels (+ a little padding). Returns null if the canvas is empty. */
function trim(c: HTMLCanvasElement, pad = 10): HTMLCanvasElement | null {
  const ctx = c.getContext("2d")!;
  const { data, width: w, height: h } = ctx.getImageData(0, 0, c.width, c.height);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[(y * w + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext("2d")!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Photo of a signature on paper → see-through background, trimmed. */
async function cleanSignature(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const im = ctx.getImageData(0, 0, c.width, c.height);
    const d = im.data;
    const alreadyClear = Array.from({ length: 200 }, (_, i) => d[Math.floor((i / 200) * (d.length / 4)) * 4 + 3]).some((a) => a < 250);
    if (!alreadyClear) {
      // Paper brightness = a bright percentile, so grey photos of white paper still clean up
      const lum: number[] = [];
      for (let i = 0; i < d.length; i += 4 * 7) lum.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      lum.sort((a, b) => a - b);
      const paper = lum[Math.floor(lum.length * 0.6)] ?? 235;
      const hi = paper - 18, lo = Math.max(40, paper - 110);   // fade from ink (lo) to paper (hi)
      for (let i = 0; i < d.length; i += 4) {
        const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
        const a = L >= hi ? 0 : L <= lo ? 255 : Math.round(255 * (hi - L) / (hi - lo));
        d[i + 3] = Math.min(d[i + 3], a);
        // deepen the ink a little so it prints crisp
        if (a > 0) { d[i] = Math.round(d[i] * 0.7); d[i + 1] = Math.round(d[i + 1] * 0.7); d[i + 2] = Math.round(d[i + 2] * 0.75); }
      }
      ctx.putImageData(im, 0, 0);
    }
    const out = trim(c, 12) ?? c;
    return await new Promise<Blob>((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't prepare the signature"))), "image/png"));
  } finally { URL.revokeObjectURL(url); }
}

async function uploadPng(ownerId: string, blob: Blob) {
  const path = `${ownerId}/signatures/sig-${Date.now()}.png`;
  const { error } = await supabase.storage.from("business-docs").upload(path, blob, { contentType: "image/png", upsert: false });
  if (error) throw new Error(error.message);
  return supabase.storage.from("business-docs").getPublicUrl(path).data.publicUrl;
}

// ── Drawing pad ──────────────────────────────────────────────────────────────
function DrawPad({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (b: Blob) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [empty, setEmpty] = useState(true);
  const [ink, setInk] = useState("#0B1F4B");

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const c = ref.current; if (!c) return;
      const r = c.getBoundingClientRect(), k = 2;
      c.width = r.width * k; c.height = r.height * k;
      const ctx = c.getContext("2d")!; ctx.scale(k, k); ctx.lineCap = "round"; ctx.lineJoin = "round";
      setEmpty(true);
    }, 50);
    return () => clearTimeout(t);
  }, [open]);

  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => { e.preventDefault(); ref.current!.setPointerCapture(e.pointerId); drawing.current = true; last.current = pos(e); };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return;
    const p = pos(e), ctx = ref.current!.getContext("2d")!;
    const speed = Math.hypot(p.x - last.current.x, p.y - last.current.y);
    ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1.6, 3.4 - speed * 0.06) * (e.pressure && e.pointerType === "pen" ? 0.6 + e.pressure : 1);
    const mid = { x: (last.current.x + p.x) / 2, y: (last.current.y + p.y) / 2 };
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.quadraticCurveTo(last.current.x, last.current.y, mid.x, mid.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p; setEmpty(false);
  };
  const up = () => { drawing.current = false; last.current = null; };
  const clear = () => { const c = ref.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); setEmpty(true); };
  const done = () => {
    const out = trim(ref.current!, 16);
    if (!out) return;
    out.toBlob((b) => b && onDone(b), "image/png");
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Draw the signature</DialogTitle>
          <DialogDescription>Sign inside the box with your mouse, finger or stylus. Sign large — it's trimmed to fit.</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
            className="h-56 w-full touch-none rounded-xl border-2 border-dashed border-black/15 bg-white" style={{ cursor: "crosshair" }} />
          <div className="pointer-events-none absolute bottom-12 left-8 right-8 border-b border-black/20" />
          {empty && <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-black/30">Sign here</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-[#132A20]/70">Ink</span>
          {["#0B1F4B", "#111827", "#1D4ED8"].map((c) => (
            <button key={c} type="button" aria-label={`Ink ${c}`} onClick={() => setInk(c)}
              className={`h-7 w-7 rounded-full ${ink === c ? "ring-2 ring-offset-2 ring-[#132A20]" : ""}`} style={{ background: c }} />
          ))}
          <div className="flex-1" />
          <Button variant="ghost" onClick={clear}><Eraser className="mr-1.5 h-4 w-4" />Clear</Button>
          <Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={done} disabled={empty}>Use this signature</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── The field ────────────────────────────────────────────────────────────────
export default function SignatureField({ ownerId, value, onChange, fallback, fallbackLabel = "From Business settings", disabled = false }: {
  /** Locked (e.g. a final letter): show the signature only */
  disabled?: boolean;
  ownerId: string; value?: string | null; onChange: (url: string | null) => void;
  /** Shown (greyed label) when no signature is set here, e.g. the Business settings signature */
  fallback?: string | null; fallbackLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [drawOpen, setDrawOpen] = useState(false);
  const inputId = useRef(`sig-${Math.random().toString(36).slice(2, 8)}`).current;
  const shown = value || fallback || null;

  const save = async (getBlob: () => Promise<Blob>) => {
    setBusy(true);
    try { onChange(await uploadPng(ownerId, await getBlob())); toast({ title: "Signature added", description: "Remember to save." }); }
    catch (e: any) { toast({ title: "Couldn't add the signature", description: e.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const onFile = (f?: File) => {
    if (!f) return;
    if (!TYPES.includes(f.type)) return toast({ title: "Choose a PNG, JPG or WebP image", variant: "destructive" });
    if (f.size > 8 * 1024 * 1024) return toast({ title: "That image is larger than 8 MB", variant: "destructive" });
    save(() => cleanSignature(f));
  };

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <div className="relative flex h-24 w-full shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-black/15 bg-white px-3 sm:w-60"
        style={{ backgroundImage: "linear-gradient(45deg,#F3F4F6 25%,transparent 25%),linear-gradient(-45deg,#F3F4F6 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#F3F4F6 75%),linear-gradient(-45deg,transparent 75%,#F3F4F6 75%)", backgroundSize: "16px 16px", backgroundPosition: "0 0,0 8px,8px -8px,-8px 0" }}>
        {shown ? <img src={shown} alt="Signature" className={`max-h-20 max-w-full object-contain ${value ? "" : "opacity-60"}`} />
          : <span className="text-xs text-[#132A20]/40">No signature yet</span>}
        {busy && <span className="absolute inset-0 flex items-center justify-center bg-white/80"><Loader2 className="h-5 w-5 animate-spin text-[#173B2E]" /></span>}
        {!value && fallback && <span className="absolute bottom-1 right-2 text-[10px] font-semibold text-[#132A20]/45">{fallbackLabel}</span>}
      </div>
      {!disabled && <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline" disabled={busy}>
          <label htmlFor={inputId} className="cursor-pointer"><Upload className="mr-1.5 h-4 w-4" />Upload photo</label>
        </Button>
        <Button size="sm" variant="outline" onClick={() => setDrawOpen(true)} disabled={busy}><PenLine className="mr-1.5 h-4 w-4" />Draw</Button>
        {value && <Button size="sm" variant="ghost" className="text-red-600 hover:text-red-700" onClick={() => onChange(null)} disabled={busy}><Trash2 className="mr-1.5 h-4 w-4" />Remove</Button>}
        <input id={inputId} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; onFile(f); }} />
        <p className="w-full text-xs text-[#132A20]/50">Sign on white paper and take a photo — the paper is removed for you.</p>
      </div>}
      <DrawPad open={drawOpen} onClose={() => setDrawOpen(false)} onDone={(b) => { setDrawOpen(false); save(async () => b); }} />
    </div>
  );
}