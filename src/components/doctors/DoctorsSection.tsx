// 📁 safesight/src/components/doctors/DoctorsSection.tsx
// Company settings → Doctors: add, edit, hide or delete reference doctors, and link a doctor to
// their own login so they can open their dashboard.
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BarChart3, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { DOCTORS_KEY, useDoctors } from "@/hooks/useDoctors";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { countDoctorInvoices, deleteDoctor, doctorErrorText, saveDoctor, type Doctor } from "@/lib/doctorData";

const NO_LOGIN = "__none__";
const FIELDS = ["name", "specialization", "clinic", "phone", "email", "registration_no", "notes"] as const;
type Form = Record<(typeof FIELDS)[number], string> & { user_id: string };
const toForm = (d?: Doctor): Form => ({
  ...(Object.fromEntries(FIELDS.map((k) => [k, d?.[k] ?? ""])) as Omit<Form, "user_id">), user_id: d?.user_id ?? NO_LOGIN,
});
const inputCls = "mt-1 h-11 rounded-xl bg-white";
const primary = "h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]";
const Field = ({ id, label, wide, children }: { id: string; label: string; wide?: boolean; children: ReactNode }) => (
  <div className={wide ? "sm:col-span-2" : ""}><Label htmlFor={id}>{label}</Label>{children}</div>
);

const DoctorsSection = () => {
  const qc = useQueryClient();
  const { data, isLoading, error } = useDoctors();
  const doctors = data ?? [];
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Doctor | "new" | null>(null);
  const [f, setF] = useState<Form>(toForm());
  const [bookable, setBookable] = useState(true);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<{ doctor: Doctor; count: number } | null>(null);

  const logins = useQuery({
    queryKey: ["doctor-logins"], enabled: editing !== null,
    queryFn: async () => {
      const { data: rows, error: e } = await supabase.from("app_users").select("id, email, full_name, status").eq("role", "custom").neq("status", "disabled").order("email");
      if (e) throw e;
      return rows ?? [];
    },
  });

  const reload = () => Promise.all([qc.invalidateQueries({ queryKey: DOCTORS_KEY }), qc.invalidateQueries({ queryKey: ["my-doctor"] })]);
  const open = (d: Doctor | "new") => { setF(toForm(d === "new" ? undefined : d)); setBookable(d === "new" ? true : d.takes_appointments ?? true); setEditing(d); };
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const fail = (title: string, e: unknown) => toast({ title, description: doctorErrorText(e), variant: "destructive" });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return;
    setBusy(true);
    try {
      const opt = (v: string) => v.trim() || null;
      await saveDoctor(editing === "new" ? null : editing!.id, {
        name: f.name.trim(), specialization: opt(f.specialization), clinic: opt(f.clinic), phone: opt(f.phone), email: opt(f.email),
        registration_no: opt(f.registration_no), notes: opt(f.notes), user_id: f.user_id === NO_LOGIN ? null : f.user_id,
        takes_appointments: bookable,
      });
      toast({ title: editing === "new" ? "Doctor added" : "Doctor saved" });
      setEditing(null);
      await reload();
    } catch (err) { fail("Couldn't save", err); }
    setBusy(false);
  };

  const toggle = async (d: Doctor, on: boolean) => {
    try { await saveDoctor(d.id, { name: d.name, is_active: on }); await reload(); } catch (err) { fail("Couldn't change", err); }
  };
  const askRemove = async (d: Doctor) => {
    try { setRemoving({ doctor: d, count: await countDoctorInvoices(d.id) }); } catch (err) { fail("Couldn't check this doctor's invoices", err); }
  };
  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try { await deleteDoctor(removing.doctor.id); toast({ title: "Doctor deleted" }); setRemoving(null); await reload(); } catch (err) { fail("Couldn't delete", err); }
    setBusy(false);
  };

  if (error) return <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{doctorErrorText(error)}</p>;

  const s = q.trim().toLowerCase();
  const shown = s ? doctors.filter((d) => [d.name, d.clinic, d.specialization, d.phone].some((v) => (v ?? "").toLowerCase().includes(s))) : doctors;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        {doctors.length > 5 && (
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search doctors" aria-label="Search doctors" className="h-11 rounded-xl bg-white pl-9" />
          </div>
        )}
        <Button className={primary} onClick={() => open("new")}><Plus className="mr-1.5 h-4 w-4" />Add doctor</Button>
      </div>

      {isLoading ? <div className="h-16 animate-pulse rounded-xl bg-black/[0.04]" />
        : !shown.length ? <p className="py-3 text-sm text-[#132A20]/55">{doctors.length ? "No doctor matches." : "No doctors yet. Add one to choose them on invoices."}</p>
        : (
          <ul className="max-h-[480px] divide-y divide-black/[0.06] overflow-y-auto rounded-xl border border-black/10">
            {shown.map((d) => (
              <li key={d.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm font-semibold ${d.is_active ? "text-[#132A20]" : "text-[#132A20]/45"}`}>{d.name}
                    {d.user_id && <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Has login</span>}</p>
                  <p className="truncate text-xs text-[#132A20]/60">{[d.specialization, d.clinic, d.phone].filter(Boolean).join(" · ") || "No other details"}</p>
                </div>
                <div className="flex items-center gap-1">
                  <label className="mr-1 flex items-center gap-2 text-xs text-[#132A20]/70">Active
                    <Switch checked={d.is_active} onCheckedChange={(v) => void toggle(d, v)} aria-label={`${d.name} can be chosen on invoices and bookings`} /></label>
                  <Button asChild variant="ghost" size="icon" className="h-9 w-9"><Link to={`/doctors/${d.id}`} aria-label={`${d.name}: dashboard`}><BarChart3 className="h-4 w-4" /></Link></Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Edit ${d.name}`} onClick={() => open(d)}><Pencil className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="icon" className="h-9 w-9 text-red-600 hover:bg-red-50" aria-label={`Delete ${d.name}`} onClick={() => void askRemove(d)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </li>
            ))}
          </ul>
        )}

      <Dialog open={editing !== null} onOpenChange={(o) => { if (!o && !busy) setEditing(null); }}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add doctor" : "Edit doctor"}</DialogTitle>
            <DialogDescription>The name is printed on invoices exactly as you type it. Only the name is required.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <Field id="doc-name" label="Name" wide><Input id="doc-name" required maxLength={120} value={f.name} onChange={set("name")} placeholder="Dr. Full Name" className={inputCls} /></Field>
            <Field id="doc-spec" label="Specialization"><Input id="doc-spec" value={f.specialization} onChange={set("specialization")} placeholder="Ophthalmologist" className={inputCls} /></Field>
            <Field id="doc-clinic" label="Clinic / hospital"><Input id="doc-clinic" value={f.clinic} onChange={set("clinic")} className={inputCls} /></Field>
            <Field id="doc-phone" label="Phone"><Input id="doc-phone" type="tel" value={f.phone} onChange={set("phone")} className={inputCls} /></Field>
            <Field id="doc-email" label="Email"><Input id="doc-email" type="email" value={f.email} onChange={set("email")} className={inputCls} /></Field>
            <Field id="doc-reg" label="Registration no."><Input id="doc-reg" value={f.registration_no} onChange={set("registration_no")} className={inputCls} /></Field>
            <Field id="doc-login" label="Their login">
              <Select value={f.user_id} onValueChange={(v) => setF((x) => ({ ...x, user_id: v }))}>
                <SelectTrigger id="doc-login" className={inputCls}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_LOGIN}>No login</SelectItem>
                  {(logins.data ?? []).map((u) => (
                    <SelectItem key={u.id} value={u.id} disabled={doctors.some((d) => d.user_id === u.id && (editing === "new" || d.id !== editing?.id))}>
                      {u.full_name ? `${u.full_name} (${u.email})` : u.email}{u.status === "pending" ? " · waiting for approval" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <p className="-mt-2 text-xs text-[#132A20]/55 sm:col-span-2">
              With a login, the doctor can see their own dashboard: names, invoice numbers and amounts of the people they referred. Ask them to
              sign up in the app, approve them in Team access as Custom with nothing ticked, then choose them here.
            </p>
            <label className="flex items-center gap-3 sm:col-span-2"><Switch checked={bookable} onCheckedChange={setBookable} />
              <span><span className="block text-sm font-medium text-[#132A20]">People can choose this doctor when booking</span><span className="block text-xs text-[#132A20]/60">Set their own days and times in Appointments → Booking settings.</span></span></label>
            <Field id="doc-notes" label="Notes" wide><Textarea id="doc-notes" rows={2} value={f.notes} onChange={set("notes")} className="mt-1 rounded-xl bg-white" /></Field>
            <div className="flex justify-end gap-2 sm:col-span-2">
              <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" className={primary} disabled={busy}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editing === "new" ? "Add doctor" : "Save"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(o) => { if (!o && !busy) setRemoving(null); }}>
        <AlertDialogContent className="w-[calc(100%-1.5rem)] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {removing?.doctor.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {removing?.count
                ? `${removing.count} invoice${removing.count === 1 ? " names" : "s name"} this doctor. The name stays on ${removing.count === 1 ? "it" : "them"}, but the dashboard is lost for good. To keep it, turn off “Active” instead.`
                : "No invoice names this doctor. This can't be undone."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete doctor"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default DoctorsSection;