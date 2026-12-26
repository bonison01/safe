// 📁 safesight/src/pages/BusinessSettings.tsx
// Company settings (owner & admins): Safesight's details, logo / seal / signature,
// bank accounts, locations, reference doctors, and app-wide switches.
// Invoice design lives in Invoice template (/invoice-template).
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CreditCard, Landmark, Loader2, MapPin, Plus, Star, Stethoscope, ToggleRight, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import DoctorsSection from "@/components/doctors/DoctorsSection";
import ImageField from "@/components/ImageField";
import { toast } from "@/hooks/use-toast";
import { useCompany, type CompanySettings } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";
import type { Tables, TablesUpdate } from "@/integrations/supabase/types";
import { INDIAN_STATES } from "@/lib/indianStates";

type Bank = Tables<"bank_accounts">;
const card = "rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-6";
const inputCls = "mt-1 h-11 rounded-xl bg-white";
const primary = "h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]";

const Section = ({ id, icon: Icon, title, sub, children }: { id: string; icon: typeof Building2; title: string; sub?: string; children: ReactNode }) => (
  <section id={id} className={card}>
    <h2 className="flex items-center gap-2 font-semibold text-[#132A20]"><Icon className="h-4 w-4 text-[#173B2E]" />{title}</h2>
    {sub && <p className="mt-0.5 text-sm text-[#132A20]/55">{sub}</p>}
    <div className="mt-4">{children}</div>
  </section>
);

const Field = ({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) => (
  <div className={wide ? "sm:col-span-2" : ""}><Label className="text-[#132A20]">{label}</Label>{children}</div>
);

// ── Profile ─────────────────────────────────────────────────────────────────
const PROFILE_KEYS = ["name", "legal_name", "tagline", "gstin", "pan", "state", "address", "phone", "email", "website"] as const;
type ProfileForm = Record<(typeof PROFILE_KEYS)[number], string>;

const ProfileSection = ({ company, save }: { company: CompanySettings; save: (p: TablesUpdate<"company_settings">) => Promise<void> }) => {
  const [f, setF] = useState<ProfileForm>(() => Object.fromEntries(PROFILE_KEYS.map((k) => [k, (company[k] as string | null) ?? ""])) as ProfileForm);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ProfileForm) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const gstin = f.gstin.trim().toUpperCase();
    if (gstin && !/^[0-9]{2}[A-Z0-9]{13}$/.test(gstin)) return toast({ title: "GSTIN doesn't look right", description: "It should be 15 characters, starting with the 2-digit state code.", variant: "destructive" });
    setBusy(true);
    try {
      await save({
        name: f.name.trim() || "Safesight",
        ...Object.fromEntries(PROFILE_KEYS.filter((k) => k !== "name").map((k) => [k, f[k].trim() || null])),
        gstin: gstin || null,
      });
      toast({ title: "Company details saved" });
    } catch (err: any) {
      toast({ title: "Couldn't save", description: err.message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <Field label="Company name"><Input required value={f.name} onChange={set("name")} className={inputCls} /></Field>
      <Field label="Legal name (on invoices)"><Input value={f.legal_name} onChange={set("legal_name")} className={inputCls} /></Field>
      <Field label="Tagline" wide><Input value={f.tagline} onChange={set("tagline")} placeholder="Shown under the name on letters and posters" className={inputCls} /></Field>
      <Field label="GSTIN"><Input value={f.gstin} onChange={set("gstin")} maxLength={15} className={`${inputCls} uppercase`} /></Field>
      <Field label="PAN"><Input value={f.pan} onChange={set("pan")} maxLength={10} className={`${inputCls} uppercase`} /></Field>
      <Field label="State">
        <Select value={f.state || undefined} onValueChange={(v) => setF({ ...f, state: v })}>
          <SelectTrigger className={inputCls}><SelectValue placeholder="Choose state" /></SelectTrigger>
          <SelectContent>{INDIAN_STATES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
      <Field label="Phone"><Input type="tel" value={f.phone} onChange={set("phone")} className={inputCls} /></Field>
      <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} className={inputCls} /></Field>
      <Field label="Website"><Input value={f.website} onChange={set("website")} placeholder="https://" className={inputCls} /></Field>
      <Field label="Address" wide><Textarea value={f.address} onChange={set("address")} rows={3} className="mt-1 rounded-xl bg-white" /></Field>
      <div className="sm:col-span-2"><Button type="submit" disabled={busy} className={primary}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save details</Button></div>
    </form>
  );
};

// ── Bank accounts ───────────────────────────────────────────────────────────
const emptyBank = { label: "Main account", account_holder: "", bank_name: "", account_number: "", ifsc_code: "", branch: "", upi_id: "" };

const BankSection = () => {
  const qc = useQueryClient();
  const banks = useQuery({
    queryKey: ["bank_accounts"],
    queryFn: async () => {
      const { data, error } = await supabase.from("bank_accounts").select("*").order("is_default", { ascending: false }).order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });
  const [form, setForm] = useState<typeof emptyBank | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => qc.invalidateQueries({ queryKey: ["bank_accounts"] });

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const ifsc = form.ifsc_code.trim().toUpperCase();
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return toast({ title: "IFSC doesn't look right", description: "11 characters, like SBIN0001234.", variant: "destructive" });
    setBusy(true);
    const { error } = await supabase.from("bank_accounts").insert({
      label: form.label.trim() || "Account", account_holder: form.account_holder.trim() || null, bank_name: form.bank_name.trim() || null,
      account_number: form.account_number.replace(/\s/g, "") || null, ifsc_code: ifsc || null, branch: form.branch.trim() || null,
      upi_id: form.upi_id.trim() || null, is_default: (banks.data ?? []).length === 0,
    });
    setBusy(false);
    if (error) return toast({ title: "Couldn't add", description: error.message, variant: "destructive" });
    setForm(null); void reload();
  };

  const makeDefault = async (b: Bank) => {
    await supabase.from("bank_accounts").update({ is_default: false }).eq("is_default", true);
    const { error } = await supabase.from("bank_accounts").update({ is_default: true }).eq("id", b.id);
    if (error) toast({ title: "Couldn't change", description: error.message, variant: "destructive" });
    void reload();
  };
  const toggleShow = async (b: Bank, v: boolean) => {
    const { error } = await supabase.from("bank_accounts").update({ show_on_invoice: v }).eq("id", b.id);
    if (error) toast({ title: "Couldn't change", description: error.message, variant: "destructive" });
    void reload();
  };
  const remove = async (b: Bank) => {
    if (!window.confirm(`Remove ${b.label}?`)) return;
    const { error } = await supabase.from("bank_accounts").delete().eq("id", b.id);
    if (error) toast({ title: "Couldn't remove", description: error.message, variant: "destructive" });
    void reload();
  };

  const mask = (n: string | null) => (n ? `•••• ${n.slice(-4)}` : "—");
  return (
    <div className="space-y-3">
      {(banks.data ?? []).map((b) => (
        <div key={b.id} className="flex flex-col gap-3 rounded-xl border border-black/10 p-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-semibold text-[#132A20]">{b.label}
              {b.is_default && <span className="rounded-full bg-[#F2C14E]/40 px-2 py-0.5 text-[11px] font-semibold">Default</span>}</p>
            <p className="text-xs text-[#132A20]/60">{[b.bank_name, mask(b.account_number), b.ifsc_code, b.upi_id && `UPI ${b.upi_id}`].filter(Boolean).join(" · ")}</p>
          </div>
          <label className="flex items-center gap-2 text-xs text-[#132A20]/70">On invoices <Switch checked={b.show_on_invoice} onCheckedChange={(v) => void toggleShow(b, v)} /></label>
          <div className="flex gap-1">
            {!b.is_default && <Button variant="ghost" size="sm" className="h-9" onClick={() => void makeDefault(b)}><Star className="mr-1 h-4 w-4" />Default</Button>}
            <Button variant="ghost" size="icon" className="h-9 w-9 text-red-600 hover:bg-red-50" aria-label={`Remove ${b.label}`} onClick={() => void remove(b)}><Trash2 className="h-4 w-4" /></Button>
          </div>
        </div>
      ))}
      {(banks.data ?? []).length === 0 && !form && <p className="text-sm text-[#132A20]/55">No bank account yet.</p>}
      {form ? (
        <form onSubmit={add} className="grid gap-3 rounded-xl border border-black/10 bg-[#FAF8F3] p-4 sm:grid-cols-2">
          <Field label="Name for this account"><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} className={inputCls} /></Field>
          <Field label="Account holder"><Input value={form.account_holder} onChange={(e) => setForm({ ...form, account_holder: e.target.value })} className={inputCls} /></Field>
          <Field label="Bank"><Input value={form.bank_name} onChange={(e) => setForm({ ...form, bank_name: e.target.value })} className={inputCls} /></Field>
          <Field label="Branch"><Input value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} className={inputCls} /></Field>
          <Field label="Account number"><Input inputMode="numeric" value={form.account_number} onChange={(e) => setForm({ ...form, account_number: e.target.value })} className={inputCls} /></Field>
          <Field label="IFSC"><Input value={form.ifsc_code} maxLength={11} onChange={(e) => setForm({ ...form, ifsc_code: e.target.value })} className={`${inputCls} uppercase`} /></Field>
          <Field label="UPI ID" wide><Input value={form.upi_id} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} placeholder="name@bank" className={inputCls} /></Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy} className={primary}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add account</Button>
            <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button variant="outline" className="h-10 rounded-xl" onClick={() => setForm(emptyBank)}><Plus className="mr-1.5 h-4 w-4" />Add bank account</Button>
      )}
      <p className="text-xs text-[#132A20]/50">Only the owner and admins can see these. Invoices show the default account that has "On invoices" switched on.</p>
    </div>
  );
};

// ── Locations ───────────────────────────────────────────────────────────────
const LocationsSection = () => {
  const { locations, refresh } = useCompany();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.from("locations").insert({ name: name.trim(), is_default: locations.length === 0, sort_order: locations.length });
    setBusy(false);
    if (error) return toast({ title: "Couldn't add", description: /duplicate/i.test(error.message) ? "That name is already used." : error.message, variant: "destructive" });
    setName(""); void refresh();
  };
  const update = async (id: string, patch: TablesUpdate<"locations">) => {
    const { error } = await supabase.from("locations").update(patch).eq("id", id);
    if (error) toast({ title: "Couldn't change", description: error.message, variant: "destructive" });
    void refresh();
  };
  const makeDefault = async (id: string) => {
    await supabase.from("locations").update({ is_default: false }).eq("is_default", true);
    await update(id, { is_default: true, is_active: true });
  };
  const rename = async (id: string, current: string) => {
    const next = window.prompt("New name", current)?.trim();
    if (next && next !== current) await update(id, { name: next });
  };

  return (
    <div className="space-y-3">
      <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/10">
        {locations.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-2 px-3 py-2.5">
            <MapPin className="h-4 w-4 text-[#173B2E]/60" />
            <button type="button" onClick={() => void rename(l.id, l.name)} className={`min-w-0 flex-1 truncate text-left text-sm font-medium hover:underline ${l.is_active ? "text-[#132A20]" : "text-[#132A20]/40 line-through"}`}>{l.name}</button>
            {l.is_default
              ? <span className="rounded-full bg-[#F2C14E]/40 px-2 py-0.5 text-[11px] font-semibold">Default</span>
              : <Button variant="ghost" size="sm" className="h-8" onClick={() => void makeDefault(l.id)}>Make default</Button>}
            <label className="flex items-center gap-2 text-xs text-[#132A20]/70">Open
              <Switch checked={l.is_active} disabled={l.is_default} onCheckedChange={(v) => void update(l.id, { is_active: v })} /></label>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New location, e.g. Imphal store" className="h-11 rounded-xl bg-white" />
        <Button type="submit" disabled={busy || !name.trim()} variant="outline" className="h-11 rounded-xl"><Plus className="mr-1.5 h-4 w-4" />Add</Button>
      </form>
      <p className="text-xs text-[#132A20]/50">Stock is kept per location. Closing a location hides it everywhere but keeps its history. Tap a name to rename it.</p>
    </div>
  );
};

// ── Page ────────────────────────────────────────────────────────────────────
const BusinessSettings = () => {
  const { company, refresh, loading, failed } = useCompany();

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth" }), 200);
  }, []);

  if (!company && !loading) {
    return (
      <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 text-center text-sm text-[#132A20]/65">
        <p>{failed ? "Couldn't load the company settings. Check your internet connection." : "Company settings are missing from the database. Run 01_schema.sql in Supabase, then try again."}</p>
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => void refresh()}>Try again</Button>
      </div>
    );
  }
  if (!company) return <div className="flex min-h-[50vh] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-[#173B2E]/50" /></div>;

  const save = async (patch: TablesUpdate<"company_settings">) => {
    const { error } = await supabase.from("company_settings").update(patch).eq("id", true);
    if (error) throw error;
    await refresh();
  };
  const saveQuiet = async (patch: TablesUpdate<"company_settings">) => {
    try { await save(patch); } catch (e: any) { toast({ title: "Couldn't save", description: e.message, variant: "destructive" }); }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6 sm:py-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">Company settings</h1>
        <p className="mt-1 text-sm text-[#132A20]/60">These details appear on invoices, letters, ID cards, job posters and the store page.</p>
      </div>

      <Section id="profile" icon={Building2} title="Company details">
        <ProfileSection company={company} save={save} />
      </Section>

      <Section id="branding" icon={CreditCard} title="Logo, seal & signature">
        <div className="grid gap-5 sm:grid-cols-2">
          <ImageField label="Logo" hint="Navbar, invoices, letters" value={company.logo_url} folder="company" name="logo" shape="wide"
            onChange={(url) => save({ logo_url: url })} />
          <ImageField label="Seal / stamp" hint="On invoices and letters" value={company.seal_url} folder="company" name="seal"
            onChange={(url) => save({ seal_url: url })} />
          <ImageField label="Authorised signature" hint="Transparent PNG works best" value={company.signature_url} folder="signatures" name="company"
            shape="wide" onChange={(url) => save({ signature_url: url })} />
        </div>
      </Section>

      <Section id="bank" icon={Landmark} title="Bank & UPI">
        <BankSection />
      </Section>

      <Section id="locations" icon={MapPin} title="Locations" sub="Stores, warehouses or branches">
        <LocationsSection />
      </Section>

      <Section id="doctors" icon={Stethoscope} title="Doctors" sub="Reference doctors you can choose on an invoice">
        <DoctorsSection />
      </Section>

      <Section id="switches" icon={ToggleRight} title="App settings">
        <div className="space-y-4">
          <label className="flex items-center justify-between gap-4">
            <span className="text-sm text-[#132A20]">Take attendance
              <span className="block text-xs text-[#132A20]/50">Staff punch in with photo and location. Turn off to stop it for everyone.</span></span>
            <Switch checked={company.attendance_enabled} onCheckedChange={(v) => void saveQuiet({ attendance_enabled: v })} />
          </label>
          <label className="flex items-center justify-between gap-4">
            <span className="text-sm text-[#132A20]">Public store page
              <span className="block text-xs text-[#132A20]/50">Anyone with the link can see products marked "Show in store" at /store.</span></span>
            <Switch checked={company.public_store_enabled} onCheckedChange={(v) => void saveQuiet({ public_store_enabled: v })} />
          </label>
        </div>
      </Section>
    </div>
  );
};

export default BusinessSettings;