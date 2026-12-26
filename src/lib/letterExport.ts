// 📁 invoicenov2/src/lib/letterExport.ts
// Letters on the letterhead → A4 PDF (html2canvas + jsPDF) or the browser's print dialog.
// A long letter is cut into pages between lines, never through text; later pages get a top margin.

const A4_W = 794, A4_H = 1123;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function loadInFrame(html: string, visible = false) {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, visible
    ? { position: "fixed", right: "0", bottom: "0", width: "1px", height: "1px", border: "0", opacity: "0" }
    : { position: "fixed", left: "-10000px", top: "0", width: `${A4_W}px`, height: `${A4_H}px`, border: "0", opacity: "0", pointerEvents: "none" });
  document.body.appendChild(frame);
  await new Promise<void>((resolve) => { frame.onload = () => resolve(); frame.srcdoc = html; });
  const doc = frame.contentDocument!;
  await Promise.all(Array.from(doc.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = r; }))));
  try { await (doc as any).fonts?.ready; } catch { /* fine */ }
  await wait(60);
  return frame;
}

const MARGIN = 46;
/** Where each PDF page starts and ends (CSS px), cutting only at safe places */
function pageCuts(total: number, breaks: number[]) {
  const cuts: [number, number][] = [];
  let start = 0, first = true;
  while (start < total - 2) {
    const room = A4_H - (first ? MARGIN : MARGIN * 2);
    let end = start + room;
    if (end < total) { const safe = breaks.filter((y) => y > start + room * 0.5 && y <= end).pop(); if (safe) end = safe; /* cut where the next item starts: the PDF draws text a few px lower than the browser */ }
    else end = total;
    cuts.push([start, end]); start = end; first = false;
  }
  return cuts;
}

/** Works out the A4 pages for a letter that's already laid out in a document:
 *  - a long letter is stretched so its footer lands at the bottom of the last page
 *  - pages are cut only between paragraphs, list items, headings or the signature
 *  Used by the PDF and by the on-screen page preview, so both break in the same places. */
export function layoutLetter(el: HTMLElement) {
  el.style.minHeight = "";
  const top0 = el.getBoundingClientRect().top;
  const measure = () => Array.from(el.querySelectorAll(".body p, .body li, .title, .to, .subj, .sal, .close, .sign, .cc, .ft"))
    .map((n) => Math.round((n as HTMLElement).getBoundingClientRect().top - top0)).filter((y) => y > 0).sort((a, b) => a - b);
  const fit = el.ownerDocument.body.getAttribute("data-fit");
  const footer = el.querySelector(".ft") as HTMLElement | null;
  const grow = el.querySelector(".grow") as HTMLElement | null;
  // Natural length: where the text really ends (ignoring the stretchy gap above the footer)
  const total0 = el.scrollHeight;
  const gap = grow ? Math.max(0, grow.getBoundingClientRect().height - 24) : 0;
  const natural = total0 - gap;
  if (natural <= A4_H + 2) return { cuts: [[0, Math.max(A4_H, total0)]] as [number, number][], fullH: Math.max(A4_H, total0), minHeight: "", fit };

  const breaks = measure();
  const footTop = footer ? Math.round(footer.getBoundingClientRect().top - top0) - gap : natural;
  const cuts = pageCuts(natural, breaks.map((y) => (footer && y >= footTop + gap ? y - gap : y)));
  // Never leave the footer alone on a page: let the page before use its bottom margin instead
  if (cuts.length > 1 && cuts[cuts.length - 1][0] >= footTop - 4) {
    const prev = cuts[cuts.length - 2], topM = cuts.length - 2 > 0 ? MARGIN : 0;
    if (natural - prev[0] <= A4_H - topM) { cuts.pop(); prev[1] = natural; }
  }
  // Stretch so the footer sits at the bottom of the last page
  const last = cuts[cuts.length - 1];
  const topM = cuts.length > 1 ? MARGIN : 0;
  const room = A4_H - topM - (natural - last[0] <= A4_H - topM - MARGIN ? MARGIN : 0);
  const extra = Math.max(0, room - (natural - last[0]));
  el.style.minHeight = `${natural + extra}px`;
  const fullH = el.scrollHeight;
  last[1] = fullH;
  return { cuts, fullH, minHeight: el.style.minHeight, fit };
}

/** Saves the letter (HTML from letterhead.ts, without [blank] highlights) as an A4 PDF */
export async function downloadLetterPdf(html: string, fileName: string, quality: "standard" | "high" = "standard") {
  const frame = await loadInFrame(html);
  try {
    const [{ jsPDF }, h2c] = await Promise.all([import("jspdf"), import("html2canvas")]);
    const html2canvas: any = (h2c as any).default ?? h2c;
    const el = frame.contentDocument!.getElementById("page")!;
    const { cuts: pageList, fullH } = layoutLetter(el);

    const scale = quality === "high" ? 3 : 2;
    const canvas: HTMLCanvasElement = await html2canvas(el, { scale, useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: A4_W, windowHeight: fullH });
    const pdf = new jsPDF({ unit: "px", format: [A4_W, A4_H], orientation: "portrait", hotfixes: ["px_scaling"], compress: true });
    const k = canvas.width / A4_W, total = canvas.height / k;
    const img = (c: HTMLCanvasElement) => c.toDataURL("image/jpeg", quality === "high" ? 0.95 : 0.9);

    if (total <= A4_H + 2) {
      pdf.addImage(img(canvas), "JPEG", 0, 0, A4_W, total);
    } else {
      const cuts = pageList;
      cuts.forEach(([y0, y1], i) => {
        const slice = document.createElement("canvas");
        slice.width = canvas.width; slice.height = Math.max(1, Math.round((y1 - y0) * k));
        const ctx = slice.getContext("2d")!;
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, slice.width, slice.height);
        ctx.drawImage(canvas, 0, -Math.round(y0 * k));
        if (i > 0) pdf.addPage([A4_W, A4_H], "portrait");
        pdf.addImage(img(slice), "JPEG", 0, i > 0 ? MARGIN : 0, A4_W, y1 - y0);
        pdf.setFontSize(9); pdf.setTextColor(140);
        pdf.text(`Page ${i + 1} of ${cuts.length}`, A4_W - 56, A4_H - 18, { align: "right" });
      });
    }
    pdf.save(`${fileName}.pdf`);
  } finally {
    frame.remove();
  }
}

/** Opens the browser's print dialog for the letter (choose a printer or "Save as PDF") */
export async function printLetter(html: string) {
  const frame = await loadInFrame(html, true);
  const w = frame.contentWindow!;
  const done = () => setTimeout(() => frame.remove(), 500);
  w.addEventListener("afterprint", done);
  w.focus();
  w.print();
  setTimeout(() => frame.isConnected && frame.remove(), 60_000);
}