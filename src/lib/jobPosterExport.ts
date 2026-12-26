// 📁 invoicenov2/src/lib/jobPosterExport.ts
// Turns a job poster (HTML from jobPoster.ts) into an image (PNG / JPG, any width) or a PDF
// (poster size, A4, A5 or Letter; standard or high quality) in the browser.
// The poster is drawn inside a hidden iframe (so its styles never clash with the app), html2canvas takes
// the picture and jsPDF makes the PDF. A long formal notice is cut into pages between lines, never through text.
import { posterFileName, posterHtml, type CompanyHeader, type JobPost } from "@/lib/jobPoster";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Browsers refuse very large canvases — stay under ~40 million pixels */
const MAX_PIXELS = 40_000_000;

async function loadInFrame(html: string, width: number, height: number) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", left: "-10000px", top: "0", width: `${width}px`, height: `${height}px`, border: "0", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(frame);
  await new Promise<void>((resolve) => { frame.onload = () => resolve(); frame.srcdoc = html; });
  const doc = frame.contentDocument!;
  await Promise.all(Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }))));
  try { await (doc as any).fonts?.ready; } catch { /* fine */ }
  await wait(50);
  return frame;
}

/** Draws the poster at `scale` × its CSS size. Also returns safe page-break points (CSS px). */
export async function renderPoster(job: JobPost, company: CompanyHeader, template?: string | null, accent?: string | null, scale = 2) {
  const p = posterHtml(job, company, template, accent);
  const frame = await loadInFrame(p.html, p.width, p.height);
  try {
    const mod: any = await import("html2canvas");
    const html2canvas = mod.default ?? mod;
    const el = frame.contentDocument!.getElementById("poster")!;
    const fullH = Math.max(p.height, el.scrollHeight);
    // Keep within the browser's canvas limit (a very long notice at a very large size)
    const s = Math.min(scale, Math.sqrt(MAX_PIXELS / (p.width * fullH)));
    const top0 = el.getBoundingClientRect().top;
    const breaks = Array.from(el.querySelectorAll("tr, li, p, h3, .sec, .n-apply, .n-sign, .n-foot, .chips span, .n-title, .n-sub, .n-meta"))
      .map((n) => Math.round((n as HTMLElement).getBoundingClientRect().top - top0))
      .filter((y) => y > 0)
      .sort((a, b) => a - b);
    const canvas: HTMLCanvasElement = await html2canvas(el, {
      scale: s, useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: p.width, windowHeight: fullH,
    });
    return { canvas, breaks, fullH, ...p };
  } finally {
    frame.remove();
  }
}

const save = (href: string, name: string) => {
  const a = document.createElement("a");
  a.href = href; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
};

// ── Images ───────────────────────────────────────────────────────────────────
export type ImageFormat = "png" | "jpeg";

/** Saves the poster as an image `width` pixels wide (height follows the design). Returns the real size. */
export async function downloadPosterImage(job: JobPost, company: CompanyHeader, template: string | null | undefined, accent: string | null | undefined,
  opts: { format?: ImageFormat; width?: number } = {}) {
  const format = opts.format ?? "png";
  const base = posterHtml(job, company, template, accent).width;
  const width = Math.max(300, Math.min(5000, Math.round(opts.width ?? base * 2)));
  const { canvas, template: t } = await renderPoster(job, company, template, accent, width / base);
  // html2canvas rounds — make the file exactly the asked width
  let out = canvas;
  if (Math.abs(canvas.width - width) > 1 && canvas.width * canvas.height < MAX_PIXELS) {
    out = document.createElement("canvas");
    out.width = width;
    out.height = Math.round((canvas.height * width) / canvas.width);
    const ctx = out.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
  }
  const mime = format === "png" ? "image/png" : "image/jpeg";
  const blob: Blob = await new Promise((res, rej) => out.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't make the image"))), mime, 0.92));
  const url = URL.createObjectURL(blob);
  save(url, `${posterFileName(job, t)}-${out.width}x${out.height}.${format === "png" ? "png" : "jpg"}`);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { width: out.width, height: out.height, bytes: blob.size };
}

/** Kept for older callers */
export const downloadPosterPng = (job: JobPost, company: CompanyHeader, template?: string | null, accent?: string | null) =>
  downloadPosterImage(job, company, template, accent, { format: "png" });

// ── PDF ──────────────────────────────────────────────────────────────────────
export type PaperSize = "poster" | "a4" | "a5" | "letter";
export const PAPER_SIZES: { value: PaperSize; label: string; hint: string; w?: number; h?: number }[] = [
  { value: "poster", label: "Same as design", hint: "A4 for posters, square for the social post" },
  { value: "a4", label: "A4", hint: "210 × 297 mm", w: 794, h: 1123 },
  { value: "a5", label: "A5", hint: "148 × 210 mm · handouts", w: 559, h: 794 },
  { value: "letter", label: "Letter", hint: "8.5 × 11 in", w: 816, h: 1056 },
];

export async function downloadPosterPdf(job: JobPost, company: CompanyHeader, template?: string | null, accent?: string | null,
  opts: { paper?: PaperSize; quality?: "standard" | "high" } = {}) {
  const quality = opts.quality ?? "standard";
  const { canvas, breaks, width, height, pages, template: t } = await renderPoster(job, company, template, accent, quality === "high" ? 3 : 2);
  const paper = PAPER_SIZES.find((p) => p.value === (opts.paper ?? "poster"))!;
  const pageW = paper.w ?? width, pageH = paper.h ?? height;
  const orient = pageW > pageH ? "landscape" : "portrait";
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "px", format: [pageW, pageH], orientation: orient, hotfixes: ["px_scaling"], compress: true });
  const k = canvas.width / width;                  // canvas pixels per poster CSS px
  const fullH = canvas.height / k;                 // poster height in CSS px
  const fit = pageW / width;                       // poster CSS px → page px (fit to page width)
  const img = (c: HTMLCanvasElement) => c.toDataURL("image/jpeg", quality === "high" ? 0.95 : 0.9);

  if (!pages || fullH * fit <= pageH + 2) {
    // One page: fit inside the page, centred
    const f = Math.min(pageW / width, pageH / fullH);
    const w = width * f, h = fullH * f;
    pdf.addImage(img(canvas), "JPEG", (pageW - w) / 2, (pageH - h) / 2, w, h);
  } else {
    // A long notice: cut into pages at safe places (in poster px), with margins on continued pages
    const MARGIN = 40 / fit;
    const pageInPoster = pageH / fit;
    const cuts: [number, number][] = [];
    let start = 0, first = true;
    while (start < fullH - 2) {
      const room = pageInPoster - (first ? MARGIN : MARGIN * 2);
      let end = start + room;
      if (end < fullH) { const safe = breaks.filter((y) => y > start + room * 0.5 && y <= end).pop(); if (safe) end = safe; }
      else end = fullH;
      cuts.push([start, end]);
      start = end; first = false;
    }
    cuts.forEach(([y0, y1], i) => {
      const slice = document.createElement("canvas");
      slice.width = canvas.width;
      slice.height = Math.max(1, Math.round((y1 - y0) * k));
      const ctx = slice.getContext("2d")!;
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, -Math.round(y0 * k));
      if (i > 0) pdf.addPage([pageW, pageH], orient);
      pdf.addImage(img(slice), "JPEG", 0, i > 0 ? MARGIN * fit : 0, pageW, (y1 - y0) * fit);
    });
  }
  pdf.save(`${posterFileName(job, t)}${paper.value === "poster" ? "" : `-${paper.value.toUpperCase()}`}.pdf`);
}