// 📁 safesight/src/pages/InvoiceTemplateSettings.tsx
// Settings → Invoice template. Owner, admins, and members with the "Invoice template"
// permission choose the company's invoice design (saved in Company settings).
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Check, Loader2, Lock, Palette, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useInvoicePrefs } from "@/hooks/useInvoicePrefs";
import { loadBusinessSettings } from "@/lib/invoiceData";
import InvoiceTemplateFrame from "@/components/InvoiceTemplateFrame";
import type { Invoice } from "@/pages/Invoices";
import {
  ACCENTS, DEFAULT_PREFS, previewDocument, saveInvoicePrefs, withPrefs,
  type BusinessSettings, type InvoicePrefs, type InvoiceTemplate,
} from "@/lib/invoiceTemplates";

const TEMPLATES: { id: InvoiceTemplate; name: string; hint: string }[] = [
  { id: "classic", name: "Classic", hint: "The standard invoice" },
  { id: "modern", name: "Modern", hint: "Coloured header, bold totals" },
  { id: "minimal", name: "Minimal", hint: "Clean black & white" },
  { id: "receipt", name: "Receipt", hint: "80 mm thermal / counter bill" },
];

// Small drawing of each design for the picker cards
const Thumb = ({ id, accent }: { id: InvoiceTemplate; accent: string }) => {
  const bar = (w: string, c = "#d6d3cc", h = "h-1") => <div className={`${h} rounded-full`} style={{ width: w, background: c }} />;
  if (id === "modern") return (
    <div className="h-full w-full overflow-hidden rounded-md bg-white">
      <div className="flex h-5 items-center justify-between px-1.5" style={{ background: accent }}>{bar("40%", "#ffffffaa")}{bar("20%", "#ffffffcc")}</div>
      <div className="space-y-1 p-1.5"><div className="flex gap-1"><div className="h-3 flex-1 rounded bg-[#f1f1ee]" /><div className="h-3 flex-1 rounded bg-[#f1f1ee]" /></div>
        <div className="h-1.5 rounded" style={{ background: accent }} />{bar("100%")}{bar("100%")}<div className="ml-auto h-2 w-1/2 rounded" style={{ background: accent }} /></div>
    </div>
  );
  if (id === "minimal") return (
    <div className="h-full w-full space-y-1 rounded-md bg-white p-1.5">
      <div className="flex justify-between">{bar("45%", "#9ca3af")}{bar("18%", accent)}</div>
      <div className="h-px bg-black" />
      <div className="flex gap-1 pt-0.5">{bar("30%")}{bar("30%")}</div>
      <div className="h-px bg-black/70 pt-0" />{bar("100%", "#eee")}{bar("100%", "#eee")}
      <div className="ml-auto h-px w-1/2 bg-black" />
    </div>
  );
  if (id === "receipt") return (
    <div className="flex h-full w-full justify-center rounded-md bg-[#f1f1ee] p-1">
      <div className="w-1/2 space-y-1 bg-white p-1">
        <div className="mx-auto h-1 w-3/4 rounded-full bg-black/60" />
        <div className="border-t border-dashed border-black/40" />{bar("100%")}{bar("80%")}{bar("100%")}
        <div className="border-t border-dashed border-black/40" />{bar("100%", "#111")}
      </div>
    </div>
  );
  return (
    <div className="h-full w-full space-y-1 rounded-md bg-white p-1.5">
      <div className="flex justify-between">{bar("30%", "#111", "h-1.5")}{bar("35%", "#9ca3af")}</div>
      <div className="h-px bg-black/20" />
      <div className="flex gap-1">{bar("35%")}{bar("35%")}</div>
      <div className="h-1.5 rounded bg-[#f4f4f4]" />{bar("100%", "#eee")}{bar("100%", "#eee")}
      <div className="ml-auto w-1/2">{bar("100%", "#111")}</div>
    </div>
  );
};

// Sample invoice for the live preview
const SAMPLE: Invoice = {
  id: "sample", invoiceNumber: "INV-1024", date: new Date().toISOString().slice(0, 10),
  customer: { id: "c", name: "Ravi Kumar", email: "ravi@example.com", phone: "+91 98765 43210", address: "12 Lake Road\nGuwahati, Assam", state: "Assam" },
  items: [
    { id: "1", date: "", orderId: "", description: "Cotton kurta — Blue / M", quantity: 2, unitPrice: 799, amount: 1598, hsnCode: "6211" },
    { id: "2", date: "", orderId: "", description: "Silk dupatta", quantity: 1, unitPrice: 1250, amount: 1187.5, itemDiscountType: "percentage", itemDiscountValue: 5, itemDiscountAmount: 62.5 },
    { id: "3", date: "", orderId: "", description: "Gift wrapping", quantity: 1, unitPrice: 50, amount: 50 },
  ],
  subtotal: 2835.5, taxRate: 5, taxAmount: 141.78, discountType: "fixed", discountValue: 0, discountAmount: 0,
  total: 2977.28, numberOfDays: 7, paymentStatus: "Partial", paymentMode: "GPay",
  paymentInstructions: "Pay by UPI or bank transfer within 7 days.", thankYouNote: "Thank you for shopping with us!",
  inclusiveTax: false, shippingSameAsBilling: true,
};

const same = (a: InvoicePrefs, b: InvoicePrefs) =>
  a.template === b.template && a.accent_color === b.accent_color && a.show_seal === b.show_seal &&
  a.show_signature === b.show_signature && a.show_bank === b.show_bank && (a.footer_note ?? "") === (b.footer_note ?? "");

const InvoiceTemplateSettings = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const perms = usePermissions();
  const { prefs: saved, loading, refresh } = useInvoicePrefs();
  const canEdit = perms.isAdmin || perms.has("invoice_settings");

  const [draft, setDraft] = useState<InvoicePrefs>(DEFAULT_PREFS);
  const [biz, setBiz] = useState<BusinessSettings>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!loading) setDraft(saved); }, [loading, saved]);

  // Your business details, so the preview shows your own name, seal and signature
  useEffect(() => {
    if (!user) return;
    let alive = true;
    loadBusinessSettings()
      .then((d) => { if (alive) setBiz(d); })
      .catch(() => { /* keep the sample */ });
    return () => { alive = false; };
  }, [user]);

  const doc = useMemo(() => previewDocument(SAMPLE, withPrefs(biz, draft)), [biz, draft]);
  const dirty = !same(draft, saved);
  const set = <K extends keyof InvoicePrefs>(k: K, v: InvoicePrefs[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const save = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await saveInvoicePrefs({ ...draft, footer_note: draft.footer_note?.trim() || null });
      await refresh();
      toast({ title: "Invoice template saved", description: "New PDFs and previews use this design." });
    } catch (err: any) {
      const msg = err?.message || err?.details || JSON.stringify(err);
      toast({
        title: "Couldn't save",
        description: msg,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  if (perms.loading || loading) {
    return <div className="flex min-h-[50vh] items-center justify-center text-[#132A20]/50"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>;
  }

  const label = "mb-2 text-xs font-semibold uppercase tracking-wide text-[#132A20]/50";

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <Button onClick={() => navigate(-1)} variant="ghost" size="sm" className="-ml-2 mb-1 h-9 px-2 text-[#132A20]/60">
        <ArrowLeft className="mr-1 h-4 w-4" /> Back
      </Button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#132A20] sm:text-3xl">
            <Palette className="h-6 w-6 text-[#173B2E]" /> Invoice template
          </h1>
          <p className="mt-1 text-sm text-[#132A20]/60">Choose how invoices look for the whole company — on the web and in the mobile app.</p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button variant="outline" disabled={!dirty || saving} onClick={() => setDraft(saved)}>
              <RotateCcw className="mr-1.5 h-4 w-4" /> Reset
            </Button>
            <Button disabled={!dirty || saving} onClick={save} className="bg-[#173B2E] text-white hover:bg-[#132A20]">
              {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Check className="mr-1.5 h-4 w-4" />} Save
            </Button>
          </div>
        )}
      </div>

      {!canEdit && (
        <p className="mt-4 flex items-center gap-2 rounded-xl bg-[#FAF8F3] px-3 py-2.5 text-sm text-[#132A20]/70">
          <Lock className="h-4 w-4" /> Only the owner, admins, or members with the "Invoice template" permission can change this.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[360px_1fr]">
        {/* ── Controls ── */}
        <fieldset disabled={!canEdit} className="space-y-6 disabled:opacity-70">
          <section>
            <p className={label}>Design</p>
            <div className="grid grid-cols-2 gap-3">
              {TEMPLATES.map((t) => {
                const on = draft.template === t.id;
                return (
                  <button key={t.id} type="button" onClick={() => set("template", t.id)}
                    className={`rounded-xl border p-2 text-left transition ${on ? "border-[#173B2E] ring-2 ring-[#173B2E]/20" : "border-black/10 hover:border-black/25"}`}>
                    <div className="h-20 rounded-lg bg-[#FAF8F3] p-1.5"><Thumb id={t.id} accent={draft.accent_color} /></div>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-sm font-semibold text-[#132A20]">{t.name}</span>
                      {on && <Check className="h-4 w-4 text-[#173B2E]" />}
                    </div>
                    <span className="block text-[11px] leading-tight text-[#132A20]/50">{t.hint}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {(draft.template === "modern" || draft.template === "minimal") && (
            <section>
              <p className={label}>Accent colour</p>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENTS.map((c) => (
                  <button key={c} type="button" aria-label={c} onClick={() => set("accent_color", c)}
                    className={`h-8 w-8 rounded-full border-2 ${draft.accent_color.toLowerCase() === c.toLowerCase() ? "border-[#F2C14E] ring-2 ring-[#132A20]/30" : "border-white shadow"}`}
                    style={{ background: c }} />
                ))}
                <label className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-black/10 px-2 text-xs text-[#132A20]/70">
                  <input type="color" value={draft.accent_color} onChange={(e) => set("accent_color", e.target.value)} className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0" />
                  Custom
                </label>
              </div>
            </section>
          )}

          <section className="space-y-1">
            <p className={label}>Show on invoice</p>
            {([
              ["show_seal", "Business seal", biz.seal_url ? "Your uploaded seal" : "No seal uploaded in Business settings"],
              ["show_signature", "Signature", biz.signature_url ? "Your uploaded signature" : "No signature uploaded yet"],
              ["show_bank", "Bank details", biz.bank_name ? biz.bank_name : "No bank details saved yet"],
            ] as const).map(([k, title, hint]) => (
              <label key={k} className="flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-lg px-2 hover:bg-[#FAF8F3]">
                <span>
                  <span className="block text-sm font-medium text-[#132A20]">{title}</span>
                  <span className="block text-xs text-[#132A20]/50">{hint}</span>
                </span>
                <Switch checked={draft[k]} onCheckedChange={(v) => set(k, v)} />
              </label>
            ))}
          </section>

          <section>
            <p className={label}>Footer note</p>
            <Textarea value={draft.footer_note ?? ""} maxLength={300} rows={3}
              placeholder="e.g. Goods once sold will not be taken back. Subject to Guwahati jurisdiction."
              onChange={(e) => set("footer_note", e.target.value)} />
            <p className="mt-1 text-right text-[11px] text-[#132A20]/40">{(draft.footer_note ?? "").length}/300</p>
          </section>
        </fieldset>

        {/* ── Live preview ── */}
        <section className="lg:sticky lg:top-24 lg:self-start">
          <p className={label}>Preview (sample invoice)</p>
          <div className="rounded-2xl border border-black/[0.06] bg-[#FAF8F3] p-3 sm:p-5">
            <div className={`mx-auto overflow-hidden rounded-lg bg-white shadow-md ${draft.template === "receipt" ? "max-w-[302px]" : ""}`}>
              <InvoiceTemplateFrame html={doc.html} pageWidth={doc.pageWidth} />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default InvoiceTemplateSettings;