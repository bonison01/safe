// 📁 safesight/src/lib/invoiceTemplates.ts
// Invoice designs shared with the mobile app (same HTML as mateng-expo/src/lib/pdf.ts):
// Classic (= InvoiceDownload.tsx), Modern, Minimal, Receipt (80 mm).
// The chosen design is part of Company settings (company_settings.invoice_*).
import { supabase } from "@/integrations/supabase/client";
import { getEffectiveShippingDetails, type Invoice } from "@/pages/Invoices";

// ── Preferences ──────────────────────────────────────────────────────────────
export type InvoiceTemplate = "classic" | "modern" | "minimal" | "receipt";

export interface InvoicePrefs {
  template: InvoiceTemplate;
  accent_color: string;
  show_seal: boolean;
  show_signature: boolean;
  show_bank: boolean;
  footer_note: string | null;
}

export const DEFAULT_PREFS: InvoicePrefs = {
  template: "classic", accent_color: "#173B2E", show_seal: true, show_signature: true, show_bank: true, footer_note: null,
};

export const ACCENTS = ["#173B2E", "#132A20", "#B8860B", "#1E3A8A", "#7C2D12", "#6D28D9", "#0F766E", "#111827"];

/** The design saved in Company settings */
export const prefsFromCompany = (c: {
  invoice_template?: string | null; invoice_accent?: string | null; invoice_show_seal?: boolean | null;
  invoice_show_signature?: boolean | null; invoice_show_bank?: boolean | null; invoice_footer_note?: string | null;
}): InvoicePrefs => ({
  template: (["classic", "modern", "minimal", "receipt"].includes(c.invoice_template ?? "") ? c.invoice_template : "classic") as InvoiceTemplate,
  accent_color: c.invoice_accent || DEFAULT_PREFS.accent_color,
  show_seal: c.invoice_show_seal ?? true,
  show_signature: c.invoice_show_signature ?? true,
  show_bank: c.invoice_show_bank ?? true,
  footer_note: c.invoice_footer_note ?? null,
});

/** Saves the design to Company settings (owner, admins, or the "Invoice template" permission) */
export async function saveInvoicePrefs(prefs: InvoicePrefs) {
  const { data, error } = await supabase.from("company_settings").update({
    invoice_template: prefs.template,
    invoice_accent: prefs.accent_color,
    invoice_show_seal: prefs.show_seal,
    invoice_show_signature: prefs.show_signature,
    invoice_show_bank: prefs.show_bank,
    invoice_footer_note: prefs.footer_note,
  }).eq("id", true).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("You don't have permission to change the invoice design.");
}

// ── Business details used by the templates ──────────────────────────────────
export interface BusinessSettings {
  business_name?: string;
  business_address?: string;
  business_phone?: string;
  business_email?: string;
  seal_url?: string;
  signature_url?: string;
  upi_id?: string;
  bank_name?: string;
  account_number?: string;
  ifsc_code?: string;
  invoice_template?: InvoiceTemplate;
  invoice_accent?: string;
  show_seal?: boolean;
  show_signature?: boolean;
  show_bank?: boolean;
  footer_note?: string | null;
}

export const withPrefs = (b: BusinessSettings, p: InvoicePrefs): BusinessSettings => ({
  ...b, invoice_template: p.template, invoice_accent: p.accent_color,
  show_seal: p.show_seal, show_signature: p.show_signature, show_bank: p.show_bank, footer_note: p.footer_note,
});

// ── Helpers ─────────────────────────────────────────────────────────────────
const e = (v: unknown) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const r2 = (n: number | null | undefined) => (Number(n) || 0).toFixed(2);
const inr = (n: number | null | undefined) => `₹${(Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Applies the "show seal / signature" switches from the invoice design */
const vis = (biz: BusinessSettings | null): BusinessSettings => {
  const b = { ...(biz ?? {}) };
  if (b.show_seal === false) b.seal_url = "";
  if (b.show_signature === false) b.signature_url = "";
  return b;
};
const accentOf = (b: BusinessSettings) => (/^#[0-9a-f]{6}$/i.test(b.invoice_accent ?? "") ? b.invoice_accent! : "#173B2E");
const statusColors = (st?: string) => (st === "Paid" ? ["#d1fae5", "#065f46"] : st === "Partial" ? ["#fef3c7", "#92400e"] : ["#fee2e2", "#991b1b"]);
const dueDate = (inv: Invoice) => {
  if (!inv.numberOfDays) return null;
  const d = new Date(inv.date); d.setDate(d.getDate() + inv.numberOfDays);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};
const firstLine = (s: string) => (s || "—").split("\n")[0];
const restLines = (s: string) => (s || "").split("\n").slice(1).filter(Boolean);
const nl2br = (s: string) => e(s).replace(/\n/g, "<br/>");

// ═════════════════════════════════════════════════════════════════════════════
// CLASSIC — mirrors src/components/InvoiceDownload.tsx on the web
// ═════════════════════════════════════════════════════════════════════════════
function classicHtml(inv: Invoice, biz: BusinessSettings | null): string {
  const b = vis(biz);
  const hasDisc = inv.items.some((i) => (i.itemDiscountAmount ?? 0) > 0);
  const hasTax = inv.items.some((i) => (i.itemTaxAmount ?? 0) > 0);
  const discTotal = inv.items.reduce((s, i) => s + (i.itemDiscountAmount ?? 0), 0);
  const taxTotal = inv.items.reduce((s, i) => s + (i.itemTaxAmount ?? 0), 0);
  const same = inv.shippingSameAsBilling ?? true;
  const ship = getEffectiveShippingDetails(inv);
  const hasShip = !!(ship.name || ship.phone || ship.email || ship.address || ship.gstin || ship.state);
  const st = inv.paymentStatus;
  const pill = st === "Paid" ? "background:#d1fae5;color:#065f46" : st === "Partial" ? "background:#fef3c7;color:#92400e" : "background:#fee2e2;color:#991b1b";

  const rows = inv.items.map((it, i) => `
    <tr style="border-bottom:1px solid #eee">
      <td style="padding:5px 4px">${i + 1}</td>
      <td style="padding:5px 4px">
        <div style="font-weight:500">${e(it.description || "—")}</div>
        ${it.orderId ? `<div style="font-size:10px;color:#888">ID: ${e(it.orderId)}</div>` : ""}
        ${it.date ? `<div style="font-size:10px;color:#888">${e(it.date)}</div>` : ""}
      </td>
      <td style="padding:5px 4px;color:#555">${e(it.hsnCode || "—")}</td>
      <td align="right" style="padding:5px 4px">${e(it.quantity)}</td>
      <td align="right" style="padding:5px 4px">₹${r2(it.unitPrice)}</td>
      ${hasDisc ? `<td align="right" style="padding:5px 4px;color:#dc2626">${(it.itemDiscountAmount ?? 0) > 0 ? `−₹${r2(it.itemDiscountAmount)}${it.itemDiscountType === "percentage" ? ` (${e(it.itemDiscountValue)}%)` : ""}` : "—"}</td>` : ""}
      ${hasTax ? `<td align="right" style="padding:5px 4px;color:#16a34a">${(it.itemTaxRate ?? 0) > 0 ? `+₹${r2(it.itemTaxAmount)} (${e(it.itemTaxRate)}%)` : "—"}</td>` : ""}
      <td align="right" style="padding:5px 4px;font-weight:500">₹${r2(it.amount ?? it.quantity * it.unitPrice)}</td>
    </tr>`).join("");

  const party = (p: { name?: string; email?: string | null; phone?: string; address?: string; gstin?: string; state?: string }) => `
    ${p.name ? `<div style="font-weight:600">${e(p.name)}</div>` : ""}
    ${p.email ? `<div>${e(p.email)}</div>` : ""}
    ${p.phone ? `<div>${e(p.phone)}</div>` : ""}
    ${p.address ? `<div>${nl2br(p.address)}</div>` : ""}
    ${p.gstin ? `<div style="color:#555">GSTIN: ${e(p.gstin)}</div>` : ""}
    ${p.state ? `<div style="color:#555">State: ${e(p.state)}</div>` : ""}`;

  const line = (l: string, r: string, style = "") => `<div style="display:flex;justify-content:space-between;margin-bottom:4px;${style}"><span>${l}</span><span>${r}</span></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
  @page { size: A4; margin: 10mm 10mm 16mm 10mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12px; line-height: 1.6; background: #fff; }
  .page { padding: 2mm 4mm; }
  h1, h3, h4, p { margin: 0; }
  table { border-collapse: collapse; }
  tr { page-break-inside: avoid; }
</style></head><body><div class="page">

  <!-- HEADER -->
  <div style="border-bottom:1px solid #ccc;padding-bottom:16px;margin-bottom:20px">
    <div style="display:flex;justify-content:space-between">
      <div>
        <h1 style="font-size:24px;font-weight:bold">INVOICE</h1>
        <p style="color:#555;margin-top:4px">#${e(inv.invoiceNumber)}</p>
        <div style="margin-top:6px;font-size:11px;color:#555">
          ${inv.numberOfDays !== undefined && inv.numberOfDays !== null ? `<div>Due in: ${e(inv.numberOfDays)} days</div>` : ""}
          ${st ? `<div style="margin-top:2px">Status: <span style="padding:2px 6px;border-radius:4px;font-size:10px;${pill}">${e(st)}</span></div>` : ""}
          ${inv.doctorName ? `<div style="margin-top:2px">Ref. doctor: <b>${e(inv.doctorName)}</b></div>` : ""}
        </div>
      </div>
      <div style="text-align:right">
        <div style="font-weight:bold;font-size:20px">${e(b.business_name || "Business Name")}</div>
        ${b.business_address ? `<div style="font-size:11px;margin-top:4px">${nl2br(b.business_address)}</div>` : ""}
        ${b.business_phone ? `<div style="font-size:11px">${e(b.business_phone)}</div>` : ""}
        <div style="margin-top:4px;font-size:11px">Date: ${e(inv.date)}</div>
      </div>
    </div>
  </div>

  <!-- BILL TO / SHIP TO -->
  <div style="margin-bottom:20px;display:flex;gap:32px">
    <div style="flex:1">
      <h3 style="font-weight:bold;margin:0 0 6px">Bill To:</h3>
      ${inv.customer ? party(inv.customer) : `<div style="color:#777">No customer selected</div>`}
    </div>
    ${inv.customer ? `
    <div style="flex:1">
      <h3 style="font-weight:bold;margin:0 0 6px">Ship To: ${same ? `<span style="font-weight:normal;font-size:10px;color:#888">(Same as billing)</span>` : ""}</h3>
      ${hasShip ? party(ship) : `<div style="color:#aaa">—</div>`}
    </div>` : ""}
  </div>

  <!-- ITEMS -->
  <table width="100%" cellpadding="5" style="margin-bottom:24px;font-size:11px">
    <thead>
      <tr style="border-bottom:1px solid #ccc;background-color:#f4f4f4">
        <th align="left" style="padding:6px 4px">#</th>
        <th align="left" style="padding:6px 4px">Description</th>
        <th align="left" style="padding:6px 4px">HSN Code</th>
        <th align="right" style="padding:6px 4px">Qty</th>
        <th align="right" style="padding:6px 4px">Rate (₹)</th>
        ${hasDisc ? `<th align="right" style="padding:6px 4px">Disc. (₹)</th>` : ""}
        ${hasTax ? `<th align="right" style="padding:6px 4px">Tax (₹)</th>` : ""}
        <th align="right" style="padding:6px 4px">Amount (₹)</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  <!-- TOTALS -->
  <div style="display:flex;justify-content:flex-end;margin-bottom:28px">
    <div style="width:260px;font-size:12px">
      <div style="display:flex;justify-content:space-between;border-bottom:1px solid #eee;padding-bottom:6px;margin-bottom:6px;font-size:11px;color:#555">
        <span>Items subtotal (after per-item disc. &amp; tax)</span><span>₹${r2(inv.subtotal)}</span>
      </div>
      ${hasDisc ? line("Per-item discounts", `−₹${r2(discTotal)}`, "color:#dc2626;font-size:11px") : ""}
      ${hasTax ? line("Per-item tax", `+₹${r2(taxTotal)}`, "color:#16a34a;font-size:11px") : ""}
      ${inv.inclusiveTax ? line("Overall Tax (Included)", "—") : line(`Overall Tax (${e(inv.taxRate)}%)`, `₹${r2(inv.taxAmount)}`)}
      ${inv.discountAmount > 0 ? line(`Overall Discount${inv.discountType === "percentage" ? ` (${e(inv.discountValue)}%)` : " (fixed)"}`, `−₹${r2(inv.discountAmount)}`, "color:#dc2626") : ""}
      <div style="display:flex;justify-content:space-between;font-weight:bold;font-size:14px;border-top:1px solid #ccc;padding-top:6px;margin-top:6px">
        <span>Total</span><span>₹${r2(inv.total)}</span>
      </div>
    </div>
  </div>

  <!-- FOOTER -->
  <div style="border-top:1px solid #ccc;padding-top:20px;margin-top:20px;position:relative">
    ${b.seal_url ? `<div style="position:absolute;top:-60px;left:50%;transform:translateX(-50%);z-index:0">
      <img src="${e(b.seal_url)}" alt="Seal" style="width:280px;height:280px;object-fit:contain"/></div>` : ""}
    <div style="display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:1">
      <div style="flex:1;margin-right:40px">
        ${inv.paymentInstructions ? `<div style="margin-bottom:12px"><h4 style="font-weight:bold;margin:0 0 4px">Payment Instructions:</h4><p>${nl2br(inv.paymentInstructions)}</p></div>` : ""}
        ${b.upi_id ? `<div style="margin-bottom:10px"><h4 style="font-weight:bold;margin:0 0 4px">UPI:</h4><p>${e(b.upi_id)}</p></div>` : ""}
        ${b.bank_name && b.show_bank !== false ? `<div><h4 style="font-weight:bold;margin:0 0 4px">Bank Details:</h4><p>${e(b.bank_name)}<br/>A/C No: ${e(b.account_number ?? "")}<br/>IFSC: ${e(b.ifsc_code ?? "")}</p></div>` : ""}
      </div>
      ${b.signature_url ? `<div style="width:180px;text-align:center">
        <img src="${e(b.signature_url)}" alt="Signature" style="width:100%;max-height:150px;object-fit:contain"/>
        <p style="font-size:10px;color:#666;margin-top:4px">Authorized Signature</p></div>` : ""}
    </div>
    ${inv.thankYouNote ? `<div style="margin-top:16px;font-size:12px;color:#555;position:relative;z-index:1">${nl2br(inv.thankYouNote)}</div>` : ""}
    <div style="margin-top:30px;text-align:center;font-size:10px;color:#888;border-top:1px solid #eee;padding-top:10px;position:relative;z-index:1">
      ${b.footer_note ? `${nl2br(b.footer_note)}<br/>` : ""}This is a computer generated invoice and does not require any signature.
    </div>
  </div>
</div></body></html>`;
}

// ═════════════════════════════════════════════════════════════════════════════
// MODERN — coloured header band, accent table, rounded cards
// ═════════════════════════════════════════════════════════════════════════════
function modernHtml(inv: Invoice, biz: BusinessSettings | null): string {
  const b = vis(biz);
  const A = accentOf(b);
  const ship = getEffectiveShippingDetails(inv);
  const same = inv.shippingSameAsBilling ?? true;
  const [pbg, pfg] = statusColors(inv.paymentStatus);
  const due = dueDate(inv);
  const party = (p: any) => [p?.name && `<b>${e(p.name)}</b>`, p?.address && nl2br(p.address), p?.phone && e(p.phone), p?.email && e(p.email), p?.gstin && `GSTIN: ${e(p.gstin)}`, p?.state && `State: ${e(p.state)}`].filter(Boolean).join("<br/>") || "—";
  const rows = inv.items.map((it, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td><b>${e(firstLine(it.description))}</b>${restLines(it.description).map((l) => `<div class="s">${e(l)}</div>`).join("")}${it.hsnCode ? `<div class="s">HSN ${e(it.hsnCode)}</div>` : ""}</td>
      <td class="r">${e(it.quantity)}</td><td class="r">${inr(it.unitPrice)}</td>
      <td class="r">${(it.itemDiscountAmount ?? 0) > 0 ? `−${inr(it.itemDiscountAmount)}` : "—"}</td>
      <td class="r">${(it.itemTaxRate ?? 0) > 0 ? `${e(it.itemTaxRate)}%<div class="s">${inr(it.itemTaxAmount)}</div>` : "—"}</td>
      <td class="r b">${inr(it.amount)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; } html, body { margin: 0; }
  body { font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1f2933; font-size: 11.5px; line-height: 1.55; }
  .band { background: ${A}; color: #fff; padding: 28px 34px 22px; display: flex; justify-content: space-between; align-items: flex-start; }
  .band h1 { margin: 0; font-size: 30px; letter-spacing: 3px; font-weight: 800; }
  .wrap { padding: 22px 34px 30px; }
  .cards { display: flex; gap: 14px; margin-bottom: 18px; }
  .card { flex: 1; background: #f6f7f5; border-radius: 10px; padding: 12px 14px; }
  .lbl { font-size: 9.5px; letter-spacing: 1.2px; text-transform: uppercase; color: ${A}; font-weight: 800; margin-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: ${A}; color: #fff; font-size: 10px; text-transform: uppercase; letter-spacing: .6px; padding: 8px 6px; text-align: left; }
  th:first-child { border-radius: 8px 0 0 8px; } th:last-child { border-radius: 0 8px 8px 0; }
  td { padding: 8px 6px; border-bottom: 1px solid #eceee9; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .r { text-align: right; } .c { text-align: center; } .b { font-weight: 700; } .s { color: #6b7280; font-size: 10px; }
  .tot { margin-left: auto; width: 270px; margin-top: 14px; }
  .tot div { display: flex; justify-content: space-between; padding: 4px 0; }
  .grand { background: ${A}; color: #fff; border-radius: 10px; padding: 10px 14px !important; margin-top: 6px; font-size: 16px; font-weight: 800; }
  .foot { display: flex; justify-content: space-between; gap: 20px; margin-top: 26px; position: relative; }
  .seal { position: absolute; left: 50%; top: -40px; transform: translateX(-50%); width: 200px; height: 200px; object-fit: contain; opacity: .95; }
</style></head><body>
  <div class="band">
    <div>
      <div style="font-size:20px;font-weight:800">${e(b.business_name || "Business Name")}</div>
      <div style="opacity:.85;font-size:11px">${[b.business_address && nl2br(b.business_address), b.business_phone && e(b.business_phone), b.business_email && e(b.business_email)].filter(Boolean).join("<br/>")}</div>
    </div>
    <div style="text-align:right">
      <h1>INVOICE</h1>
      <div style="opacity:.9">#${e(inv.invoiceNumber)}</div>
      <div style="opacity:.9">Date: ${e(inv.date)}${due ? ` · Due: ${e(due)}` : ""}</div>
      ${inv.doctorName ? `<div style="opacity:.9">Ref. doctor: ${e(inv.doctorName)}</div>` : ""}
      <div style="margin-top:6px"><span style="background:${pbg};color:${pfg};padding:3px 10px;border-radius:99px;font-weight:700;font-size:10px">${e(inv.paymentStatus || "Unpaid")}</span></div>
    </div>
  </div>
  <div class="wrap">
    <div class="cards">
      <div class="card"><div class="lbl">Bill to</div>${party(inv.customer)}</div>
      <div class="card"><div class="lbl">Ship to${same ? " · same as billing" : ""}</div>${party(ship)}</div>
    </div>
    <table><thead><tr><th class="c">#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc.</th><th class="r">Tax</th><th class="r">Amount</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="tot">
      <div><span>Subtotal</span><span>${inr(inv.subtotal)}</span></div>
      ${!inv.inclusiveTax && inv.taxAmount > 0 ? `<div><span>Tax (${e(inv.taxRate)}%)</span><span>${inr(inv.taxAmount)}</span></div>` : inv.inclusiveTax ? `<div class="s"><span>Tax included</span><span></span></div>` : ""}
      ${inv.discountAmount > 0 ? `<div><span>Discount${inv.discountType === "percentage" ? ` (${e(inv.discountValue)}%)` : ""}</span><span>−${inr(inv.discountAmount)}</span></div>` : ""}
      <div class="grand"><span>Total</span><span>${inr(inv.total)}</span></div>
    </div>
    <div class="foot">
      ${b.seal_url ? `<img class="seal" src="${e(b.seal_url)}"/>` : ""}
      <div style="flex:1;position:relative">
        ${inv.paymentInstructions ? `<div class="lbl">Payment</div><div>${nl2br(inv.paymentInstructions)}</div>` : ""}
        ${b.upi_id ? `<div style="margin-top:8px"><b>UPI:</b> ${e(b.upi_id)}</div>` : ""}
        ${b.bank_name && b.show_bank !== false ? `<div style="margin-top:4px"><b>Bank:</b> ${e(b.bank_name)} · A/C ${e(b.account_number ?? "")} · IFSC ${e(b.ifsc_code ?? "")}</div>` : ""}
      </div>
      ${b.signature_url ? `<div style="width:170px;text-align:center;position:relative"><img src="${e(b.signature_url)}" style="max-width:100%;max-height:70px;object-fit:contain"/><div class="s" style="border-top:1px solid #d1d5db;margin-top:4px;padding-top:4px">Authorised signature</div></div>` : ""}
    </div>
    ${inv.thankYouNote ? `<div style="text-align:center;margin-top:24px;color:${A};font-weight:600">${nl2br(inv.thankYouNote)}</div>` : ""}
    ${b.footer_note ? `<div class="s" style="text-align:center;margin-top:8px">${nl2br(b.footer_note)}</div>` : ""}
  </div>
</body></html>`;
}

// ═════════════════════════════════════════════════════════════════════════════
// MINIMAL — black & white, lots of space, thin rules
// ═════════════════════════════════════════════════════════════════════════════
function minimalHtml(inv: Invoice, biz: BusinessSettings | null): string {
  const b = vis(biz);
  const A = accentOf(b);
  const due = dueDate(inv);
  const party = (p: any) => [p?.name && `<div style="font-weight:600;color:#111">${e(p.name)}</div>`, p?.address && nl2br(p.address), p?.phone && e(p.phone), p?.email && e(p.email), p?.gstin && `GSTIN ${e(p.gstin)}`].filter(Boolean).join("<br/>") || "—";
  const rows = inv.items.map((it) => `<tr>
      <td><div style="color:#111">${e(firstLine(it.description))}</div>${it.variantDetails ? `<div class="s">${e(it.variantDetails)}</div>` : ""}${it.hsnCode ? `<div class="s">HSN ${e(it.hsnCode)}</div>` : ""}</td>
      <td class="r">${e(it.quantity)}</td><td class="r">${inr(it.unitPrice)}</td><td class="r" style="color:#111">${inr(it.amount)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; } html, body { margin: 0; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #555; font-size: 11px; line-height: 1.6; }
  .k { font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: #999; margin-bottom: 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 30px; }
  th { font-size: 9px; letter-spacing: 1.5px; text-transform: uppercase; color: #999; font-weight: 400; text-align: left; padding: 0 0 8px; border-bottom: 1px solid #111; }
  td { padding: 12px 0; border-bottom: 1px solid #eee; vertical-align: top; }
  tr { page-break-inside: avoid; }
  .r { text-align: right; } .s { font-size: 10px; color: #999; }
</style></head><body>
  <div style="display:flex;justify-content:space-between;align-items:flex-end">
    <div style="font-size:22px;color:#111;font-weight:300;letter-spacing:.5px">${e(b.business_name || "Business Name")}</div>
    <div style="font-size:11px;letter-spacing:4px;color:${A}">INVOICE</div>
  </div>
  <div style="height:1px;background:#111;margin:14px 0 24px"></div>
  <div style="display:flex;gap:30px">
    <div style="flex:1"><div class="k">From</div>${[b.business_address && nl2br(b.business_address), b.business_phone && e(b.business_phone), b.business_email && e(b.business_email)].filter(Boolean).join("<br/>") || "—"}</div>
    <div style="flex:1"><div class="k">Billed to</div>${party(inv.customer)}</div>
    <div style="width:150px;text-align:right">
      <div class="k">Number</div><div style="color:#111">${e(inv.invoiceNumber)}</div>
      <div class="k" style="margin-top:8px">Date</div><div style="color:#111">${e(inv.date)}</div>
      ${due ? `<div class="k" style="margin-top:8px">Due</div><div style="color:#111">${e(due)}</div>` : ""}
      ${inv.doctorName ? `<div class="k" style="margin-top:8px">Ref. doctor</div><div style="color:#111">${e(inv.doctorName)}</div>` : ""}
      <div class="k" style="margin-top:8px">Status</div><div style="color:${statusColors(inv.paymentStatus)[1]}">${e(inv.paymentStatus || "Unpaid")}</div>
    </div>
  </div>
  <table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <div style="margin-left:auto;width:240px;margin-top:18px">
    <div style="display:flex;justify-content:space-between;padding:3px 0"><span>Subtotal</span><span>${inr(inv.subtotal)}</span></div>
    ${!inv.inclusiveTax && inv.taxAmount > 0 ? `<div style="display:flex;justify-content:space-between;padding:3px 0"><span>Tax ${e(inv.taxRate)}%</span><span>${inr(inv.taxAmount)}</span></div>` : ""}
    ${inv.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;padding:3px 0"><span>Discount</span><span>−${inr(inv.discountAmount)}</span></div>` : ""}
    <div style="display:flex;justify-content:space-between;border-top:1px solid #111;margin-top:8px;padding-top:10px;color:#111;font-size:16px"><span>Total</span><span>${inr(inv.total)}</span></div>
  </div>
  <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:40px">
    <div style="flex:1">
      ${inv.paymentInstructions ? `<div class="k">Payment</div><div>${nl2br(inv.paymentInstructions)}</div>` : ""}
      ${b.upi_id ? `<div>UPI ${e(b.upi_id)}</div>` : ""}
      ${b.bank_name && b.show_bank !== false ? `<div>${e(b.bank_name)} · ${e(b.account_number ?? "")} · ${e(b.ifsc_code ?? "")}</div>` : ""}
    </div>
    <div style="display:flex;gap:16px;align-items:flex-end">
      ${b.seal_url ? `<img src="${e(b.seal_url)}" style="width:90px;height:90px;object-fit:contain"/>` : ""}
      ${b.signature_url ? `<div style="text-align:center"><img src="${e(b.signature_url)}" style="max-width:130px;max-height:60px;object-fit:contain"/><div class="s">Signature</div></div>` : ""}
    </div>
  </div>
  ${inv.thankYouNote || b.footer_note ? `<div style="margin-top:36px;text-align:center" class="s">${[inv.thankYouNote, b.footer_note].filter(Boolean).map((x) => nl2br(x!)).join("<br/>")}</div>` : ""}
</body></html>`;
}

// ═════════════════════════════════════════════════════════════════════════════
// RECEIPT — 80 mm thermal / counter receipt
// ═════════════════════════════════════════════════════════════════════════════
function receiptHtml(inv: Invoice, biz: BusinessSettings | null): string {
  const b = vis(biz);
  const rows = inv.items.map((it) => `
    <div style="margin-top:6px">${e(firstLine(it.description))}${it.variantDetails ? ` <span class="s">(${e(it.variantDetails)})</span>` : ""}</div>
    <div class="row"><span class="s">${e(it.quantity)} × ${r2(it.unitPrice)}${(it.itemDiscountAmount ?? 0) > 0 ? ` −${r2(it.itemDiscountAmount)}` : ""}${(it.itemTaxRate ?? 0) > 0 ? ` +${e(it.itemTaxRate)}%` : ""}</span><span>${r2(it.amount)}</span></div>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  * { box-sizing: border-box; } html, body { margin: 0; }
  body { font-family: "Courier New", Courier, monospace; color: #000; font-size: 11px; line-height: 1.35; width: 72mm; }
  .c { text-align: center; } .row { display: flex; justify-content: space-between; } .s { color: #333; font-size: 10px; }
  .hr { border-top: 1px dashed #000; margin: 6px 0; }
</style></head><body>
  <div class="c" style="font-size:14px;font-weight:bold">${e(b.business_name || "Business Name")}</div>
  ${b.business_address ? `<div class="c s">${nl2br(b.business_address)}</div>` : ""}
  ${b.business_phone ? `<div class="c s">${e(b.business_phone)}</div>` : ""}
  <div class="hr"></div>
  <div class="row"><span>Bill #${e(inv.invoiceNumber)}</span></div>
  <div class="row"><span>${e(inv.date)}</span><span>${e(inv.paymentStatus || "Unpaid")}</span></div>
  ${inv.customer?.name ? `<div>To: ${e(inv.customer.name)}${inv.customer.phone ? ` · ${e(inv.customer.phone)}` : ""}</div>` : ""}
  ${inv.doctorName ? `<div>Ref. doctor: ${e(inv.doctorName)}</div>` : ""}
  <div class="hr"></div>
  ${rows}
  <div class="hr"></div>
  <div class="row"><span>Subtotal</span><span>${r2(inv.subtotal)}</span></div>
  ${!inv.inclusiveTax && inv.taxAmount > 0 ? `<div class="row"><span>Tax ${e(inv.taxRate)}%</span><span>${r2(inv.taxAmount)}</span></div>` : ""}
  ${inv.discountAmount > 0 ? `<div class="row"><span>Discount</span><span>-${r2(inv.discountAmount)}</span></div>` : ""}
  <div class="row" style="font-size:14px;font-weight:bold;margin-top:4px"><span>TOTAL</span><span>₹${r2(inv.total)}</span></div>
  ${inv.paymentStatus !== "Unpaid" && inv.paymentMode ? `<div class="row s"><span>Paid via ${e(inv.paymentMode)}</span></div>` : ""}
  ${b.upi_id ? `<div class="hr"></div><div class="c">UPI: ${e(b.upi_id)}</div>` : ""}
  <div class="hr"></div>
  ${inv.thankYouNote ? `<div class="c">${nl2br(inv.thankYouNote)}</div>` : ""}
  ${b.footer_note ? `<div class="c s">${nl2br(b.footer_note)}</div>` : ""}
</body></html>`;
}

// ═════════════════════════════════════════════════════════════════════════════
// Template switch
// ═════════════════════════════════════════════════════════════════════════════
export const TEMPLATES: { id: InvoiceTemplate; name: string; hint: string }[] = [
  { id: "classic", name: "Classic", hint: "Same as the web app" },
  { id: "modern", name: "Modern", hint: "Coloured header, bold totals" },
  { id: "minimal", name: "Minimal", hint: "Clean black & white" },
  { id: "receipt", name: "Receipt", hint: "80 mm thermal / counter bill" },
];

export function invoiceHtml(inv: Invoice, biz: BusinessSettings | null): string {
  switch (biz?.invoice_template) {
    case "modern": return modernHtml(inv, biz);
    case "minimal": return minimalHtml(inv, biz);
    case "receipt": return receiptHtml(inv, biz);
    default: return classicHtml(inv, biz);
  }
}

/** jsPDF settings for each design (page margins in mm; receipts are an 80 mm roll) */
export const pdfLayout = (t: InvoiceTemplate | undefined): { margin: number[]; widthMm: number; format: "a4" | "roll" } => {
  switch (t) {
    case "modern": return { margin: [0, 0, 8, 0], widthMm: 210, format: "a4" };
    case "minimal": return { margin: [18, 16, 18, 16], widthMm: 178, format: "a4" };
    case "receipt": return { margin: [4, 4, 4, 4], widthMm: 72, format: "roll" };
    default: return { margin: [10, 10, 16, 10], widthMm: 190, format: "a4" };
  }
};

/**
 * Turns a full template document into a fragment that can sit inside the app page
 * (needed by html2pdf): every CSS rule is limited to `.mtpl` so it can't restyle the app.
 */
export function scopedTemplate(html: string): string {
  const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  const body = html.slice(html.indexOf("<body>") + 6, html.lastIndexOf("</body>"));
  const scoped = css.replace(/([^{}]+)\{([^{}]*)\}/g, (_m, sel: string, decl: string) => {
    const s = sel.trim();
    if (s.startsWith("@")) return ""; // @page — handled by jsPDF
    const out = s.split(",").map((x) => {
      const t = x.trim();
      if (t === "html" || t === "body") return ".mtpl";
      if (t === "*") return ".mtpl, .mtpl *";
      return `.mtpl ${t}`;
    }).join(", ");
    return `${out} {${decl}}`;
  });
  return `<style>${scoped}</style><div class="mtpl">${body}</div>`;
}

/** Template document for on-screen preview: adds the page margins that jsPDF/print would add */
export function previewDocument(inv: Invoice, biz: BusinessSettings): { html: string; pageWidth: number } {
  const t = biz.invoice_template ?? "classic";
  const [top, right, bottom, left] = pdfLayout(t).margin;
  const pad = `<style>html{background:#fff} body{padding:${top}mm ${right}mm ${Math.max(bottom, 6)}mm ${left}mm}</style>`;
  const html = invoiceHtml(inv, biz).replace("</head>", `${pad}</head>`);
  return { html, pageWidth: t === "receipt" ? 302 : 794 };
}