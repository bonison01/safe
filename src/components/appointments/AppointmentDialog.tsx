// 📁 safesight/src/components/appointments/AppointmentDialog.tsx
// Staff: add an appointment (phone call, walk-in) or change one.
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCompany } from "@/hooks/useCompany";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { toast } from "@/hooks/use-toast";
import { appointmentErrorText, isTaken, loadStaffSlots, saveAppointment, timeLabel, todayIST, type Appointment } from "@/lib/appointmentData";

const NONE = "__none__";
const cls = "mt-1 h-11 rounded-xl bg-white";

/** Mount it only while it's open. `appointment` null = a new one. */
const AppointmentDialog = ({ appointment: a, day: startDay, services, onClose, onSaved }: { appointment: Appointment | null; /** Day a new one starts on */ day?: string; services: string[]; onClose: () => void; onSaved: () => void }) => {
  const { locations } = useCompany();
  const { me, isAdmin } = useMe();
  const { data: doctors = [] } = useDoctors();
  const mine = me?.allowed_location_ids ?? [];
  const places = locations.filter((l) => (l.is_active || l.id === a?.location_id) && (isAdmin || !mine.length || mine.includes(l.id)));
  const [f, setF] = useState({
    name: a?.name ?? "", phone: a?.phone ?? "", email: a?.email ?? "", service: a?.service ?? "", notes: a?.notes ?? "",
    location_id: a?.location_id ?? (places.find((l) => l.is_default) ?? places[0])?.id ?? "", doctor_id: a?.doctor_id ?? NONE,
    day: a?.day ?? startDay ?? todayIST(), time: a?.start_time.slice(0, 5) ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [taken, setTaken] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => put({ [k]: e.target.value });
  const put = (p: Partial<typeof f>) => { setTaken(false); setF((x) => ({ ...x, ...p })); };

  const slots = useQuery({
    queryKey: ["appointment-staff-slots", f.location_id, f.doctor_id, f.day], enabled: !!f.location_id && f.day >= todayIST(), staleTime: 0,
    queryFn: () => loadStaffSlots(f.location_id, f.doctor_id === NONE ? null : f.doctor_id, f.day),
  });
  const free = slots.data?.find((d) => d.day === f.day)?.slots ?? [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await saveAppointment({ ...f, id: a?.id ?? null, doctor_id: f.doctor_id === NONE ? null : f.doctor_id }, taken);
      toast({ title: a ? "Appointment changed" : "Appointment booked" });
      onSaved(); onClose();
    } catch (err) {
      setBusy(false);
      if (isTaken(err)) setTaken(true);
      else toast({ title: "Couldn't save", description: appointmentErrorText(err), variant: "destructive" });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl p-4 sm:p-6">
        <DialogHeader><DialogTitle>{a ? "Change appointment" : "New appointment"}</DialogTitle>
          <DialogDescription>{a ? "The customer's link shows the new details. Tell them if the time changes." : "Booked by staff, so it's confirmed straight away."}</DialogDescription></DialogHeader>
        <form onSubmit={submit} className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div><Label htmlFor="ad-name">Name</Label><Input id="ad-name" required minLength={2} maxLength={120} value={f.name} onChange={set("name")} className={cls} /></div>
          <div><Label htmlFor="ad-phone">Phone</Label><Input id="ad-phone" type="tel" required maxLength={25} value={f.phone} onChange={set("phone")} className={cls} /></div>
          <div><Label htmlFor="ad-loc">Location</Label>
            <Select value={f.location_id} onValueChange={(v) => put({ location_id: v })}><SelectTrigger id="ad-loc" className={cls}><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{places.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="ad-doc">Doctor</Label>
            <Select value={f.doctor_id} onValueChange={(v) => put({ doctor_id: v })}><SelectTrigger id="ad-doc" className={cls}><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value={NONE}>No doctor</SelectItem>{doctors.filter((d) => d.is_active || d.takes_appointments || d.id === f.doctor_id).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}</SelectContent></Select></div>
          <div><Label htmlFor="ad-day">Day</Label><Input id="ad-day" type="date" required value={f.day} onChange={set("day")} className={cls} /></div>
          <div><Label htmlFor="ad-time">Time</Label><Input id="ad-time" type="time" required value={f.time} onChange={set("time")} className={cls} /></div>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs text-[#132A20]/60">{slots.isFetching ? "Checking free times…" : slots.error ? appointmentErrorText(slots.error) : free.length ? "Free times" : "No free times in the opening hours. You can still type a time."}</p>
            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">{free.map((t) => (
              <button key={t} type="button" aria-pressed={t === f.time} onClick={() => put({ time: t })} className={`h-9 rounded-lg border px-2.5 text-sm tabular-nums ${t === f.time ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white hover:border-[#173B2E]"}`}>{timeLabel(t)}</button>
            ))}</div>
          </div>
          <div><Label htmlFor="ad-serv">Visit for</Label><Input id="ad-serv" list="ad-services" maxLength={120} value={f.service} onChange={set("service")} className={cls} /><datalist id="ad-services">{services.map((s) => <option key={s} value={s} />)}</datalist></div>
          <div><Label htmlFor="ad-email">Email</Label><Input id="ad-email" type="email" maxLength={200} value={f.email} onChange={set("email")} className={cls} /></div>
          <div className="sm:col-span-2"><Label htmlFor="ad-notes">Notes</Label><Textarea id="ad-notes" rows={2} maxLength={1000} value={f.notes} onChange={set("notes")} className="mt-1 rounded-xl bg-white" /></div>
          {taken && <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:col-span-2">That time is already taken. Choose another, or book it anyway.</p>}
          <div className="flex justify-end gap-2 sm:col-span-2">
            <Button type="button" variant="outline" className="h-11 rounded-xl" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy} className="h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{taken ? "Book anyway" : a ? "Save changes" : "Book appointment"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default AppointmentDialog;