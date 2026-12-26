// 📁 safesight/src/lib/statementPdf.ts
// Customer statement as a PDF (or CSV), for any date range, optionally followed by every
// invoice in full using the company's invoice design.
// Pages are drawn one at a time (html2canvas → jsPDF) so even hundreds of invoices work.
import { loadInvoicesByIds, savedToInvoice as savedRowToInvoice, type SavedInvoice } from "@/lib/invoiceData";
import type { Invoice } from "@/pages/Invoices";
import { invoiceHtml, scopedTemplate, withPrefs, type BusinessSettings, type InvoicePrefs } from "@/lib/invoiceTemplates";
import { categoryLabel, dueDateOf, isOverdue, type CustomerRecord, type InvoiceLite } from "@/lib/customerStats";

// ── Periods ─────────────────────────────────────────────────────────────────
const pad = (n: number) => String(n).padStart(2, "0");
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export type PeriodKey = "this_month" | "last_month" | "last_3" | "this_fy" | "last_fy" | "all" | "custom";
export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "last_3", label: "Last 3 months" },
  { key: "this_fy", label: "This financial year" },
  { key: "last_fy", label: "Last financial year" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Custom" },
];

/** Dates for a preset (Indian financial year: 1 April – 31 March) */
export function periodRange(key: PeriodKey): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const fyStart = m >= 3 ? y : y - 1;
  switch (key) {
    case "this_month": return { from: ymd(new Date(y, m, 1)), to: ymd(now) };
    case "last_month": return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case "last_3": return { from: ymd(new Date(y, m - 2, 1)), to: ymd(now) };
    case "this_fy": return { from: `${fyStart}-04-01`, to: ymd(now) };
    case "last_fy": return { from: `${fyStart - 1}-04-01`, to: `${fyStart}-03-31` };
    default: return { from: "", to: "" };
  }
}

export const inRange = (i: { date: string }, from: string, to: string) => (!from || i.date >= from) && (!to || i.date <= to);

// ── Saved invoice → Invoice (same mapping as Saved Invoices) ────────────────
export function savedToInvoice(saved: SavedInvoice): Invoice {
  return savedRowToInvoice(saved);
}

/** Full invoices (with items, addresses, tax…) for the given ids, oldest first */
export async function fetchFullInvoices(ids: string[]): Promise<SavedInvoice[]> {
  return loadInvoicesByIds(ids);
}

// ── Helpers ─────────────────────────────────────────────────────────────────
const e = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n: number) => (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nice = (s?: string | null) => s ? new Date(`${s.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const itemsText = (i: any) => itemsOf(i).map((it) => it?.description).filter(Boolean).join(", ");
const periodText = (from: string, to: string) =>
  from && to ? `${nice(from)} to ${nice(to)}` : from ? `From ${nice(from)}` : to ? `Up to ${nice(to)}` : "All time";

export interface StatementOptions {
  customer: CustomerRecord;
  invoices: InvoiceLite[];      // already limited to the period / status
  business: BusinessSettings;
  prefs: InvoicePrefs;
  from: string;
  to: string;
  onlyUnpaid: boolean;
  /** What goes in the PDF: the summary page(s), the item-wise details, or both */
  parts?: StatementParts;
}

export type StatementParts = "both" | "summary" | "details";
export const STATEMENT_PARTS: { value: StatementParts; label: string; hint: string }[] = [
  { value: "both", label: "Summary + details", hint: "Totals and invoice list, then every item" },
  { value: "summary", label: "Summary only", hint: "Totals and one line per invoice" },
  { value: "details", label: "Item details only", hint: "Every invoice, item by item" },
];

// ── Statement pages (HTML) ──────────────────────────────────────────────────
const STMT_CSS = `
.st { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 10.5px; line-height: 1.4; background: #fff; padding: 4px 2px; }
.st * { box-sizing: border-box; }
.st .top { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #111; padding-bottom: 10px; margin-bottom: 12px; }
.st h1 { font-size: 20px; margin: 0; letter-spacing: .5px; }
.st .muted { color: #666; }
.st .biz { text-align: right; }
.st .biz b { font-size: 14px; }
.st .party { display: flex; gap: 12px; margin-bottom: 12px; }
.st .box { flex: 1; border: 1px solid #ddd; border-radius: 6px; padding: 8px 10px; }
.st .lbl { font-size: 9px; text-transform: uppercase; letter-spacing: .6px; color: #888; margin-bottom: 3px; }
.st .sum { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 12px; }
.st .sum div { background: #f6f6f4; border-radius: 6px; padding: 7px 9px; }
.st .sum b { display: block; font-size: 13px; margin-top: 2px; }
.st table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.st th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: .4px; color: #555; padding: 5px 6px; border-bottom: 1px solid #bbb; }
.st td { padding: 4px 6px; vertical-align: top; }
.st .r { text-align: right; white-space: nowrap; }
.st .c { text-align: center; }
.st tr.inv td { background: #f0f0ee; border-top: 10px solid #fff; padding: 6px; }
.st tr.inv .no { font-weight: bold; font-size: 11px; }
.st tr.item td { border-bottom: 1px solid #f0f0f0; }
.st tr.item .d { font-weight: 600; }
.st .sub { color: #888; font-size: 9px; font-weight: normal; }
.st .red { color: #b91c1c; } .st .grn { color: #047857; }
.st tr.ftr td { border-top: 1px solid #ccc; padding-top: 5px; padding-bottom: 6px; }
.st .ftrs { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 4px 16px; }
.st .ftrs b { font-size: 11px; }
.st .pill { display: inline-block; padding: 1px 6px; border-radius: 9px; font-size: 9px; font-weight: bold; margin-left: 6px; }
.st .Paid { background: #d1fae5; color: #065f46; } .st .Partial { background: #fef3c7; color: #92400e; } .st .Unpaid { background: #fee2e2; color: #991b1b; }
.st .grand { margin-top: 12px; margin-left: auto; width: 55%; border: 2px solid #111; border-radius: 6px; padding: 8px 10px; }
.st .grand div { display: flex; justify-content: space-between; padding: 2px 0; }
.st .grand .big { font-size: 13px; font-weight: bold; border-top: 1px solid #ddd; margin-top: 3px; padding-top: 5px; }
.st .foot { margin-top: 14px; padding-top: 8px; border-top: 1px solid #eee; font-size: 9px; color: #888; display: flex; justify-content: space-between; }
.st .cont { font-size: 10px; color: #666; margin-bottom: 8px; }
.st h2 { font-size: 13px; margin: 0 0 6px; letter-spacing: .3px; }
.st table.list td { border-bottom: 1px solid #eee; padding: 5px 6px; }
.st table.list tr.tot td { font-weight: bold; border-top: 2px solid #111; border-bottom: 0; background: #fafaf8; }
.st .pill.sm { margin-left: 0; }
.st .grand.first { width: 100%; display: grid; grid-template-columns: repeat(4, 1fr); gap: 0 18px; margin: 0 0 14px; }
.st .grand.first div { display: block; padding: 0; }
.st .grand.first span { display: block; }
.st .grand.first .v { font-size: 14px; font-weight: bold; margin-top: 2px; }
`;

const itemsOf = (i: any): any[] => {
  if (Array.isArray(i.items)) return i.items;
  if (typeof i.items === "string") { try { const v = JSON.parse(i.items); return Array.isArray(v) ? v : []; } catch { return []; } }
  return [];
};

function statementPages(o: StatementOptions): string[] {
  const c = o.customer;
  const b = o.business;
  const rows = [...o.invoices].sort((a, x) => (a.date < x.date ? -1 : a.date > x.date ? 1 : 0));
  const billed = rows.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const paid = rows.filter((i) => i.payment_status === "Paid").reduce((s, i) => s + (Number(i.total) || 0), 0);
  const due = billed - paid;
  const overdue = rows.filter((i) => isOverdue(i, c.payment_terms)).reduce((s, i) => s + (Number(i.total) || 0), 0);
  const generated = new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  // Same columns as the invoice: Disc. / Tax only when some item has them
  const allItems = rows.flatMap(itemsOf);
  const hasDisc = allItems.some((it) => Number(it?.itemDiscountAmount) > 0);
  const hasTax = allItems.some((it) => Number(it?.itemTaxAmount) > 0);
  const nCols = 6 + (hasDisc ? 1 : 0) + (hasTax ? 1 : 0);

  const head = `
    <div class="top">
      <div><h1>STATEMENT OF ACCOUNT</h1><div class="muted">${e(periodText(o.from, o.to))}${o.onlyUnpaid ? " · unpaid invoices only" : ""}</div></div>
      <div class="biz"><b>${e(b.business_name || "")}</b><br/>${e(b.business_address || "").replace(/\n/g, "<br/>")}${b.business_phone ? `<br/>${e(b.business_phone)}` : ""}${b.business_email ? `<br/>${e(b.business_email)}` : ""}</div>
    </div>
    <div class="party">
      <div class="box"><div class="lbl">Customer</div><b>${e(c.name)}</b>${c.company_name ? `<br/>${e(c.company_name)}` : ""}${c.contact_person ? `<br/>Attn: ${e(c.contact_person)}` : ""}
        ${c.address ? `<br/>${e(c.address).replace(/\n/g, "<br/>")}` : ""}${c.city || c.state || c.pincode ? `<br/>${e([c.city, c.state, c.pincode].filter(Boolean).join(", "))}` : ""}
        ${c.phone ? `<br/>${e(c.phone)}` : ""}${c.email ? ` · ${e(c.email)}` : ""}</div>
      <div class="box" style="max-width:38%"><div class="lbl">Details</div>
        ${c.customer_type === "b2b" ? "B2B" : "B2C"}${c.category ? ` · ${e(categoryLabel(c.category))}` : ""}
        ${c.gstin ? `<br/>GSTIN: <b>${e(c.gstin)}</b>` : ""}${c.pan ? `<br/>PAN: ${e(c.pan)}` : ""}
        ${c.payment_terms != null ? `<br/>Terms: ${c.payment_terms === 0 ? "Immediate" : `${c.payment_terms} days`}` : ""}
        ${c.credit_limit ? `<br/>Credit limit: ₹${money(c.credit_limit)}` : ""}</div>
    </div>
    <div class="sum">
      <div>Invoices<b>${rows.length}</b></div>
      <div>Billed<b>₹${money(billed)}</b></div>
      <div>Paid<b style="color:#047857">₹${money(paid)}</b></div>
      <div>Balance due<b style="color:#b45309">₹${money(due)}</b></div>
      <div>Overdue<b style="color:#b91c1c">₹${money(overdue)}</b></div>
    </div>`;

  const colgroup = `<colgroup><col style="width:26px"/><col/><col style="width:62px"/><col style="width:40px"/><col style="width:76px"/>
    ${hasDisc ? `<col style="width:72px"/>` : ""}${hasTax ? `<col style="width:72px"/>` : ""}<col style="width:84px"/></colgroup>`;
  const th = `<tr><th>#</th><th>Description</th><th>HSN</th><th class="c">Qty</th><th class="r">Rate</th>
    ${hasDisc ? `<th class="r">Disc.</th>` : ""}${hasTax ? `<th class="r">Tax</th>` : ""}<th class="r">Amount</th></tr>`;

  // ── Each invoice becomes rows: header, one row per item, then its totals ──
  type Row = { html: string; units: number };
  type Block = { head: (cont: boolean) => string; items: Row[]; foot: Row };
  const blocks: Block[] = rows.map((i) => {
    const st = i.payment_status ?? "Unpaid";
    const t = Number(i.total) || 0;
    const p = st === "Paid" ? t : 0;
    const dd = dueDateOf(i, c.payment_terms);
    const late = isOverdue(i, c.payment_terms);
    const headHtml = (cont: boolean) => `<tr class="inv"><td colspan="${nCols}">
      <span class="no">${e(i.invoice_number)}</span>${cont ? ` <span class="sub">(continued)</span>` : ""}
      <span class="muted"> · ${nice(i.date)}</span><span class="pill ${st}">${st}</span>
      ${st === "Paid" && i.payment_mode ? `<span class="muted"> · ${e(i.payment_mode)}</span>` : ""}
      ${dd && st !== "Paid" ? `<span class="${late ? "red" : "muted"}"> · Due ${nice(ymd(new Date(dd)))}${late ? " (overdue)" : ""}</span>` : ""}
      <span style="float:right"><b>₹${money(t)}</b></span></td></tr>`;

    const items: Row[] = itemsOf(i).map((it: any, k: number) => {
      const qty = Number(it?.quantity) || 0, rate = Number(it?.unitPrice) || 0;
      const amount = it?.amount != null ? Number(it.amount) : qty * rate;
      const desc = String(it?.description ?? "").trim() || "—";
      const extra = [it?.orderId ? `ID: ${e(it.orderId)}` : "", it?.date ? e(it.date) : ""].filter(Boolean).join(" · ");
      const discAmt = Number(it?.itemDiscountAmount) || 0, taxAmt = Number(it?.itemTaxAmount) || 0;
      const html = `<tr class="item"><td class="muted">${k + 1}</td>
        <td><span class="d">${e(desc)}</span>${extra ? `<div class="sub">${extra}</div>` : ""}</td>
        <td class="muted">${e(it?.hsnCode || "—")}</td><td class="c">${qty}</td><td class="r">₹${money(rate)}</td>
        ${hasDisc ? `<td class="r red">${discAmt > 0 ? `−₹${money(discAmt)}${it?.itemDiscountType === "percentage" ? `<div class="sub">${e(it.itemDiscountValue)}%</div>` : ""}` : "—"}</td>` : ""}
        ${hasTax ? `<td class="r grn">${taxAmt > 0 ? `+₹${money(taxAmt)}<div class="sub">${e(it.itemTaxRate)}%</div>` : "—"}</td>` : ""}
        <td class="r"><b>₹${money(amount)}</b></td></tr>`;
      return { html, units: 1 + Math.floor(desc.length / 55) + (extra ? 0.6 : 0) };
    });
    if (!items.length) items.push({ html: `<tr class="item"><td></td><td colspan="${nCols - 1}" class="muted">No item details saved</td></tr>`, units: 1 });

    const sub = Number(i.subtotal), tax = Number(i.tax_amount) || 0, disc = Number(i.discount) || 0;
    const parts = [
      Number.isFinite(sub) && (tax > 0 || disc > 0) ? `<span>Subtotal ₹${money(sub)}</span>` : "",
      tax > 0 ? `<span>Tax${i.tax_rate ? ` (${e(i.tax_rate)}%)` : ""} ₹${money(tax)}</span>` : "",
      disc > 0 ? `<span class="red">Discount −₹${money(disc)}</span>` : "",
      `<span><b>Total ₹${money(t)}</b></span>`,
      `<span class="grn">Paid ₹${money(p)}</span>`,
      `<span class="${t - p > 0 ? (late ? "red" : "") : "muted"}"><b>Due ₹${money(t - p)}</b></span>`,
    ].filter(Boolean).join("");
    return { head: headHtml, items, foot: { html: `<tr class="ftr"><td colspan="${nCols}"><div class="ftrs">${parts}</div></td></tr>`, units: 1.4 } };
  });

  // ── Part 1: summary — one line per invoice, no item details ──
  const listHead = `<colgroup><col style="width:26px"/><col style="width:80px"/><col/><col style="width:62px"/><col style="width:86px"/><col style="width:86px"/><col style="width:86px"/></colgroup>
    <thead><tr><th>#</th><th>Date</th><th>Invoice</th><th>Status</th><th class="r">Billed</th><th class="r">Paid</th><th class="r">Due</th></tr></thead>`;
  const listRows = rows.map((i, k) => {
    const st = i.payment_status ?? "Unpaid";
    const t = Number(i.total) || 0, p = st === "Paid" ? t : 0;
    const late = isOverdue(i, c.payment_terms);
    return `<tr><td class="muted">${k + 1}</td><td style="white-space:nowrap">${nice(i.date)}</td>
      <td>${e(i.invoice_number)}${late ? ` <span class="red sub">overdue</span>` : ""}</td>
      <td><span class="pill sm ${st}">${st}</span></td>
      <td class="r">${money(t)}</td><td class="r">${p ? money(p) : "—"}</td><td class="r ${t - p > 0 && late ? "red" : ""}">${t - p ? money(t - p) : "—"}</td></tr>`;
  });
  const listTotal = `<tr class="tot"><td></td><td colspan="3">Total</td><td class="r">${money(billed)}</td><td class="r">${money(paid)}</td><td class="r">${money(due)}</td></tr>`;
  const SUM_FIRST = 26, SUM_NEXT = 44;
  const summaryChunks: string[][] = [listRows.slice(0, SUM_FIRST)];
  for (let k = SUM_FIRST; k < listRows.length; k += SUM_NEXT) summaryChunks.push(listRows.slice(k, k + SUM_NEXT));

  // ── Part 2: invoice details — every item, line by line (starts on a new page) ──
  const PAGE = 46, HEAD = 1.8, TITLE = 2.5;
  const detailRows: string[][] = [[]];
  // Without the summary, the first details page also carries the header and totals
  let room = PAGE - TITLE - ((o.parts ?? "both") === "details" ? 12 : 0);
  const newPage = () => { detailRows.push([]); room = PAGE; };
  for (const bk of blocks) {
    // Keep a header together with at least two items
    const start = HEAD + bk.items.slice(0, 2).reduce((s, r) => s + r.units, 0);
    if (room < start && detailRows[detailRows.length - 1].length) newPage();
    detailRows[detailRows.length - 1].push(bk.head(false)); room -= HEAD;
    for (const it of bk.items) {
      if (room < it.units) { newPage(); detailRows[detailRows.length - 1].push(bk.head(true)); room -= HEAD; }
      detailRows[detailRows.length - 1].push(it.html); room -= it.units;
    }
    if (room < bk.foot.units) newPage();
    detailRows[detailRows.length - 1].push(bk.foot.html); room -= bk.foot.units;
  }
  const parts = o.parts ?? "both";
  const withSummary = parts !== "details" || rows.length === 0;
  const hasDetails = parts !== "summary" && rows.length > 0;
  const sumPages = withSummary ? summaryChunks.length : 0;

  const pages = sumPages + (hasDetails ? detailRows.length : 0);
  const foot = (page: number) =>
    `<div class="foot"><span>Generated ${e(generated)}${rows.some((i) => i.payment_status === "Partial") ? " · Partial invoices are shown as fully due" : ""}</span><span>Page ${page} of ${pages}</span></div>`;
  const cont = (what: string) => `<div class="cont"><b>${e(c.name)}</b> · Statement ${e(periodText(o.from, o.to))} — ${what}</div>`;

  const out: string[] = (withSummary ? summaryChunks : []).map((chunk, idx) => `<style>${STMT_CSS}</style><div class="st">
    ${idx === 0 ? head : cont("summary (continued)")}
    ${rows.length
      ? `<table class="list">${listHead}<tbody>${chunk.join("")}${idx === summaryChunks.length - 1 ? listTotal : ""}</tbody></table>`
      : `<p class="muted" style="text-align:center;padding:24px">No invoices in this period.</p>`}
    ${idx === summaryChunks.length - 1 && hasDetails ? `<p class="muted" style="margin-top:10px">Item-wise details of each invoice follow on the next page${detailRows.length > 1 ? "s" : ""}.</p>` : ""}
    ${foot(idx + 1)}</div>`);

  if (hasDetails) {
    detailRows.forEach((body, idx) => out.push(`<style>${STMT_CSS}</style><div class="st">
      ${idx === 0 ? (withSummary ? `${cont("invoice details")}<h2>Invoice details</h2>` : `${head}<h2>Invoice details</h2>`) : cont("invoice details (continued)")}
      <table>${colgroup}<thead>${th}</thead><tbody>${body.join("")}</tbody></table>
      ${foot(sumPages + idx + 1)}</div>`));
  }
  return out;
}

// ── Rendering ───────────────────────────────────────────────────────────────
const A4 = { w: 210, h: 297, margin: 10 };
const PX_WIDTH = 760; // drawing width; scaled to the page

async function waitImages(el: HTMLElement) {
  const imgs = Array.from(el.querySelectorAll("img"));
  await Promise.all(imgs.map((img) => img.complete ? null : new Promise((r) => {
    img.onload = img.onerror = r;
    setTimeout(r, 6000);
  })));
}

/**
 * Builds the PDF and downloads it.
 * onProgress(done, total) lets the screen show "Rendering 12 of 81".
 */
export async function downloadStatementPdf(
  o: StatementOptions,
  fullInvoices: any[] | null,
  filename: string,
  onProgress?: (done: number, total: number) => void,
) {
  const [{ jsPDF }, html2canvasMod] = await Promise.all([import("jspdf"), import("html2canvas")]);
  const html2canvas = (html2canvasMod as any).default ?? html2canvasMod;

  const sections: { html: string; fit: boolean }[] = statementPages(o).map((html) => ({ html, fit: true }));
  if (fullInvoices?.length) {
    // Company's invoice design; receipts (80 mm) are shown in the Classic layout on A4
    const prefs = o.prefs.template === "receipt" ? { ...o.prefs, template: "classic" as const } : o.prefs;
    const biz = withPrefs(o.business, prefs);
    for (const row of fullInvoices) sections.push({ html: scopedTemplate(invoiceHtml(savedToInvoice(row), biz)), fit: false });
  }

  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${PX_WIDTH}px;background:#fff;z-index:-1;`;
  document.body.appendChild(host);
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait", compress: true });
  const cw = A4.w - A4.margin * 2, ch = A4.h - A4.margin * 2;
  let first = true;

  try {
    for (let k = 0; k < sections.length; k++) {
      onProgress?.(k, sections.length);
      host.innerHTML = sections[k].html;
      await waitImages(host);
      const canvas: HTMLCanvasElement = await html2canvas(host, { scale: 2, useCORS: true, backgroundColor: "#ffffff", logging: false, windowWidth: PX_WIDTH });
      const pxPerMm = canvas.width / cw;
      const pageH = ch * pxPerMm;

      if (sections[k].fit || canvas.height <= pageH * 1.02) {
        // One page: shrink to fit if slightly too tall
        const hMm = canvas.height / pxPerMm;
        const scale = Math.min(1, ch / hMm);
        if (!first) pdf.addPage();
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.82), "JPEG", A4.margin + (cw - cw * scale) / 2, A4.margin, cw * scale, hMm * scale);
      } else {
        // Long invoice: continue on the next pages
        for (let y = 0; y < canvas.height; y += pageH) {
          const slice = document.createElement("canvas");
          slice.width = canvas.width;
          slice.height = Math.min(pageH, canvas.height - y);
          const ctx = slice.getContext("2d")!;
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, slice.width, slice.height);
          ctx.drawImage(canvas, 0, y, canvas.width, slice.height, 0, 0, canvas.width, slice.height);
          if (!first || y > 0) pdf.addPage();
          pdf.addImage(slice.toDataURL("image/jpeg", 0.82), "JPEG", A4.margin, A4.margin, cw, slice.height / pxPerMm);
          slice.width = slice.height = 0;
        }
      }
      first = false;
      canvas.width = canvas.height = 0; // free memory
    }
    onProgress?.(sections.length, sections.length);
    pdf.save(filename);
  } finally {
    host.remove();
  }
}

// ── CSV ─────────────────────────────────────────────────────────────────────
const csvEsc = (v: unknown) => { const t = String(v ?? ""); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** One row per invoice, or (withItems) one row per line item with every detail */
export function downloadStatementCsv(o: StatementOptions, fullInvoices: any[] | null, filename: string) {
  const c = o.customer;
  const rows: unknown[][] = [];
  rows.push(["Statement of account", c.name, periodText(o.from, o.to)], []);
  if (!fullInvoices) {
    rows.push(["Date", "Invoice", "Items", "Status", "Payment mode", "Billed", "Paid", "Due", "Due date", "Overdue"]);
    for (const i of [...o.invoices].sort((a, x) => (a.date < x.date ? -1 : 1))) {
      const t = Number(i.total) || 0, p = i.payment_status === "Paid" ? t : 0;
      const d = dueDateOf(i, c.payment_terms);
      rows.push([i.date, i.invoice_number, itemsText(i), i.payment_status ?? "Unpaid", i.payment_mode ?? "", t.toFixed(2), p.toFixed(2), (t - p).toFixed(2),
        d ? ymd(new Date(d)) : "", isOverdue(i, c.payment_terms) ? "Yes" : ""]);
    }
  } else {
    rows.push(["Date", "Invoice", "Status", "Payment mode", "Online (GPay)", "Cash", "Item #", "Description", "HSN", "Qty", "Unit price",
      "Item discount", "Item tax %", "Item tax", "Item amount", "Invoice subtotal", "Invoice tax %", "Invoice tax", "Invoice discount", "Invoice total",
      "Billing name", "Billing GSTIN", "Billing state", "Shipping name", "Shipping address", "Shipping state", "Location"]);
    for (const r of fullInvoices) {
      const inv = savedToInvoice(r);
      const items = inv.items.length ? inv.items : [{} as any];
      items.forEach((it: any, k: number) => {
        rows.push([r.date, r.invoice_number, r.payment_status ?? "Unpaid", r.payment_mode ?? "", r.online_amount ?? "", r.cash_amount ?? "",
          k + 1, it.description ?? "", it.hsnCode ?? "", it.quantity ?? "", it.unitPrice ?? "", it.itemDiscountAmount ?? "", it.itemTaxRate ?? "",
          it.itemTaxAmount ?? "", it.amount ?? "",
          k === 0 ? r.subtotal ?? "" : "", k === 0 ? r.tax_rate ?? "" : "", k === 0 ? r.tax_amount ?? "" : "", k === 0 ? r.discount ?? "" : "", k === 0 ? r.total ?? "" : "",
          r.customer_name, r.customer_gstin ?? "", r.customer_state ?? "",
          r.shipping_same_as_billing === false ? r.shipping_name ?? "" : "", r.shipping_same_as_billing === false ? r.shipping_address ?? "" : "",
          r.shipping_same_as_billing === false ? r.shipping_state ?? "" : "", r.location ?? ""]);
      });
    }
  }
  const billed = o.invoices.reduce((s, i) => s + (Number(i.total) || 0), 0);
  const paid = o.invoices.filter((i) => i.payment_status === "Paid").reduce((s, i) => s + (Number(i.total) || 0), 0);
  rows.push([], ["", "Invoices", o.invoices.length], ["", "Billed", billed.toFixed(2)], ["", "Paid", paid.toFixed(2)], ["", "Due", (billed - paid).toFixed(2)]);
  const blob = new Blob(["﻿" + rows.map((r) => r.map(csvEsc).join(",")).join("\n")], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
}