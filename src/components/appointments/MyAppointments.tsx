// 📁 safesight/src/components/appointments/MyAppointments.tsx
// A doctor's upcoming appointments and events, on their dashboard. Hidden when there are none.
//   no doctorId ... the signed-in doctor's own (the database leaves out phone numbers)
//   doctorId ...... for staff who manage appointments
import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/hooks/useMe";
import { dayLabel, loadDoctorUpcoming, loadMyAppointments, statusInfo, timeLabel, todayIST, type Appointment } from "@/lib/appointmentData";
import { addDays, eventWhen, kindInfo, loadEvents } from "@/lib/eventData";

const MyAppointments = ({ doctorId }: { doctorId?: string }) => {
  const { me } = useMe();
  const today = todayIST();
  const { data = [] } = useQuery({ queryKey: ["appointments", me?.id, "doctor", doctorId ?? "mine"], queryFn: (): Promise<Pick<Appointment, "id" | "day" | "start_time" | "name" | "service" | "notes" | "location_name" | "status">[]> => (doctorId ? loadDoctorUpcoming(doctorId) : loadMyAppointments()), refetchInterval: 60_000 });
  const ev = useQuery({ queryKey: ["events", me?.id, "next", today], queryFn: () => loadEvents(today, addDays(today, 60)) });
  // A doctor's login only gets their own events from the database
  const events = (ev.data ?? []).filter((e) => (doctorId ? e.doctor_id === doctorId : !!e.doctor_id));
  if (!data.length && !events.length) return null;
  const days = [...new Set(data.map((a) => a.day))];
  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
      <h2 className="border-b border-black/[0.06] px-4 py-3 font-semibold text-[#132A20] sm:px-5">Schedule</h2>
      {events.map((e) => <p key={e.id} className="border-b border-black/[0.06] px-4 py-2.5 text-sm text-[#132A20] sm:px-5"><span className={`mr-2 rounded-full px-2 py-0.5 text-xs font-medium ${kindInfo(e.kind).cls}`}>{kindInfo(e.kind).label}</span><b className="font-semibold">{e.title}</b>, {eventWhen(e)}</p>)}
      <div className="max-h-[420px] overflow-y-auto">
        {days.map((day) => (
          <div key={day}>
            <p className="bg-[#FAF8F3] px-4 py-1.5 text-sm font-medium text-[#132A20]/70 sm:px-5">{day === today ? "Today" : dayLabel(day)}</p>
            <ul className="divide-y divide-black/[0.06]">
              {data.filter((a) => a.day === day).map((a) => (
                <li key={a.id} className="flex items-start gap-3 px-4 py-3 text-sm sm:px-5">
                  <span className="w-[72px] shrink-0 font-semibold tabular-nums text-[#132A20]">{timeLabel(a.start_time)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-[#132A20]">{a.name}</span>
                    <span className="block text-[#132A20]/60">{[a.service, a.location_name].filter(Boolean).join(" · ")}</span>
                    {a.notes && <span className="mt-0.5 block whitespace-pre-line break-words text-[#132A20]/70">{a.notes}</span>}
                  </span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${statusInfo(a.status).cls}`}>{a.status === "pending" ? "Not confirmed" : "Confirmed"}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};

export default MyAppointments;