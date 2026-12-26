// 📁 invoicenov2/src/components/InvoiceTemplateFrame.tsx
// Shows a full invoice template document in an isolated frame that grows to fit its content.
import { useEffect, useRef, useState } from "react";

interface Props {
  html: string;
  /** Page width the template is drawn at (A4 ≈ 794px, receipt ≈ 300px) */
  pageWidth?: number;
  className?: string;
}

const InvoiceTemplateFrame = ({ html, pageWidth = 794, className = "" }: Props) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState(600);

  // Shrink the page to fit narrow containers (phones, small dialogs)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / pageWidth));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageWidth]);

  const measure = () => {
    const doc = frameRef.current?.contentDocument;
    if (doc?.body) setHeight(Math.max(doc.body.scrollHeight, doc.documentElement.scrollHeight) + 4);
  };

  useEffect(() => {
    const t = setTimeout(measure, 400); // again once images have loaded
    return () => clearTimeout(t);
  }, [html]);

  return (
    <div ref={wrapRef} className={`w-full overflow-hidden ${className}`} style={{ height: height * scale }}>
      <iframe
        ref={frameRef}
        title="Invoice preview"
        srcDoc={html}
        onLoad={measure}
        sandbox="allow-same-origin"
        style={{
          width: pageWidth, height, border: 0, background: "#fff",
          transform: `scale(${scale})`, transformOrigin: "top left",
        }}
      />
    </div>
  );
};

export default InvoiceTemplateFrame;