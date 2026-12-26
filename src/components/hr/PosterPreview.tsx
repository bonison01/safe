// 📁 invoicenov2/src/components/hr/PosterPreview.tsx
// Live, scaled-down preview of a job poster. It sits in an iframe so the poster's own styles
// never mix with the app's, and is scaled to whatever width it's given.
import { useEffect, useRef, useState } from "react";

export default function PosterPreview({ html, width, height, className = "" }: { html: string; width: number; height: number; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [w, setW] = useState(0);
  const [contentH, setContentH] = useState(height);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A formal notice can run longer than one A4 page — show all of it
  const measure = () => {
    const doc = frame.current?.contentDocument;
    const h = doc?.getElementById("poster")?.scrollHeight ?? height;
    setContentH(Math.max(height, h));
  };
  useEffect(() => { setContentH(height); }, [height]);

  const scale = w ? w / width : 0;
  return (
    <div ref={box} className={`w-full ${className}`}>
      <div className="relative overflow-hidden rounded-lg bg-white shadow-sm ring-1 ring-black/10" style={{ height: scale ? contentH * scale : 0 }}>
        {scale > 0 && (
          <iframe
            ref={frame}
            title="Poster preview"
            srcDoc={html}
            onLoad={measure}
            scrolling="no"
            className="absolute left-0 top-0 origin-top-left border-0"
            style={{ width, height: contentH, transform: `scale(${scale})` }}
          />
        )}
      </div>
      {contentH > height + 4 && <p className="mt-1 text-center text-xs text-muted-foreground">Runs to {Math.ceil(contentH / height)} A4 pages in the PDF</p>}
    </div>
  );
}