// src/components/inventory/BarcodeImage.tsx
// Draws a scannable barcode (EAN-13 or CODE128) and prints barcode labels.
// Needs: npm i jsbarcode
import { useEffect, useRef } from "react";
import JsBarcode from "jsbarcode";
import { barcodeFormat } from "@/lib/barcode";

interface DrawOptions { height?: number; width?: number; showText?: boolean; fontSize?: number }

const draw = (el: SVGSVGElement, value: string, o: DrawOptions = {}) => {
  const opts = {
    height: o.height ?? 60,
    width: o.width ?? 2,
    displayValue: o.showText ?? true,
    fontSize: o.fontSize ?? 14,
    margin: 8,
    background: "#ffffff",
    lineColor: "#000000",
  };
  try {
    JsBarcode(el, value, { ...opts, format: barcodeFormat(value) });
  } catch {
    JsBarcode(el, value, { ...opts, format: "CODE128" }); // anything printable fits CODE128
  }
};

export function BarcodeImage({
  value, height = 60, width = 2, showText = true, className = "",
}: { value: string; height?: number; width?: number; showText?: boolean; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    try { draw(ref.current, value, { height, width, showText }); } catch { /* invalid value: leave blank */ }
  }, [value, height, width, showText]);
  return <svg ref={ref} className={className} role="img" aria-label={`Barcode ${value}`} />;
}

/** The barcode as SVG markup (used for printing) */
export const barcodeSvgMarkup = (value: string, o?: DrawOptions): string => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  draw(svg, value, o);
  return new XMLSerializer().serializeToString(svg);
};

export interface BarcodeLabel { name: string; code: string; price?: string | null; copies?: number }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));

/** Opens a print window with sticker-sized labels (name, barcode, price). Returns false if pop-ups are blocked. */
export function printBarcodeLabels(labels: BarcodeLabel[]): boolean {
  const usable = labels.filter((l) => l.code);
  if (usable.length === 0) return false;
  const w = window.open("", "_blank", "width=760,height=820");
  if (!w) return false;

  const cells = usable.flatMap((l) =>
    Array.from({ length: Math.max(1, Math.min(500, l.copies ?? 1)) }, () =>
      `<div class="label">
         <div class="name">${esc(l.name)}</div>
         ${barcodeSvgMarkup(l.code, { height: 46, width: 1.8, fontSize: 13 })}
         ${l.price ? `<div class="price">${esc(l.price)}</div>` : ""}
       </div>`),
  ).join("");

  w.document.write(`<!doctype html>
<html><head><meta charset="utf-8"><title>Barcode labels</title>
<style>
  @page { margin: 6mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; color: #000; }
  .bar { display: flex; gap: 8px; align-items: center; padding: 10px; border-bottom: 1px solid #ddd; font-size: 13px; }
  .bar button { padding: 6px 14px; border-radius: 8px; border: 0; background: #173B2E; color: #F2C14E; font-weight: 600; cursor: pointer; }
  .sheet { display: grid; grid-template-columns: repeat(auto-fill, minmax(50mm, 1fr)); gap: 3mm; padding: 4mm; }
  .label { border: 1px dashed #bbb; border-radius: 2mm; padding: 2mm; text-align: center; break-inside: avoid; }
  .label svg { width: 100%; height: auto; display: block; }
  .name { font-size: 9.5pt; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .price { font-size: 10pt; font-weight: 700; }
  @media print { .bar { display: none; } .label { border-color: transparent; } }
</style></head>
<body>
  <div class="bar"><button onclick="window.print()">Print</button><span>${usable.length} product(s) · set your label size in the print dialog</span></div>
  <div class="sheet">${cells}</div>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 150); };</script>
</body></html>`);
  w.document.close();
  return true;
}