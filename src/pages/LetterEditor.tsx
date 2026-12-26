// 📁 invoicenov2/src/pages/LetterEditor.tsx
// Write or edit one letter / notice on the company letterhead, with a live A4 preview.
//   /letters/new?starter=<id>  → a new document from a ready-made starter (see STARTERS in letterhead.ts)
//   /letters/<id>              → an existing document
// Text: select words and use the toolbar — bold, italic, underline, strikethrough, your colour, centred lines —
// or the shortcuts (⌘B ⌘I ⌘U …). The one-line boxes take the same shortcuts.
// Saving gives the document its Ref. No. (prefix/year/running number). "Mark as final" locks it;
// a final document can be copied into a new editable draft. ⌘S / Ctrl+S saves.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { usePermissions } from "@/hooks/usePermissions";
import { useLetterhead } from "@/hooks/useLetterhead";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/hooks/use-toast";
import SignatureField from "@/components/SignatureField";
import FormatTextarea, { formatKeys } from "@/components/FormatTextarea";
import { Panel, Pill, cx } from "@/components/hr/HrUi";
import {
  LETTERHEAD_TEMPLATES, LETTER_ACCENTS, LETTER_KINDS, kindLabel, letterFileName, letterFromStarter, letterHtml, letterRow, nextLetterRef,
  today, type Letter,
} from "@/lib/letterhead";
import { downloadLetterPdf, layoutLetter, printLetter } from "@/lib/letterExport";
import {
  ArrowLeft, Copy, Download, Eye, FileSignature, Loader2, Lock, Palette, PenLine, Printer, Save, Stamp, Trash2, Type, Unlock,
} from "lucide-react";

const A4_W = 794, A4_H = 1123;
const inputCls = "bg-white";
const selectCls = "h-10 w-full rounded-md border border-input bg-white px-3 text-sm text-[#132A20] focus:outline-none focus:ring-2 focus:ring-[#173B2E]/30 disabled:opacity-60";

export default function LetterEditor() {
  const { id = "new" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const ownerId = useActiveOwnerId() as string | undefined;
  const perms = usePermissions();
  const can = perms.has("letters");
  const { company, head, loading: headLoading } = useLetterhead(ownerId);

  const isNew = id === "new";
  const [letter, setLetter] = useState<Letter | null>(null);
  const [saved, setSaved] = useState<string>("");          // JSON of the last saved version, to know about unsaved changes
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState<"pdf" | "copy" | "delete" | null>(null);

  // ── Load ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!ownerId || !can || headLoading) return;
    let gone = false;
    (async () => {
      setLoading(true);
      if (isNew) {
        const l = letterFromStarter(params.get("starter") || "notice", head);
        if (!gone) { setLetter(l); setSaved(""); setLoading(false); }
        return;
      }
      const { data, error } = await (supabase as any).from("company_letters").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle();
      if (gone) return;
      if (error || !data) {
        toast({ title: "Couldn't open the document", description: error?.message ?? "It may have been deleted.", variant: "destructive" });
        navigate("/letters", { replace: true });
        return;
      }
      setLetter(data); setSaved(JSON.stringify(letterRow(data))); setLoading(false);
    })();
    return () => { gone = true; };
    // head is only used to start a new document; reloading when it changes would wipe the user's typing
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ownerId, can, headLoading]);

  const set = (p: Partial<Letter>) => setLetter((l) => (l ? { ...l, ...p } : l));
  const final = letter?.status === "final";
  const locked = final;
  const dirty = !!letter && JSON.stringify(letterRow(letter)) !== saved;

  // Warn before leaving with unsaved changes
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ── Save ────────────────────────────────────────────────────────────────────
  const refFor = async (l: Letter) => {
    if (l.ref_no?.trim()) return l.ref_no.trim();
    const y = Number((l.letter_date || today()).slice(0, 4)) || new Date().getFullYear();
    const { count } = await (supabase as any).from("company_letters").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).not("ref_no", "is", null).gte("letter_date", `${y}-01-01`).lte("letter_date", `${y}-12-31`);
    return nextLetterRef(head.ref_prefix, count ?? 0, y);
  };

  const save = useCallback(async (patch: Partial<Letter> = {}) => {
    if (!letter || !ownerId) return false;
    setSaving(true);
    try {
      const next: Letter = { ...letter, ...patch };
      next.ref_no = await refFor(next);
      const row = { ...letterRow(next), owner_id: ownerId };
      if (isNew || !next.id) {
        const { data: u } = await supabase.auth.getUser();
        const { data, error } = await (supabase as any).from("company_letters").insert({ ...row, created_by: u.user?.id ?? null }).select("*").single();
        if (error) throw error;
        setLetter(data); setSaved(JSON.stringify(letterRow(data)));
        navigate(`/letters/${data.id}`, { replace: true });
      } else {
        const { data, error } = await (supabase as any).from("company_letters").update(row).eq("id", next.id).select("*").single();
        if (error) throw error;
        setLetter(data); setSaved(JSON.stringify(letterRow(data)));
      }
      toast({ title: patch.status === "final" ? "Marked as final" : patch.status === "draft" ? "Back to draft" : "Saved" });
      return true;
    } catch (e: any) {
      toast({ title: "Couldn't save", description: e.message, variant: "destructive" });
      return false;
    } finally {
      setSaving(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letter, ownerId, isNew, head.ref_prefix]);

  // ⌘S / Ctrl+S
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!locked && !saving) save(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [save, locked, saving]);

  // ── Other actions ───────────────────────────────────────────────────────────
  const html = useMemo(() => (letter ? letterHtml(letter, company, head) : ""), [letter, company, head]);
  const previewHtml = useMemo(() => (letter ? letterHtml(letter, company, head, true) : ""), [letter, company, head]);

  const download = async () => {
    if (!letter) return;
    setBusy("pdf");
    try { await downloadLetterPdf(html, letterFileName(letter)); }
    catch (e: any) { toast({ title: "Couldn't make the PDF", description: e.message, variant: "destructive" }); }
    finally { setBusy(null); }
  };

  const copy = async () => {
    if (!letter || !ownerId) return;
    setBusy("copy");
    const { data: u } = await supabase.auth.getUser();
    const { data, error } = await (supabase as any).from("company_letters")
      .insert({ ...letterRow(letter), owner_id: ownerId, created_by: u.user?.id ?? null, ref_no: null, status: "draft", letter_date: today() }).select("id").single();
    setBusy(null);
    if (error) return toast({ title: "Couldn't copy", description: error.message, variant: "destructive" });
    toast({ title: "Copy made", description: "You're now editing the copy." });
    navigate(`/letters/${data.id}`);
  };

  const remove = async () => {
    if (!letter?.id) return navigate("/letters");
    if (!window.confirm(`Delete "${letter.subject || letter.title || kindLabel(letter.kind)}"? This can't be undone.`)) return;
    setBusy("delete");
    const { error } = await (supabase as any).from("company_letters").delete().eq("id", letter.id);
    setBusy(null);
    if (error) return toast({ title: "Couldn't delete", description: error.message, variant: "destructive" });
    setSaved(JSON.stringify(letterRow(letter)));   // nothing left to warn about
    toast({ title: "Deleted" });
    navigate("/letters", { replace: true });
  };

  const back = () => {
    if (dirty && !window.confirm("You have changes that aren't saved. Leave anyway?")) return;
    navigate("/letters");
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  if (!perms.loading && !can) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <FileSignature className="mx-auto h-10 w-10 text-[#173B2E]/50" />
        <h1 className="mt-4 text-xl font-bold text-[#132A20]">Letters & notices</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask the business owner to give you the “Letters & notices” permission in Team access.</p>
      </div>
    );
  }
  if (loading || !letter) return <div className="flex justify-center py-24"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]" /></div>;

  const field = (label: string, el: ReactNode, hint?: string) => (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[#132A20]">{label}</span>
      {el}
      {hint && <span className="mt-1.5 block text-xs text-[#132A20]/50">{hint}</span>}
    </label>
  );
  const text = (key: keyof Letter, placeholder = "") => (
    <Input value={(letter[key] as string) ?? ""} onChange={(e) => set({ [key]: e.target.value } as Partial<Letter>)} onKeyDown={formatKeys}
      placeholder={placeholder} disabled={locked} className={inputCls} />
  );

  return (
    <div className="min-h-full bg-[#FAF8F3]/60">
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        {/* Top bar */}
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" onClick={back}><ArrowLeft className="mr-1 h-4 w-4" />Letters</Button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold text-[#132A20]">{letter.subject || letter.title || (isNew ? "New document" : "Untitled")}</h1>
              <Pill className="border-black/10 bg-white text-[#132A20]/70">{kindLabel(letter.kind)}</Pill>
              {final ? <Pill className="border-emerald-200 bg-emerald-50 text-emerald-700"><Lock className="h-3 w-3" />Final</Pill>
                : <Pill className="border-amber-200 bg-amber-50 text-amber-800">Draft</Pill>}
              {dirty && !locked && <span className="text-xs font-medium text-amber-700">Not saved</span>}
            </div>
            {letter.ref_no && <div className="text-sm text-[#132A20]/55">Ref. No. {letter.ref_no}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={() => printLetter(html)}><Printer className="mr-1.5 h-4 w-4" />Print</Button>
            <Button variant="outline" onClick={download} disabled={busy === "pdf"}>
              {busy === "pdf" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}PDF
            </Button>
            {final ? (
              <>
                <Button variant="outline" onClick={copy} disabled={busy === "copy"}><Copy className="mr-1.5 h-4 w-4" />Make an editable copy</Button>
                {perms.isAdmin && <Button variant="outline" onClick={() => save({ status: "draft" })} disabled={saving}><Unlock className="mr-1.5 h-4 w-4" />Unlock</Button>}
              </>
            ) : (
              <>
                <Button variant="outline" onClick={() => save({ status: "final" })} disabled={saving}><Lock className="mr-1.5 h-4 w-4" />Mark as final</Button>
                <Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={() => save()} disabled={saving || (!dirty && !isNew)}>
                  {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}{dirty || isNew ? "Save" : "Saved"}
                </Button>
              </>
            )}
          </div>
        </div>

        {final && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            This document is final and can't be changed. Use <b>Make an editable copy</b> to send a new version.
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* ── Form ── */}
          <div className="space-y-5">
            <Panel title="Details" icon={FileSignature}>
              <div className="grid gap-4 sm:grid-cols-2">
                {field("Type", (
                  <select className={selectCls} value={letter.kind} disabled={locked} onChange={(e) => set({ kind: e.target.value })}>
                    {LETTER_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                  </select>
                ))}
                {field("Date", <Input type="date" value={letter.letter_date?.slice(0, 10) ?? ""} onChange={(e) => set({ letter_date: e.target.value })} disabled={locked} className={inputCls} />)}
                {field("Ref. No.", text("ref_no", "Given when you save"), `Leave empty for the next number (${(head.ref_prefix || "REF").replace(/\/+$/, "")}/${new Date().getFullYear()}/…)`)}
                {field("Title", text("title", "e.g. NOTICE"), "Big, underlined heading — leave empty for a plain letter")}
              </div>
              <div className="mt-4 space-y-4">
                {field("To", (
                  <FormatTextarea value={letter.recipient ?? ""} onChange={(e) => set({ recipient: e.target.value })} disabled={locked} rows={3}
                    placeholder={"Name\nDesignation\nAddress"} className={inputCls} />
                ), "Type “TO WHOM IT MAY CONCERN” for certificates.")}
                {field("Subject", text("subject", "What this is about"))}
                {field("Greeting", text("salutation", "Dear Sir/Madam,"), "e.g. Dear Sir/Madam, — leave empty for notices.")}
              </div>
            </Panel>

            <Panel title="Text" icon={PenLine}>
              <FormatTextarea value={letter.body ?? ""} onChange={(e) => set({ body: e.target.value })} disabled={locked} rows={16}
                placeholder="Write your letter here…" className="min-h-[320px] bg-white font-serif text-[15px] leading-7" />
              <p className="mt-2 text-xs leading-5 text-[#132A20]/50">
                Leave an empty line between paragraphs · start a line with <b>-</b> for a bullet or <b>1.</b> for a numbered list ·
                select words and use the toolbar for <b>bold</b>, <i>italic</i>, <u>underline</u>, <s>strike</s>, colour or a centred line · words in <mark className="rounded bg-amber-100 px-1">[brackets]</mark> are blanks to fill in.
              </p>
            </Panel>

            <Panel title="Sign-off" icon={Stamp}>
              <div className="grid gap-4 sm:grid-cols-2">
                {field("Closing", text("closing", "Yours faithfully,"), "Leave empty on notices to sign on the right.")}
                <div />
                {field("Signed by", text("signatory_name", head.signatory_name || "e.g. K. Ibomcha Singh"))}
                {field("Their title", text("signatory_title", head.signatory_title || "Authorised Signatory"))}
              </div>
              <div className="mt-4 flex flex-wrap gap-5">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-[#132A20]">
                  <input type="checkbox" className="h-4 w-4 accent-[#173B2E]" checked={letter.show_signature !== false} disabled={locked}
                    onChange={(e) => set({ show_signature: e.target.checked })} />Show signature
                </label>
                <label className={cx("flex items-center gap-2 text-sm text-[#132A20]", company.seal ? "cursor-pointer" : "opacity-50")}>
                  <input type="checkbox" className="h-4 w-4 accent-[#173B2E]" checked={!!letter.show_seal} disabled={locked || !company.seal}
                    onChange={(e) => set({ show_seal: e.target.checked })} />Show seal{!company.seal && " (add one in Business settings)"}
                </label>
              </div>
              {letter.show_signature !== false && ownerId && !locked && (
                <div className="mt-4">
                  <span className="mb-1.5 block text-sm font-medium text-[#132A20]">Signature for this document</span>
                  <SignatureField ownerId={ownerId} value={letter.signature_url ?? null} onChange={(url) => set({ signature_url: url })}
                    fallback={head.signature_url || company.signature} fallbackLabel="From the letterhead" />
                </div>
              )}
              <div className="mt-4">
                {field("Copy to", (
                  <FormatTextarea value={letter.cc ?? ""} onChange={(e) => set({ cc: e.target.value })} disabled={locked} rows={2}
                    placeholder={"1. Branch manager\n2. Office file"} className={inputCls} />
                ), "Optional — printed at the bottom as “Copy to:”.")}
              </div>
            </Panel>

            <Panel title="Look of this document" icon={Palette}>
              <div className="grid gap-4 sm:grid-cols-2">
                {field("Letterhead design", (
                  <select className={selectCls} value={letter.template} disabled={locked} onChange={(e) => set({ template: e.target.value })}>
                    {LETTERHEAD_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                ), "Fonts and your own header lines are set in Letters → Letterhead.")}
                <div>
                  <span className="mb-1.5 block text-sm font-medium text-[#132A20]">Colour</span>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {LETTER_ACCENTS.map((c) => (
                      <button key={c} type="button" disabled={locked} onClick={() => set({ accent: c })} aria-label={`Colour ${c}`}
                        className={cx("h-8 w-8 rounded-full transition disabled:cursor-not-allowed", letter.accent === c ? "ring-2 ring-[#132A20] ring-offset-2" : "hover:scale-110")} style={{ background: c }} />
                    ))}
                  </div>
                </div>
              </div>
            </Panel>

            {(!final || perms.isAdmin) && (
              <div className="flex justify-end">
                <Button variant="ghost" className="text-red-600 hover:bg-red-50 hover:text-red-700" onClick={remove} disabled={busy === "delete"}>
                  <Trash2 className="mr-1.5 h-4 w-4" />{isNew ? "Discard" : "Delete document"}
                </Button>
              </div>
            )}
          </div>

          {/* ── Preview ── */}
          <div className="lg:sticky lg:top-20 lg:self-start">
            <LetterPreview html={previewHtml} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Live A4 preview: scaled to fit, shows how many pages it will print on ──────
function LetterPreview({ html }: { html: string }) {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0.6);
  const [height, setHeight] = useState(A4_H);
  const [pages, setPages] = useState(1);
  const [src, setSrc] = useState(html);

  // Don't rebuild the page on every key press: wait for a short pause in typing
  useEffect(() => { const t = setTimeout(() => setSrc(html), 250); return () => clearTimeout(t); }, [html]);

  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(1, e.contentRect.width / A4_W)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measure = () => {
    const doc = frame.current?.contentDocument;
    const page = doc?.getElementById("page");
    if (!doc || !page) return;
    const run = () => {
      try {
        const { cuts, fullH } = layoutLetter(page);
        setPages(cuts.length); setHeight(Math.max(A4_H, fullH));
      } catch { setPages(1); setHeight(Math.max(A4_H, page.scrollHeight)); }
    };
    // wait for images (logo, signature, seal) and fonts so the page count is right
    const imgs = Array.from(doc.images).filter((i) => !i.complete);
    Promise.all([...imgs.map((i) => new Promise((r) => { i.onload = i.onerror = r; })), (doc as any).fonts?.ready].filter(Boolean)).then(run, run);
    run();
  };

  return (
    <div>
      <div className="mb-2 flex items-center gap-3">
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.14em] text-[#132A20]/55"><Eye className="h-4 w-4" />Preview</span>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">{pages} page{pages > 1 ? "s" : ""}</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-[#132A20]/45"><Type className="h-3.5 w-3.5" />Yellow = blanks to fill in (not printed)</span>
      </div>
      <div ref={box} className="overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div style={{ height: height * scale, position: "relative" }}>
          <iframe ref={frame} title="Letter preview" srcDoc={src} onLoad={measure} scrolling="no"
            style={{ width: A4_W, height, border: 0, transform: `scale(${scale})`, transformOrigin: "top left", position: "absolute", left: 0, top: 0, pointerEvents: "none" }} />
          {/* page-break marks */}
          {pages > 1 && Array.from({ length: pages - 1 }, (_, i) => (
            <div key={i} className="absolute left-0 right-0 border-t-2 border-dashed border-[#173B2E]/25" style={{ top: (A4_H * (i + 1)) * scale }} />
          ))}
        </div>
      </div>
    </div>
  );
}