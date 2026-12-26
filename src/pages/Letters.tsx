// 📁 invoicenov2/src/pages/Letters.tsx
// Letters & notices: every document made on the company letterhead, plus the letterhead itself.
//   Documents  — search, filter by type, open, duplicate, download, delete
//   Letterhead — pick a design and colour, add GSTIN / website / footer, default signatory and ref prefix,
//                your own header lines, hide standard lines, choose fonts, download a blank letterhead
// "New document" opens a picker of ready-made documents (notice, holiday notice, circular, offer letter…).
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useActiveOwnerId } from "@/hooks/useActiveOwnerId";
import { usePermissions } from "@/hooks/usePermissions";
import { useLetterhead } from "@/hooks/useLetterhead";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "@/hooks/use-toast";
import PosterPreview from "@/components/hr/PosterPreview";
import SignatureField from "@/components/SignatureField";
import { EmptyState, PageHeader, Panel, Pill, Segment, cx } from "@/components/hr/HrUi";
import {
  HEADER_PARTS, LETTERHEAD_TEMPLATES, LETTER_ACCENTS, LETTER_FONTS, LETTER_KINDS, STARTERS, STARTER_GROUPS, blankLetterheadHtml, googleFontsUrl,
  kindLabel, letterFileName, letterHtml, letterRow, newHeaderLine, sampleLetter, type HeaderLine, type HeaderStyle, type Letter, type Letterhead,
} from "@/lib/letterhead";
import { downloadLetterPdf, printLetter } from "@/lib/letterExport";
import {
  ArrowDown, ArrowUp, Bold, Copy, Download, FilePlus2, FileSignature, Italic, Loader2, Lock, MoreHorizontal, Palette, PenLine, Plus, Printer,
  Save, Search, Trash2, Type, Underline,
} from "lucide-react";

type Tab = "docs" | "head";
const niceDate = (d?: string | null) => (d ? new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

export default function Letters() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const ownerId = useActiveOwnerId() as string | undefined;
  const perms = usePermissions();
  const can = perms.has("letters");
  const { company, head, save, loading: headLoading, missingTable, biz } = useLetterhead(ownerId);

  const tab: Tab = params.get("tab") === "letterhead" ? "head" : "docs";
  const setTab = (t: Tab) => setParams(t === "head" ? { tab: "letterhead" } : {}, { replace: true });

  const [rows, setRows] = useState<Letter[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [pickOpen, setPickOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!ownerId) return;
    setLoading(true);
    const { data, error } = await (supabase as any).from("company_letters").select("*").eq("owner_id", ownerId)
      .order("letter_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
    if (error && !/company_letters/.test(error.message)) toast({ title: "Couldn't load letters", description: error.message, variant: "destructive" });
    setRows(data ?? []);
    setLoading(false);
  }, [ownerId]);
  useEffect(() => { if (can) load(); }, [load, can]);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter((r) => (kind === "all" || r.kind === kind)
      && (!s || [r.title, r.subject, r.recipient, r.ref_no, r.body, kindLabel(r.kind)].some((x) => String(x ?? "").toLowerCase().includes(s))));
  }, [rows, q, kind]);
  const counts = useMemo(() => rows.reduce((m, r) => ({ ...m, [r.kind]: (m[r.kind] ?? 0) + 1 }), {} as Record<string, number>), [rows]);

  const duplicate = async (l: Letter) => {
    const { data, error } = await (supabase as any).from("company_letters")
      .insert({ ...letterRow(l), owner_id: ownerId, ref_no: null, status: "draft", letter_date: new Date().toISOString().slice(0, 10) }).select("id").single();
    if (error) return toast({ title: "Couldn't duplicate", description: error.message, variant: "destructive" });
    navigate(`/letters/${data.id}`);
  };
  const remove = async (l: Letter) => {
    if (!window.confirm(`Delete "${l.subject || l.title || kindLabel(l.kind)}"? This can't be undone.`)) return;
    const { error } = await (supabase as any).from("company_letters").delete().eq("id", l.id);
    if (error) return toast({ title: "Couldn't delete", description: error.message, variant: "destructive" });
    setRows((r) => r.filter((x) => x.id !== l.id));
    toast({ title: "Deleted" });
  };
  const download = async (l: Letter) => {
    setBusyId(l.id!);
    try { await downloadLetterPdf(letterHtml(l, company, head), letterFileName(l)); }
    catch (e: any) { toast({ title: "Couldn't make the PDF", description: e.message, variant: "destructive" }); }
    finally { setBusyId(null); }
  };

  if (!perms.loading && !can) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20 text-center">
        <FileSignature className="mx-auto h-10 w-10 text-[#173B2E]/50" />
        <h1 className="mt-4 text-xl font-bold text-[#132A20]">Letters & notices</h1>
        <p className="mt-2 text-sm text-muted-foreground">Ask the business owner to give you the “Letters & notices” permission in Team access.</p>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[#FAF8F3]/60">
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
        <PageHeader icon={FileSignature} title="Letters & notices" subtitle="Notices, letters and certificates on your company letterhead"
          actions={<Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={() => setPickOpen(true)}><FilePlus2 className="mr-1.5 h-4 w-4" />New document</Button>} />

        {missingTable && (
          <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Letters aren't set up in your database yet. Run <b>supabase/letters.sql</b> in the Supabase SQL editor, then reload this page.
          </div>
        )}

        <div className="mb-5"><Segment value={tab} onChange={setTab} options={[{ value: "docs", label: `Documents${rows.length ? ` · ${rows.length}` : ""}` }, { value: "head", label: "Letterhead" }]} /></div>

        {tab === "docs" ? (
          <>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search subject, ref. no., recipient or text…" className="h-10 bg-white pl-9" />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[{ value: "all", label: "All" }, ...LETTER_KINDS].filter((k) => k.value === "all" || counts[k.value]).map((k) => (
                  <button key={k.value} onClick={() => setKind(k.value)}
                    className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition", kind === k.value ? "border-[#173B2E] bg-[#173B2E] text-[#F2C14E]" : "border-black/10 bg-white text-[#132A20]/70 hover:border-[#173B2E]/40")}>
                    {k.label}{k.value !== "all" && ` · ${counts[k.value]}`}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]" /></div>
            ) : shown.length === 0 ? (
              rows.length ? <EmptyState icon={Search} title="Nothing matches" text="Try another word or type." /> : (
                <div>
                  <EmptyState icon={FileSignature} title="No documents yet" text="Pick a ready-made document below. Your logo, name and address are added for you." />
                  <StarterGrid onPick={(id) => navigate(`/letters/new?starter=${id}`)} className="mt-6" />
                </div>
              )
            ) : (
              <div className="overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
                {shown.map((l, i) => (
                  <div key={l.id} onClick={() => navigate(`/letters/${l.id}`)}
                    className={cx("group flex cursor-pointer items-center gap-4 px-4 py-3.5 transition hover:bg-[#FAF8F3] sm:px-5", i > 0 && "border-t border-black/[0.05]")}>
                    <div className="hidden h-11 w-9 shrink-0 flex-col overflow-hidden rounded-[4px] bg-white shadow ring-1 ring-black/10 sm:flex">
                      <div className="h-1.5" style={{ background: l.accent }} />
                      <div className="space-y-[3px] p-1.5">{[90, 70, 80, 60].map((w) => <div key={w} className="h-[2px] rounded bg-black/15" style={{ width: `${w}%` }} />)}</div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-[#132A20]">{l.subject || l.title || "Untitled"}</span>
                        <Pill className="border-black/10 bg-[#FAF8F3] text-[#132A20]/70">{kindLabel(l.kind)}</Pill>
                        {l.status === "draft" ? <Pill className="border-amber-200 bg-amber-50 text-amber-800">Draft</Pill>
                          : <Pill className="border-emerald-200 bg-emerald-50 text-emerald-700"><Lock className="h-3 w-3" />Final</Pill>}
                      </div>
                      <div className="mt-0.5 truncate text-sm text-[#132A20]/55">
                        {[l.ref_no, niceDate(l.letter_date), l.recipient?.split("\n")[0]].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="ghost" className="hidden sm:inline-flex" onClick={() => download(l)} disabled={busyId === l.id}>
                        {busyId === l.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}<span className="ml-1.5">PDF</span>
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" aria-label="More"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => download(l)}><Download className="mr-2 h-4 w-4" />Download PDF</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => printLetter(letterHtml(l, company, head))}><Printer className="mr-2 h-4 w-4" />Print</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => duplicate(l)}><Copy className="mr-2 h-4 w-4" />{l.status === "final" ? "Make an editable copy" : "Duplicate"}</DropdownMenuItem>
                          {(l.status !== "final" || perms.isAdmin) && <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-red-600" onClick={() => remove(l)}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>
                          </>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <LetterheadSetup ownerId={ownerId} company={company} head={head} save={save} loading={headLoading} hasBiz={!!biz?.business_name} canEditDetails={perms.isOwner} />
        )}
      </div>

      <Dialog open={pickOpen} onOpenChange={setPickOpen}>
        <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New document</DialogTitle>
            <DialogDescription>Pick a starting point. Everything can be changed, and words in [brackets] are the blanks to fill in.</DialogDescription>
          </DialogHeader>
          <StarterGrid onPick={(id) => { setPickOpen(false); navigate(`/letters/new?starter=${id}`); }} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StarterGrid({ onPick, className }: { onPick: (id: string) => void; className?: string }) {
  const [q, setQ] = useState("");
  const s0 = q.trim().toLowerCase();
  const list = STARTERS.filter((s) => !s0 || `${s.label} ${s.hint} ${s.group}`.toLowerCase().includes(s0));
  return (
    <div className={className}>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a document — e.g. termination, LOR, NOC" className="h-10 bg-white pl-9" />
      </div>
      {list.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Nothing matches — try “Blank letter”.</p>}
      {STARTER_GROUPS.filter((g) => list.some((s) => s.group === g)).map((g) => (
        <div key={g} className="mb-5">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.1em] text-[#132A20]/50">{g}</h3>
          <StarterCards items={list.filter((s) => s.group === g)} onPick={onPick} />
        </div>
      ))}
    </div>
  );
}

function StarterCards({ items, onPick }: { items: typeof STARTERS; onPick: (id: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((s) => (
        <button key={s.id} onClick={() => onPick(s.id)}
          className="group flex items-start gap-3 rounded-xl border border-black/[0.08] bg-white p-4 text-left transition hover:border-[#173B2E]/50 hover:shadow-md">
          <div className="flex h-12 w-10 shrink-0 flex-col overflow-hidden rounded-[4px] bg-white shadow ring-1 ring-black/10">
            <div className="h-1.5 bg-[#173B2E]" />
            <div className="space-y-[3px] p-1.5">{[90, 70, 85, 60, 75].map((w) => <div key={w} className="h-[2px] rounded bg-black/15" style={{ width: `${w}%` }} />)}</div>
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-[#132A20] group-hover:text-[#173B2E]">{s.label}</div>
            <div className="text-xs text-[#132A20]/55">{s.hint}</div>
          </div>
        </button>
      ))}
    </div>
  );
}

// ── Letterhead tab ───────────────────────────────────────────────────────────
function LetterheadSetup({ ownerId, company, head, save, loading, hasBiz, canEditDetails }: {
  ownerId?: string; company: ReturnType<typeof useLetterhead>["company"]; head: Letterhead; save: (h: Letterhead) => Promise<void>;
  loading: boolean; hasBiz: boolean; canEditDetails: boolean;
}) {
  const [draft, setDraft] = useState<Letterhead>(head);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDraft(head); }, [head]);
  const set = (p: Partial<Letterhead>) => setDraft((d) => ({ ...d, ...p }));
  const dirty = JSON.stringify(draft) !== JSON.stringify(head);
  const sample = useMemo(() => letterHtml(sampleLetter(draft), company, draft), [draft, company]);

  const onSave = async () => {
    setSaving(true);
    try { await save(draft); toast({ title: "Letterhead saved", description: "New documents will use it." }); }
    catch (e: any) { toast({ title: "Couldn't save", description: e.message, variant: "destructive" }); }
    finally { setSaving(false); }
  };
  const blank = async () => {
    setBusy(true);
    try { await downloadLetterPdf(blankLetterheadHtml(company, draft), `Letterhead-${company.name.replace(/[^A-Za-z0-9]+/g, "-")}`, "high"); }
    catch (e: any) { toast({ title: "Couldn't make the PDF", description: e.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };

  if (loading) return <div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]" /></div>;
  const field = (label: string, key: keyof Letterhead, placeholder: string, hint?: string) => (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-[#132A20]">{label}</span>
      <Input value={(draft[key] as string) ?? ""} onChange={(e) => set({ [key]: e.target.value } as any)} placeholder={placeholder} />
      {hint && <span className="mt-1 block text-xs text-[#132A20]/50">{hint}</span>}
    </label>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="space-y-5">
        {!hasBiz && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Add your company name, address, phone and logo in {canEditDetails ? <Link to="/business-settings#profile" className="font-semibold underline">Business settings</Link> : "Business settings"} — they print at the top of every letter.
          </div>
        )}
        <Panel title="Design" icon={Palette}>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {LETTERHEAD_TEMPLATES.map((t) => (
              <button key={t.value} type="button" onClick={() => set({ template: t.value })} title={t.hint}
                className={cx("rounded-xl p-1.5 text-left transition", draft.template === t.value ? "bg-[#173B2E]/[0.06] ring-2 ring-[#173B2E]" : "ring-1 ring-black/10 hover:ring-[#173B2E]/40")}>
                <div className="pointer-events-none"><PosterPreview html={blankLetterheadHtml(company, { ...draft, template: t.value })} width={794} height={1123} /></div>
                <div className="mt-1.5 px-1 text-xs font-semibold text-[#132A20]">{t.label}</div>
              </button>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <span className="mr-1 text-sm font-medium text-[#132A20]">Colour</span>
            {LETTER_ACCENTS.map((c) => (
              <button key={c} type="button" onClick={() => set({ accent: c })} aria-label={`Colour ${c}`}
                className={cx("h-8 w-8 rounded-full transition", draft.accent === c ? "ring-2 ring-offset-2 ring-[#132A20]" : "hover:scale-110")} style={{ background: c }} />
            ))}
          </div>
        </Panel>

        <Panel title="Extra lines on the letterhead">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("Tagline", "tagline", "e.g. Computer sales & service since 2010", "Shown under your company name")}
            {field("Website", "website", "e.g. www.yourshop.in")}
            {field("GSTIN", "gstin", "e.g. 14ABCDE1234F1Z5")}
            {field("Other line", "extra_line", "e.g. CIN : U52241MN2024PTC015125", "CIN or Reg. No. — shown under your company name")}
            <div className="sm:col-span-2">{field("Footer note", "footer_note", "e.g. Thank you for your business", "Small line at the bottom of the page")}</div>
          </div>
          <p className="mt-3 text-xs text-[#132A20]/50">Name, logo, address, phone, email, signature and seal come from Business settings.</p>
        </Panel>

        <HeaderExtras value={draft.header_style ?? {}} onChange={(header_style) => set({ header_style })} />

        <Panel title="Signature" icon={PenLine}>
          {ownerId && <SignatureField ownerId={ownerId} value={draft.signature_url} onChange={(url) => set({ signature_url: url })}
            fallback={company.signature} fallbackLabel="From Business settings" />}
          <p className="mt-3 text-xs text-[#132A20]/50">Printed above the signatory's name on every letter. Leave empty to use the signature from Business settings. A single letter can use a different one.</p>
        </Panel>

        <Panel title="For new documents">
          <div className="grid gap-4 sm:grid-cols-2">
            {field("Signed by", "signatory_name", "e.g. K. Ibomcha Singh")}
            {field("Their title", "signatory_title", "e.g. Proprietor")}
            {field("Ref. No. starts with", "ref_prefix", "e.g. KC/LTR", `Numbers go ${(draft.ref_prefix || "REF").replace(/\/+$/, "")}/${new Date().getFullYear()}/001, /002…`)}
          </div>
        </Panel>

        <div className="flex flex-wrap gap-2">
          <Button className="bg-[#173B2E] hover:bg-[#132A20]" onClick={onSave} disabled={saving || !dirty}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}{dirty ? "Save letterhead" : "Saved"}
          </Button>
          <Button variant="outline" onClick={blank} disabled={busy}>{busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}Blank letterhead (PDF)</Button>
          <Button variant="outline" onClick={() => printLetter(blankLetterheadHtml(company, draft))}><Printer className="mr-1.5 h-4 w-4" />Print blank</Button>
        </div>
      </div>

      <div className="lg:sticky lg:top-20 lg:self-start">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-[#132A20]/55">Preview</p>
        <PosterPreview html={sample} width={794} height={1123} />
      </div>
    </div>
  );
}
// ── Header extras: own lines, hidden lines, fonts ────────────────────────────
const selectCls = "h-9 w-full rounded-md border border-input bg-white px-2 text-sm text-[#132A20] focus:outline-none focus:ring-2 focus:ring-[#173B2E]/30";

function FontSelect({ value, onChange, empty }: { value?: string | null; onChange: (v: string | null) => void; empty: string }) {
  return (
    <select className={selectCls} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} style={{ fontFamily: LETTER_FONTS.find((f) => f.value === value)?.css }}>
      <option value="">{empty}</option>
      {LETTER_FONTS.map((f) => <option key={f.value} value={f.value} style={{ fontFamily: f.css }}>{f.label}</option>)}
    </select>
  );
}

function ToggleBtn({ on, onClick, label, children }: { on?: boolean | null; onClick: () => void; label: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={!!on}
      className={cx("flex h-9 w-9 items-center justify-center rounded-md border text-sm transition", on ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-input bg-white text-[#132A20]/70 hover:border-[#173B2E]/40")}>
      {children}
    </button>
  );
}

const MAX_LINES = 10;

function HeaderExtras({ value, onChange }: { value: HeaderStyle; onChange: (v: HeaderStyle) => void }) {
  // Load every font once so the dropdowns and the preview show them
  useEffect(() => {
    const id = "letter-fonts";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id; link.rel = "stylesheet"; link.href = googleFontsUrl(LETTER_FONTS.map((f) => f.value));
    document.head.appendChild(link);
  }, []);

  const set = (p: Partial<HeaderStyle>) => onChange({ ...value, ...p });
  const lines = value.lines ?? [];
  const setLine = (i: number, p: Partial<HeaderLine>) => set({ lines: lines.map((l, j) => (j === i ? { ...l, ...p } : l)) });
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= lines.length) return;
    const n = [...lines]; [n[i], n[j]] = [n[j], n[i]]; set({ lines: n });
  };
  const hidden = new Set(value.hide ?? []);
  const toggleHide = (k: (typeof HEADER_PARTS)[number]["value"]) => {
    const n = new Set(hidden); n.has(k) ? n.delete(k) : n.add(k); set({ hide: [...n] });
  };
  const label = (t: string) => <span className="mb-1 block text-sm font-medium text-[#132A20]">{t}</span>;

  return (
    <Panel title="Header — your own lines and fonts" icon={Type}>
      {/* Fonts */}
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block">{label("Company name font")}<FontSelect value={value.name_font} onChange={(name_font) => set({ name_font })} empty="Design's own" /></label>
        <label className="block">{label("Header text font")}<FontSelect value={value.text_font} onChange={(text_font) => set({ text_font })} empty="Design's own" /></label>
        <label className="block">{label("Letter text font")}<FontSelect value={value.body_font} onChange={(body_font) => set({ body_font })} empty="Design's own" /></label>
      </div>

      {/* Company name look */}
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <label className="block">{label("Company name size")}
          <select className={selectCls} value={value.name_size ?? ""} onChange={(e) => set({ name_size: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Design's own</option>
            {[18, 20, 22, 24, 26, 28, 30, 32, 36, 40, 44].map((n) => <option key={n} value={n}>{n} px</option>)}
          </select>
        </label>
        <label className="block">{label("Company name style")}
          <select className={selectCls} value={value.name_style ?? ""} onChange={(e) => set({ name_style: (e.target.value || null) as HeaderStyle["name_style"] })}>
            <option value="">Design's own</option><option value="regular">Regular</option><option value="bold">Bold</option>
            <option value="italic">Italic</option><option value="bold_italic">Bold italic</option>
          </select>
        </label>
        <label className="block">{label("Company name letters")}
          <select className={selectCls} value={value.name_case ?? ""} onChange={(e) => set({ name_case: (e.target.value || null) as HeaderStyle["name_case"] })}>
            <option value="">Design's own</option><option value="as_typed">As typed</option><option value="upper">ALL CAPITALS</option>
          </select>
        </label>
      </div>

      {/* Standard lines */}
      <div className="mt-5">
        {label("Show on the letterhead")}
        <div className="flex flex-wrap gap-1.5">
          {HEADER_PARTS.map((p) => {
            const on = !hidden.has(p.value);
            return (
              <button key={p.value} type="button" onClick={() => toggleHide(p.value)} aria-pressed={on}
                className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition", on ? "border-[#173B2E] bg-[#173B2E] text-[#F2C14E]" : "border-black/10 bg-white text-[#132A20]/45 line-through")}>
                {p.label}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-[#132A20]/50">Tap to hide or show. Empty ones never print anyway.</p>
      </div>

      {/* Own lines */}
      <div className="mt-5">
        {label("Your own lines")}
        {lines.length === 0 && <p className="mb-2 text-xs text-[#132A20]/50">Add anything else you want in the header — a licence no., a second address, a slogan, “An ISO 9001 company”, a line in Manipuri…</p>}
        <div className="space-y-3">
          {lines.map((l, i) => (
            <div key={l.id} className="rounded-xl border border-black/[0.08] bg-[#FAF8F3]/60 p-3">
              <div className="flex gap-2">
                <Input value={l.text} onChange={(e) => setLine(i, { text: e.target.value })} placeholder="e.g. FSSAI Lic. No. 1162xxxxxxxxxx"
                  className="flex-1 bg-white" style={{ fontFamily: LETTER_FONTS.find((f) => f.value === l.font)?.css, fontWeight: l.bold ? 700 : 400, fontStyle: l.italic ? "italic" : "normal", textDecoration: l.underline ? "underline" : "none" }} />
                <Button type="button" size="icon" variant="ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" onClick={() => move(i, 1)} disabled={i === lines.length - 1} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                <Button type="button" size="icon" variant="ghost" className="text-red-600" onClick={() => set({ lines: lines.filter((_, j) => j !== i) })} aria-label="Remove line"><Trash2 className="h-4 w-4" /></Button>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <ToggleBtn on={l.bold} onClick={() => setLine(i, { bold: !l.bold })} label="Bold"><Bold className="h-4 w-4" /></ToggleBtn>
                <ToggleBtn on={l.italic} onClick={() => setLine(i, { italic: !l.italic })} label="Italic"><Italic className="h-4 w-4" /></ToggleBtn>
                <ToggleBtn on={l.underline} onClick={() => setLine(i, { underline: !l.underline })} label="Underline"><Underline className="h-4 w-4" /></ToggleBtn>
                <select className={cx(selectCls, "w-auto")} value={l.size ?? "md"} onChange={(e) => setLine(i, { size: e.target.value as HeaderLine["size"] })} aria-label="Size">
                  <option value="sm">Small</option><option value="md">Normal</option><option value="lg">Large</option><option value="xl">Extra large</option>
                </select>
                <select className={cx(selectCls, "w-auto")} value={l.color ?? "text"} onChange={(e) => setLine(i, { color: e.target.value as HeaderLine["color"] })} aria-label="Colour">
                  <option value="text">Black</option><option value="accent">Your colour</option><option value="muted">Grey</option>
                </select>
                <div className="min-w-[180px] flex-1"><FontSelect value={l.font} onChange={(font) => setLine(i, { font })} empty="Same as header text" /></div>
              </div>
            </div>
          ))}
        </div>
        <Button type="button" variant="outline" className="mt-3" disabled={lines.length >= MAX_LINES} onClick={() => set({ lines: [...lines, newHeaderLine()] })}>
          <Plus className="mr-1.5 h-4 w-4" />Add a line
        </Button>
      </div>
    </Panel>
  );
}