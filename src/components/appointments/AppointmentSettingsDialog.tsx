// 📁 safesight/src/components/appointments/AppointmentSettingsDialog.tsx
// Appointments → Booking settings (owner & admins): online booking, hours, days off, who and where.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import HoursEditor, { hoursProblem } from "@/components/appointments/HoursEditor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCompany } from "@/hooks/useCompany";
import { DOCTORS_KEY, useDoctors } from "@/hooks/useDoctors";
import { toast } from "@/hooks/use-toast";
import { appointmentErrorText, dayLabel, saveAppointmentSettings, todayIST, type AppointmentSettings, type Hours } from "@/lib/appointmentData";
import { saveDoctor } from "@/lib/doctorData";

const LEAD = [[0, "No notice"], [60, "1 hour"], [180, "3 hours"], [720, "12 hours"], [1440, "1 day"], [2880, "2 days"]] as const;
const LENGTHS = [10, 15, 20, 30, 45, 60, 90, 120];
const AHEAD = [7, 14, 30, 60, 90];
const withCurrent = (list: number[], v: number) => [...new Set([...list, v])].sort((a, b) => a - b);

const Row = ({ title, sub, checked, onChange }: { title: string; sub: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="flex items-center justify-between gap-4 py-2">
    <span><span className="block text-sm font-medium text-[#132A20]">{title}</span><span className="block text-xs text-[#132A20]/60">{sub}</span></span>
    <Switch checked={checked} onCheckedChange={onChange} aria-label={title} />
  </label>
);
const NumSelect = ({ id, label, value, options, onChange }: { id: string; label: string; value: number; options: { v: number; t: string }[]; onChange: (v: number) => void }) => (
  <div><Label htmlFor={id}>{label}</Label>
    <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger id={id} className="mt-1 h-11 rounded-xl bg-white"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.v} value={String(o.v)}>{o.t}</SelectItem>)}</SelectContent>
    </Select></div>
);

/** Mount it only while it's open, so it always starts from the saved settings */
const AppointmentSettingsDialog = ({ settings, onClose }: { settings: AppointmentSettings; onClose: () => void }) => {
  const qc = useQueryClient();
  const { locations } = useCompany();
  const { data: doctors = [] } = useDoctors();
  const [s, setS] = useState(settings);
  const [services, setServices] = useState(settings.services.join("\n"));
  const [dayOff, setDayOff] = useState("");
  const [docs, setDocs] = useState<Record<string, { on: boolean; hours: Hours | null }>>({});
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<AppointmentSettings>) => setS((x) => ({ ...x, ...p }));
  const docOf = (d: (typeof doctors)[number]) => docs[d.id] ?? { on: d.takes_appointments, hours: d.appointment_hours as unknown as Hours | null };
  const open = locations.filter((l) => l.is_active);
  const picked = (id: string) => !s.location_ids.length || s.location_ids.includes(id);
  const togglePlace = (id: string) => {
    const now = open.filter((l) => picked(l.id)).map((l) => l.id);
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    if (next.length) set({ location_ids: next.length === open.length ? [] : next });
  };

  const save = async () => {
    const bad = hoursProblem(s.hours) ?? doctors.map((d) => { const v = docOf(d); const p = v.on && v.hours && hoursProblem(v.hours); return p ? `${d.name}, ${p}` : null; }).find(Boolean);
    if (bad) { toast({ title: "Check the times", description: bad, variant: "destructive" }); return; }
    setBusy(true);
    try {
      for (const d of doctors) {
        const v = docs[d.id];
        if (v) await saveDoctor(d.id, { name: d.name, takes_appointments: v.on, appointment_hours: v.hours as never });
      }
      await saveAppointmentSettings({
        enabled: s.enabled, auto_confirm: s.auto_confirm, slot_minutes: s.slot_minutes, per_slot: s.per_slot, lead_minutes: s.lead_minutes, days_ahead: s.days_ahead,
        hours: s.hours as never, closed_dates: s.closed_dates.filter((d) => d >= todayIST()), location_ids: s.location_ids, note: s.note?.trim() || null,
        services: [...new Set(services.split("\n").map((x) => x.trim().slice(0, 120)).filter(Boolean))],
      });
      await Promise.all([qc.invalidateQueries({ queryKey: ["appointment-settings"] }), qc.invalidateQueries({ queryKey: DOCTORS_KEY })]);
      toast({ title: "Booking settings saved" });
      onClose();
    } catch (e) { toast({ title: "Couldn't save", description: appointmentErrorText(e), variant: "destructive" }); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] max-w-2xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader><DialogTitle>Booking settings</DialogTitle><DialogDescription>These rules apply to the public booking page. Staff can still book any time.</DialogDescription></DialogHeader>
        <div className="min-w-0 space-y-6">
          <div className="divide-y divide-black/[0.06]">
            <Row title="Take bookings online" sub="Anyone with the link can book. Turn off to close the page." checked={s.enabled} onChange={(v) => set({ enabled: v })} />
            <Row title="Confirm automatically" sub="Off: each booking waits until staff confirm it." checked={s.auto_confirm} onChange={(v) => set({ auto_confirm: v })} />
          </div>

          <section><h3 className="mb-2 text-sm font-semibold text-[#132A20]">Opening times</h3>
            <HoursEditor value={s.hours} onChange={(hours) => set({ hours })} /></section>

          <section>
            <h3 className="mb-2 text-sm font-semibold text-[#132A20]">Days off</h3>
            <div className="flex gap-2">
              <Input type="date" aria-label="Day off" min={todayIST()} value={dayOff} onChange={(e) => setDayOff(e.target.value)} className="h-11 max-w-[200px] rounded-xl bg-white" />
              <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={!dayOff} onClick={() => { set({ closed_dates: [...new Set([...s.closed_dates, dayOff])].sort() }); setDayOff(""); }}>Add</Button>
            </div>
            {s.closed_dates.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{s.closed_dates.map((d) => (
              <span key={d} className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] py-1 pl-3 pr-1 text-sm text-[#132A20]">{dayLabel(d)}
                <button type="button" aria-label={`Remove ${dayLabel(d)}`} onClick={() => set({ closed_dates: s.closed_dates.filter((x) => x !== d) })} className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/10"><X className="h-3.5 w-3.5" /></button></span>
            ))}</div>}
          </section>

          <section className="grid gap-4 sm:grid-cols-2">
            <NumSelect id="ap-len" label="Length of a visit" value={s.slot_minutes} onChange={(v) => set({ slot_minutes: v })} options={withCurrent(LENGTHS, s.slot_minutes).map((v) => ({ v, t: `${v} minutes` }))} />
            <div><Label htmlFor="ap-cap">People at once when no doctor is chosen</Label>
              <Input id="ap-cap" type="number" inputMode="numeric" min={1} max={50} value={s.per_slot} onChange={(e) => set({ per_slot: Math.min(50, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} className="mt-1 h-11 rounded-xl bg-white" /></div>
            <NumSelect id="ap-lead" label="Shortest notice" value={s.lead_minutes} onChange={(v) => set({ lead_minutes: v })}
              options={withCurrent(LEAD.map((x) => x[0]), s.lead_minutes).map((v) => ({ v, t: LEAD.find((x) => x[0] === v)?.[1] ?? `${v} minutes` }))} />
            <NumSelect id="ap-ahead" label="How far ahead people can book" value={s.days_ahead} onChange={(v) => set({ days_ahead: v })} options={withCurrent(AHEAD, s.days_ahead).map((v) => ({ v, t: `${v} days` }))} />
          </section>

          {open.length > 1 && (
            <section><h3 className="mb-2 text-sm font-semibold text-[#132A20]">Locations people can book</h3>
              <div className="grid gap-1 sm:grid-cols-2">{open.map((l) => (
                <label key={l.id} className="flex min-h-[40px] items-center gap-2.5 text-sm text-[#132A20]"><Checkbox checked={picked(l.id)} onCheckedChange={() => togglePlace(l.id)} />{l.name}</label>
              ))}</div></section>
          )}

          <section>
            <h3 className="text-sm font-semibold text-[#132A20]">Doctors people can book</h3>
            <p className="mb-2 text-xs text-[#132A20]/60">{doctors.length ? "People can choose any ticked doctor on the public page. Each doctor has their own schedule and is never booked twice at the same time." : "Add doctors in Company settings first. Without any, people just book a time."}</p>
            <ul className="space-y-2">{doctors.filter((d) => d.is_active).map((d) => {
              const v = docOf(d);
              const put = (p: Partial<typeof v>) => setDocs((x) => ({ ...x, [d.id]: { ...v, ...p } }));
              return (
                <li key={d.id} className="rounded-xl border border-black/10 bg-white p-3">
                  <label className="flex min-h-[28px] items-center gap-2.5 text-sm font-medium text-[#132A20]"><Checkbox checked={v.on} onCheckedChange={(c) => put({ on: !!c })} />{d.name}</label>
                  {v.on && (
                    <div className="mt-2 pl-[26px]">
                      <label className="flex min-h-[36px] items-center gap-2.5 text-sm text-[#132A20]/75"><Checkbox checked={!!v.hours} onCheckedChange={(c) => put({ hours: c ? s.hours : null })} />Has their own days and times</label>
                    </div>
                  )}
                  {v.on && v.hours && <div className="mt-2"><HoursEditor value={v.hours} onChange={(hours) => put({ hours })} /></div>}
                </li>
              );
            })}</ul>
          </section>

          <section className="space-y-4">
            <div><Label htmlFor="ap-serv">What the visit can be for (one per line)</Label>
              <Textarea id="ap-serv" rows={3} value={services} onChange={(e) => setServices(e.target.value)} className="mt-1 rounded-xl bg-white" />
              <p className="mt-1 text-xs text-[#132A20]/60">People choose one of these when booking. Leave it empty to skip the question.</p></div>
            <div><Label htmlFor="ap-note">Message on the booking page (optional)</Label>
              <Textarea id="ap-note" rows={2} maxLength={1000} value={s.note ?? ""} onChange={(e) => set({ note: e.target.value })} className="mt-1 rounded-xl bg-white" /></div>
          </section>

          <div className="flex justify-end gap-2">
            <Button variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button className="h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]" disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save settings</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default AppointmentSettingsDialog;