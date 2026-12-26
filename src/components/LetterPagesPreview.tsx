// 📁 invoicenov2/src/components/LetterPagesPreview.tsx
// Live preview of a letter as real A4 pages — page 1, page 2… — cut in exactly the same places
// as the downloaded PDF (layoutLetter in letterExport.ts). Each page is a scaled window onto the
// same letter, so styles never mix with the app's.
import { useEffect, useRef, useState } from "react";
import { layoutLetter } from "@/lib/letterExport";

const A4_W = 794, A4_H = 1123, MARGIN = 46;
type Layout = { cuts: [number, number][]; fullH: number; minHeight: string; fit: string | null };

export default function LetterPagesPreview({ html, onLayout }: { html: string; onLayout?: (l: { pages: number; fit: string | null }) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [shown, setShown] = useState(html);          // a short pause while typing, so pages don't flicker
  const [layout, setLayout] = useState<Layout | null>(null);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { const t = setTimeout(() => setShown(html), 220); return () => clearTimeout(t); }, [html]);

  // Measure in a hidden full-size frame, then show one window per page
  const measure = async (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument; const el = doc?.getElementById("page");
    if (!doc || !el) return;
    await Promise.all(Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }))));
    const l = layoutLetter(el);
    setLayout(l);
    onLayout?.({ pages: l.cuts.length, fit: l.fit });
  };
  // Each page frame gets the same height fix as the measured one, so the footer sits in the same place
  const fixFrame = (frame: HTMLIFrameElement) => {
    const el = frame.contentDocument?.getElementById("page");
    if (el && layout) el.style.minHeight = layout.minHeight;
  };

  useEffect(() => {
    box.current?.querySelectorAll("iframe[data-page]").forEach((f) => fixFrame(f as HTMLIFrameElement));
  }, [layout]);

  const scale = w ? w / A4_W : 0;
  const cuts = layout?.cuts ?? [[0, A4_H] as [number, number]];
  return (
    <div ref={box} className="w-full">
      <iframe title="Measure letter" aria-hidden srcDoc={shown} onLoad={(e) => measure(e.currentTarget)} tabIndex={-1}
        style={{ position: "absolute", left: -10000, top: 0, width: A4_W, height: A4_H, border: 0, opacity: 0, pointerEvents: "none" }} />
      {scale > 0 && cuts.map(([y0, y1], i) => (
        <div key={`${i}-${cuts.length}`} className="mb-4">
          <div className="relative overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-black/10" style={{ height: A4_H * scale }}>
            <div className="absolute left-0 right-0 overflow-hidden" style={{ top: (i > 0 ? MARGIN : 0) * scale, height: (y1 - y0) * scale }}>
              <iframe data-page title={`Page ${i + 1}`} srcDoc={shown} scrolling="no" tabIndex={-1} onLoad={(e) => fixFrame(e.currentTarget)}
                className="pointer-events-none absolute left-0 origin-top-left border-0"
                style={{ top: -y0 * scale, width: A4_W, height: layout?.fullH ?? A4_H, transform: `scale(${scale})` }} />
            </div>
          </div>
          {cuts.length > 1 && <p className="mt-1.5 text-center text-xs font-medium text-[#132A20]/50">Page {i + 1} of {cuts.length}</p>}
        </div>
      ))}
    </div>
  );
}