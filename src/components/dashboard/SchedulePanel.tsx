// 📁 safesight/src/components/dashboard/SchedulePanel.tsx
// Home: a week of appointments, with each doctor's list for the chosen day.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, ChevronLeft, ChevronRight } from "lucide-react";
import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import { Button } from "@/components/ui/button";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { appointmentErrorText, dayLabel, dayParts, loadAppointmentSettings, loadRange, timeLabel, todayIST, type Appointment } from "@/lib/appointmentData";
import { addDays, kindInfo, loadEvents, onDay } from "@/lib/eventData";

const dot: Record<string, string> = { pending: "bg-amber-500", confirmed: "bg-emerald-600", done: "bg-sky-600", no_show: "bg-zinc-400" };
const word: Record<string, string> = { pending: "Not confirmed", confirmed: "Confirmed", done: "Completed", no_show: "Didn't come" };

const SchedulePanel = ({ className = "" }: { className?: string }) => {
  const qc = useQueryClient();
  const { me } = useMe();
  const today = todayIST();
  const [from, setFrom] = useState(today);
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<Appointment | "new" | null>(null);
  const to = addDays(from, 6);
  const { data: doctors = [] } = useDoctors();
  const settings = useQuery({ queryKey: ["appointment-settings"], queryFn: loadAppointmentSettings });
  const list = useQuery({ queryKey: ["appointments", me?.id, "range", from], queryFn: () => loadRange(from, to), refetchInterval: 60_000 });
  const events = useQuery({ queryKey: ["events", me?.id, "range", from], queryFn: () => loadEvents(from, to) });
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const move = (n: number) => { setFrom(addDays(from, n)); setDay(addDays(day, n)); };

  const dayList = (list.data ?? []).filter((a) => a.day === day);
  const dayEvents = (events.data ?? []).filter((e) => onDay(e, day));
  const columns = [
    ...doctors.filter((d) => (d.is_active && d.takes_appointments) || dayList.some((a) => a.doctor_id === d.id))
      .map((d) => ({ id: d.id, name: d.name, sub: d.specialization, items: dayList.filter((a) => a.doctor_id === d.id), away: dayEvents.find((e) => e.doctor_id === d.id && e.closes_bookings) })),
    ...(dayList.some((a) => !doctors.some((d) => d.id === a.doctor_id))
      ? [{ id: "none", name: "No doctor chosen", sub: null, items: dayList.filter((a) => !doctors.some((d) => d.id === a.doctor_id)), away: undefined }] : []),
  ];

  return (
    <section className={`overflow-hidden rounded-2xl border border-black/[0.08] bg-white ${className}`}>
      <header className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] px-4 py-2 sm:px-5">
        <h2 className="text-base font-semibold text-[#132A20]">Doctors' schedule</h2>
        <div className="flex items-center gap-2">
          <Link to="/appointments" className="inline-flex min-h-[36px] items-center px-1 text-sm font-medium text-[#173B2E] hover:underline">All appointments</Link>
          <Button size="sm" variant="outline" className="h-9 rounded-lg" onClick={() => setOpen("new")}><CalendarPlus className="mr-1.5 h-4 w-4" />Book</Button>
        </div>
      </header>

      <div className="flex items-center gap-1 px-2 pt-3 sm:px-3">
        <Button variant="ghost" size="icon" className="h-10 w-8 shrink-0" aria-label="Week before" onClick={() => move(-7)}><ChevronLeft className="h-4 w-4" /></Button>
        <div className="grid min-w-0 flex-1 grid-cols-7 gap-1" role="group" aria-label="Day">
          {days.map((d) => {
            const p = dayParts(d), on = d === day;
            const n = (list.data ?? []).filter((a) => a.day === d).length, ev = (events.data ?? []).some((e) => onDay(e, d));
            return (
              <button key={d} type="button" aria-pressed={on} aria-label={`${dayLabel(d)}, ${n} appointment${n === 1 ? "" : "s"}${ev ? ", has an event" : ""}`} onClick={() => setDay(d)}
                className={`flex min-w-0 flex-col items-center rounded-xl py-2 text-xs transition ${on ? "bg-[#173B2E] text-white" : "text-[#132A20]/70 hover:bg-black/[0.04]"}`}>
                <span className={d === today && !on ? "font-bold text-[#173B2E]" : ""}>{d === today ? "Today" : p.week}</span>
                <span className={`text-lg font-bold leading-tight ${on ? "" : "text-[#132A20]"}`}>{p.date}</span>
                <span className="flex h-4 items-center gap-1 tabular-nums">{n > 0 && n}{ev && <span className="h-1.5 w-1.5 rounded-full bg-[#F2C14E] ring-1 ring-black/10" />}</span>
              </button>
            );
          })}
        </div>
        <Button variant="ghost" size="icon" className="h-10 w-8 shrink-0" aria-label="Week after" onClick={() => move(7)}><ChevronRight className="h-4 w-4" /></Button>
      </div>

      <div className="p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#132A20]">{dayLabel(day)}</h3>
          {from !== today && <button type="button" className="min-h-[32px] text-sm font-medium text-[#173B2E] hover:underline" onClick={() => { setFrom(today); setDay(today); }}>Back to today</button>}
        </div>
        {dayEvents.filter((e) => !(e.doctor_id && e.closes_bookings)).map((e) => (
          <p key={e.id} className={`mb-2 rounded-xl px-3 py-2 text-sm ${kindInfo(e.kind).cls}`}><b className="font-semibold">{e.title}</b>{e.start_time && e.end_time ? `, ${timeLabel(e.start_time)} to ${timeLabel(e.end_time)}` : ""}{e.closes_bookings ? ". Online booking closed." : ""}</p>
        ))}
        {list.error ? <p className="text-sm text-red-600">{appointmentErrorText(list.error)}</p>
          : !list.data ? <div className="grid gap-3 sm:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-black/[0.04]" />)}</div>
          : !columns.length ? <p className="py-8 text-center text-sm text-[#132A20]/60">No doctors to show yet. The owner or an admin can add them in Company settings → Doctors.</p>
          : (
            <div className="grid gap-3 sm:grid-cols-2">
              {columns.map((c) => (
                <div key={c.id} className="min-w-0 rounded-xl border border-black/[0.08]">
                  <div className="flex items-baseline justify-between gap-2 border-b border-black/[0.06] px-3 py-2.5">
                    <p className="min-w-0"><span className="block truncate text-sm font-semibold text-[#132A20]">{c.name}</span>{c.sub && <span className="block truncate text-xs text-[#132A20]/60">{c.sub}</span>}</p>
                    <span className="shrink-0 text-xs text-[#132A20]/60">{c.items.length || "None"}{c.items.length ? ` booked` : " booked"}</span>
                  </div>
                  {c.away && <p className="px-3 pt-2.5 text-sm font-medium text-amber-800">{c.away.title}{c.away.start_time && c.away.end_time ? `, ${timeLabel(c.away.start_time)} to ${timeLabel(c.away.end_time)}` : ", all day"}</p>}
                  {!c.items.length ? !c.away && <p className="px-3 py-4 text-sm text-[#132A20]/55">No appointments</p> : (
                    <ul className="max-h-72 overflow-y-auto py-1">
                      {c.items.map((a) => (
                        <li key={a.id}><button type="button" onClick={() => setOpen(a)} className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm hover:bg-[#FAF8F3]">
                          <span className="w-[66px] shrink-0 font-semibold tabular-nums text-[#132A20]">{timeLabel(a.start_time)}</span>
                          <span className="min-w-0 flex-1"><span className="block truncate font-medium text-[#132A20]">{a.name}</span>
                            <span className="flex items-center gap-1.5 text-xs text-[#132A20]/60"><span className={`h-2 w-2 shrink-0 rounded-full ${dot[a.status] ?? ""}`} /><span className="truncate">{[word[a.status], a.service].filter(Boolean).join(" · ")}</span></span></span>
                        </button></li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
      </div>
      {open && <AppointmentDialog appointment={open === "new" ? null : open} day={day >= today ? day : today} services={settings.data?.services ?? []} onClose={() => setOpen(null)} onSaved={() => void qc.invalidateQueries({ queryKey: ["appointments"] })} />}
    </section>
  );
};

export default SchedulePanel;