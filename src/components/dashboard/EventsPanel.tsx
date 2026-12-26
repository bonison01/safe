// 📁 safesight/src/components/dashboard/EventsPanel.tsx
// Home: events in the next 60 days. People who manage appointments can add and change them.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import EventDialog from "@/components/dashboard/EventDialog";
import { Button } from "@/components/ui/button";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { appointmentErrorText, todayIST } from "@/lib/appointmentData";
import { addDays, eventWhen, kindInfo, loadEvents, onDay, type CompanyEvent } from "@/lib/eventData";

const EventsPanel = ({ className = "" }: { className?: string }) => {
  const { me, has } = useMe();
  const canEdit = has("appointments");
  const today = todayIST();
  const { data: doctors = [] } = useDoctors();
  const [open, setOpen] = useState<CompanyEvent | "new" | null>(null);
  const q = useQuery({ queryKey: ["events", me?.id, "next", today], queryFn: () => loadEvents(today, addDays(today, 60)) });

  return (
    <section className={`flex flex-col overflow-hidden rounded-2xl border border-black/[0.08] bg-white ${className}`}>
      <header className="flex min-h-[56px] items-center justify-between gap-2 border-b border-black/[0.06] px-4 sm:px-5">
        <h2 className="text-base font-semibold text-[#132A20]">Events</h2>
        {canEdit && <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => setOpen("new")}><Plus className="mr-1 h-4 w-4" />Add event</Button>}
      </header>
      {q.error ? <p className="p-5 text-sm text-red-600">{appointmentErrorText(q.error)}</p>
        : !q.data ? <div className="space-y-3 p-5">{[0, 1].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-black/[0.04]" />)}</div>
        : !q.data.length ? <p className="px-5 py-10 text-center text-sm text-[#132A20]/60">No events in the next 60 days.</p>
        : <ul className="max-h-[460px] divide-y divide-black/[0.06] overflow-y-auto">
            {q.data.map((e) => {
              const k = kindInfo(e.kind);
              const body = <>
                <span className="flex flex-wrap items-center gap-2"><span className="min-w-0 break-words text-sm font-semibold text-[#132A20]">{e.title}</span><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${k.cls}`}>{k.label}</span></span>
                <span className="mt-0.5 block text-sm text-[#132A20]/65">{onDay(e, today) ? "Now on: " : ""}{eventWhen(e)}</span>
                {(e.doctor_id || e.closes_bookings) && <span className="block text-xs text-[#132A20]/60">{[doctors.find((d) => d.id === e.doctor_id)?.name, e.closes_bookings && "online booking closed"].filter(Boolean).join(" · ")}</span>}
                {e.notes && <span className="mt-1 block whitespace-pre-line break-words text-sm text-[#132A20]/75">{e.notes}</span>}
              </>;
              return <li key={e.id}>{canEdit ? <button type="button" onClick={() => setOpen(e)} className="block w-full px-4 py-3 text-left hover:bg-[#FAF8F3] sm:px-5">{body}</button> : <div className="px-4 py-3 sm:px-5">{body}</div>}</li>;
            })}
          </ul>}
      {open && <EventDialog event={open === "new" ? null : open} day={today} onClose={() => setOpen(null)} />}
    </section>
  );
};

export default EventsPanel;