// 📁 safesight/src/components/dashboard/EventDialog.tsx
// Add, change or delete an event. Mount it only while it's open.
import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCompany } from "@/hooks/useCompany";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { toast } from "@/hooks/use-toast";
import { appointmentErrorText } from "@/lib/appointmentData";
import { EVENT_KINDS, countClashes, deleteEvent, saveEvent, type CompanyEvent, type EventInput } from "@/lib/eventData";

const ANY = "__any__";
const cls = "mt-1 h-11 rounded-xl bg-white";

const EventDialog = ({ event: e, day, onClose }: { event: CompanyEvent | null; day: string; onClose: () => void }) => {
  const qc = useQueryClient();
  const { me, isAdmin } = useMe();
  const { locations } = useCompany();
  const { data: doctors = [] } = useDoctors();
  const mine = me?.allowed_location_ids ?? [];
  const places = locations.filter((l) => (l.is_active || l.id === e?.location_id) && (isAdmin || !mine.length || mine.includes(l.id)));
  const [f, setF] = useState({
    title: e?.title ?? "", kind: e?.kind ?? "event", day: e?.day ?? day, end_day: e?.end_day ?? day, allDay: !e?.start_time,
    start: e?.start_time?.slice(0, 5) ?? "10:00", end: e?.end_time?.slice(0, 5) ?? "11:00",
    doctor: e?.doctor_id ?? ANY, location: e?.location_id ?? ANY, closes: e?.closes_bookings ?? false, notes: e?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const put = (p: Partial<typeof f>) => { setProblem(null); setF((x) => ({ ...x, ...p })); };
  const reload = () => Promise.all(["events", "appointment-staff-slots"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  // Holidays and leave normally stop bookings; still a switch
  const setKind = (kind: string) => put({ kind, closes: kind === "holiday" || kind === "leave" });

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (f.end_day < f.day) { setProblem("The last day can't be before the first day."); return; }
    if (!f.allDay && (!f.start || !f.end || f.start >= f.end)) { setProblem("The end time must be after the start time."); return; }
    if (f.kind === "leave" && f.doctor === ANY) { setProblem("Choose which doctor is on leave."); return; }
    const row: EventInput = {
      title: f.title.trim(), kind: f.kind, day: f.day, end_day: f.end_day, start_time: f.allDay ? null : f.start, end_time: f.allDay ? null : f.end,
      doctor_id: f.doctor === ANY ? null : f.doctor, location_id: f.location === ANY ? null : f.location, closes_bookings: f.closes, notes: f.notes.trim() || null,
    };
    setBusy(true);
    try {
      await saveEvent(e?.id ?? null, row);
      const n = row.closes_bookings ? await countClashes(row).catch(() => 0) : 0;
      toast({ title: e ? "Event saved" : "Event added", description: n ? `${n} appointment${n === 1 ? " is" : "s are"} already booked in this time. Move or cancel ${n === 1 ? "it" : "them"} in Appointments.` : undefined });
      await reload(); onClose();
    } catch (err) { setProblem(appointmentErrorText(err)); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await deleteEvent(e!.id); toast({ title: "Event deleted" }); await reload(); onClose(); }
    catch (err) { setProblem(appointmentErrorText(err)); setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader><DialogTitle>{e ? "Change event" : "Add event"}</DialogTitle><DialogDescription>Everyone in the team sees events on Home.</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="ev-title">Name</Label><Input id="ev-title" required maxLength={150} value={f.title} onChange={(x) => put({ title: x.target.value })} className={cls} /></div>
          <div><Label htmlFor="ev-kind">Type</Label>
            <Select value={f.kind} onValueChange={setKind}><SelectTrigger id="ev-kind" className={cls}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(EVENT_KINDS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="ev-doc">Doctor</Label>
            <Select value={f.doctor} onValueChange={(v) => put({ doctor: v })}><SelectTrigger id="ev-doc" className={cls}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ANY}>Everyone</SelectItem>{doctors.map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="ev-day">First day</Label><Input id="ev-day" type="date" required value={f.day} onChange={(x) => put({ day: x.target.value, end_day: f.end_day === f.day || f.end_day < x.target.value ? x.target.value : f.end_day })} className={cls} /></div>
          <div><Label htmlFor="ev-end">Last day</Label><Input id="ev-end" type="date" required min={f.day} value={f.end_day} onChange={(x) => put({ end_day: x.target.value })} className={cls} /></div>
          <label className="flex min-h-[40px] items-center gap-3 text-sm font-medium text-[#132A20] sm:col-span-2"><Switch checked={f.allDay} onCheckedChange={(v) => put({ allDay: v })} />All day</label>
          {!f.allDay && <>
            <div><Label htmlFor="ev-from">From</Label><Input id="ev-from" type="time" value={f.start} onChange={(x) => put({ start: x.target.value })} className={cls} /></div>
            <div><Label htmlFor="ev-to">To</Label><Input id="ev-to" type="time" value={f.end} onChange={(x) => put({ end: x.target.value })} className={cls} /></div>
          </>}
          {places.length > 1 && <div className="sm:col-span-2"><Label htmlFor="ev-loc">Location</Label>
            <Select value={f.location} onValueChange={(v) => put({ location: v })}><SelectTrigger id="ev-loc" className={cls}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={ANY}>All locations</SelectItem>{places.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent></Select></div>}
          <label className="flex items-center gap-3 sm:col-span-2"><Switch checked={f.closes} onCheckedChange={(v) => put({ closes: v })} />
            <span><span className="block text-sm font-medium text-[#132A20]">Close online booking during this</span><span className="block text-xs text-[#132A20]/60">{f.doctor === ANY ? "Nobody can book these times." : "This doctor can't be booked. Other doctors still can."}</span></span></label>
          <div className="sm:col-span-2"><Label htmlFor="ev-notes">Notes</Label><Textarea id="ev-notes" rows={2} maxLength={1000} value={f.notes} onChange={(x) => put({ notes: x.target.value })} className="mt-1 rounded-xl bg-white" /></div>
          {problem && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2">{problem}</p>}
          <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
            {e && <Button type="button" variant="ghost" disabled={busy} className="mr-auto h-11 rounded-xl text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => (confirming ? void remove() : setConfirming(true))}>{confirming ? "Yes, delete it" : "Delete"}</Button>}
            <Button type="button" variant="outline" disabled={busy} className="h-11 rounded-xl" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy} className="h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{e ? "Save" : "Add event"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default EventDialog;