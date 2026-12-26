// 📁 safesight/src/components/appointments/DoctorTimings.tsx
// On a doctor's dashboard: when they can be booked. Normal weekly times, plus different times (or a
// day off) for a particular date. The public booking page follows these straight away.
//   doctorId null = the signed-in doctor's own; otherwise staff who manage appointments.
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, Loader2 } from "lucide-react";
import HoursEditor, { RangeRows, hoursProblem, rangesProblem } from "@/components/appointments/HoursEditor";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DOCTORS_KEY } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { toast } from "@/hooks/use-toast";
import { appointmentErrorText, dayLabel, loadTimings, saveDay, saveWeek, timeLabel, type Hours, type Ranges, type Timings } from "@/lib/appointmentData";
import { addDays } from "@/lib/eventData";

const primary = "h-11 rounded-xl bg-[#173B2E] px-6 font-semibold text-[#F2C14E] hover:bg-[#0d251c]";
const weekday = (day: string) => String(new Date(`${day}T00:00:00`).getDay() || 7);
const special = (t: Timings, day: string) => t.days.find((d) => d.day === day);
const normal = (t: Timings, day: string): Ranges => (t.week ?? t.shop)[weekday(day)] ?? [];
const show = (r: Ranges) => r.map(([a, b]) => `${timeLabel(a)} to ${timeLabel(b)}`.replace(/ (?=[ap]m)/g, "\u00a0")).join(", ");

const DoctorTimings = ({ doctorId }: { doctorId: string | null }) => {
  const qc = useQueryClient();
  const { me } = useMe();
  const q = useQuery({ queryKey: ["doctor-timings", me?.id, doctorId ?? "mine"], queryFn: () => loadTimings(doctorId) });
  const [day, setDay] = useState<string | null>(null);
  const [week, setWeek] = useState(false);
  const t = q.data;

  const saved = async (title: string, clashes: number) => {
    toast({ title, description: clashes ? `${clashes} appointment${clashes === 1 ? " is" : "s are"} already booked outside these times and ${clashes === 1 ? "stays" : "stay"} booked. ${doctorId ? "Move or cancel them in Appointments." : "Please tell the staff if they need to move."}` : undefined });
    await Promise.all([["doctor-timings"], ["appointment-staff-slots"], DOCTORS_KEY].map((queryKey) => qc.invalidateQueries({ queryKey })));
  };

  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-4 py-3 sm:px-5">
        <h2 className="font-semibold text-[#132A20]">Appointment timings</h2>
        {t && <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="h-10 rounded-lg" onClick={() => setWeek(true)}>Weekly timings</Button>
          <Button variant="outline" size="sm" className="h-10 rounded-lg" onClick={() => setDay(t.today)}><CalendarDays className="mr-1.5 h-4 w-4" />Set a date</Button>
        </div>}
      </header>
      {q.error ? <p className="p-5 text-sm text-red-600">{appointmentErrorText(q.error)}</p>
        : !t ? <div className="m-5 h-40 animate-pulse rounded-xl bg-black/[0.04]" />
        : <>
          {(!t.online || !t.bookable) && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 sm:px-5">
            {!t.online ? "Online booking is off for the whole shop right now." : `${doctorId ? "This doctor" : "You"} can't be chosen on the public booking page right now.`} {doctorId ? "" : "Ask the owner or an admin to turn it on. "}Timings you set here are kept.</p>}
          <ul className="divide-y divide-black/[0.06]">
            {[...new Set([...Array.from({ length: 7 }, (_, i) => addDays(t.today, i)), ...t.days.map((d) => d.day)])].map((d) => {
              const own = special(t, d), r = own?.ranges ?? normal(t, d);
              const stops = t.closed.filter((c) => c.day <= d && c.end_day >= d);
              const shut = stops.find((c) => !c.start_time);
              return (
                <li key={d} className="flex items-center gap-3 px-4 py-2 text-sm sm:px-5">
                  <span className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
                    <span className="block font-medium text-[#132A20] sm:w-40 sm:shrink-0">{d === t.today ? "Today" : dayLabel(d)}</span>
                    <span className="block min-w-0 text-[#132A20]/75">
                      {shut ? <span className="text-amber-800">{shut.title}, no bookings</span> : r.length ? show(r) : <span className="text-[#132A20]/55">Not available</span>}
                      {!shut && stops.map((c) => <span key={c.title + c.start_time} className="block text-amber-800">{c.title}: no bookings {timeLabel(c.start_time!)} to {timeLabel(c.end_time!)}</span>)}
                      {own && <span className="ml-2 whitespace-nowrap rounded-full bg-[#F2C14E]/30 px-2 py-0.5 text-xs font-medium text-[#132A20]">This date only</span>}
                    </span>
                  </span>
                  <Button variant="ghost" size="sm" className="h-10 shrink-0 text-[#173B2E]" aria-label={`Change ${dayLabel(d)}`} onClick={() => setDay(d)}>Change</Button>
                </li>
              );
            })}
          </ul>
          {day && <DayDialog t={t} doctorId={doctorId} start={day} onClose={() => setDay(null)} onSaved={saved} />}
          {week && <WeekDialog t={t} doctorId={doctorId} onClose={() => setWeek(false)} onSaved={saved} />}
        </>}
    </section>
  );
};

interface DialogProps { t: Timings; doctorId: string | null; onClose: () => void; onSaved: (title: string, clashes: number) => Promise<void> }

const Shell = ({ title, sub, busy, onClose, children }: { title: string; sub: string; busy: boolean; onClose: () => void; children: ReactNode }) => (
  <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
    <DialogContent className="max-h-[92vh] w-[calc(100%-1.5rem)] max-w-xl overflow-y-auto rounded-2xl p-4 sm:p-6">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{sub}</DialogDescription></DialogHeader>
      <div className="min-w-0 space-y-4">{children}</div>
    </DialogContent>
  </Dialog>
);

const DayDialog = ({ t, doctorId, start, onClose, onSaved }: DialogProps & { start: string }) => {
  const [day, setDay] = useState(start);
  const timesOf = (d: string) => special(t, d)?.ranges ?? normal(t, d);
  const [ranges, setRanges] = useState<Ranges>(timesOf(start));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (r: Ranges) => { setProblem(null); setRanges(r); };
  const pick = (d: string) => { setDay(d); if (d) change(timesOf(d)); };
  const usual = day ? normal(t, day) : [];
  const shut = t.closed.find((c) => !c.start_time && c.day <= day && c.end_day >= day);

  const save = async (r: Ranges | null) => {
    if (!day) { setProblem("Choose a date."); return; }
    const bad = r && rangesProblem(r);
    if (bad) { setProblem(bad[0].toUpperCase() + bad.slice(1)); return; }
    setBusy(true);
    try {
      const n = await saveDay(doctorId, day, r);
      await onSaved(r === null ? "Back to the weekly timings" : r.length ? `Timings saved for ${dayLabel(day)}` : `No appointments on ${dayLabel(day)}`, n);
      onClose();
    } catch (e) { setProblem(appointmentErrorText(e)); setBusy(false); }
  };

  return (
    <Shell title="Timings for one date" sub="Only this date changes. Other weeks stay the same." busy={busy} onClose={onClose}>
      <div><Label htmlFor="dt-day">Date</Label><Input id="dt-day" type="date" min={t.today} max={addDays(t.today, 366)} value={day} onChange={(e) => pick(e.target.value)} className="mt-1 h-11 rounded-xl bg-white" />
        {day && <p className="mt-1.5 text-sm text-[#132A20]/65">{dayLabel(day)}. Normally {usual.length ? show(usual) : "not available"}.</p>}</div>
      {shut && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">{shut.title}: nobody can book on this date, whatever times you set.</p>}
      <label className="flex min-h-[40px] items-center gap-3 text-sm font-medium text-[#132A20]"><Switch checked={ranges.length > 0} onCheckedChange={(on) => change(on ? (usual.length ? usual : [["10:00", "18:00"]]) : [])} />Taking appointments on this date</label>
      {ranges.length > 0 && <div className="space-y-2"><RangeRows name="Date" ranges={ranges} onChange={change} /><p className="text-xs text-[#132A20]/60">Press + to add times after a break. Each visit is {t.slot_minutes} minutes.</p></div>}
      {problem && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{problem}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {day && special(t, day) && <Button variant="ghost" disabled={busy} className="mr-auto h-11 rounded-xl px-3" onClick={() => void save(null)}>Use weekly timings</Button>}
        <Button variant="outline" disabled={busy} className="h-11 rounded-xl" onClick={onClose}>Cancel</Button>
        <Button disabled={busy} className={primary} onClick={() => void save(ranges)}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save date</Button>
      </div>
    </Shell>
  );
};

const WeekDialog = ({ t, doctorId, onClose, onSaved }: DialogProps) => {
  const [hours, setHours] = useState<Hours | null>(t.week);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const change = (h: Hours | null) => { setProblem(null); setHours(h); };
  const save = async () => {
    const bad = hours && hoursProblem(hours);
    if (bad) { setProblem(bad); return; }
    setBusy(true);
    try { const n = await saveWeek(doctorId, hours); await onSaved("Weekly timings saved", n); onClose(); }
    catch (e) { setProblem(appointmentErrorText(e)); setBusy(false); }
  };
  return (
    <Shell title="Weekly timings" sub="These repeat every week. Dates you set on their own keep their own times." busy={busy} onClose={onClose}>
      <label className="flex min-h-[40px] items-center gap-3 text-sm font-medium text-[#132A20]"><Switch checked={!hours} onCheckedChange={(on) => change(on ? null : t.shop)} />Same as the shop's opening times</label>
      {hours && <HoursEditor value={hours} onChange={change} />}
      {problem && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{problem}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={busy} className="h-11 rounded-xl" onClick={onClose}>Cancel</Button>
        <Button disabled={busy} className={primary} onClick={() => void save()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save weekly timings</Button>
      </div>
    </Shell>
  );
};

export default DoctorTimings;