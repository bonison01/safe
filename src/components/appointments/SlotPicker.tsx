// 📁 safesight/src/components/appointments/SlotPicker.tsx
// Pick a day, then a free time. Days without free times can't be picked.
import { useEffect, useRef } from "react";
import { dayLabel, dayParts, timeLabel, type DaySlots } from "@/lib/appointmentData";

interface Props { days: DaySlots[]; day: string | null; time: string | null; onDay: (d: string) => void; onTime: (t: string) => void }

const GROUPS = [
  { label: "Morning", test: (h: number) => h < 12 }, { label: "Afternoon", test: (h: number) => h >= 12 && h < 17 }, { label: "Evening", test: (h: number) => h >= 17 },
];

const SlotPicker = ({ days, day, time, onDay, onTime }: Props) => {
  const strip = useRef<HTMLDivElement>(null);
  const slots = days.find((d) => d.day === day)?.slots ?? [];
  // Keep the chosen day in view (e.g. when the first free day is two weeks away)
  useEffect(() => {
    const el = strip.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && strip.current) strip.current.scrollLeft = el.offsetLeft - strip.current.offsetLeft - 8;
  }, [day, days]);

  return (
    <div>
      <div ref={strip} className="flex gap-2 overflow-x-auto px-0.5 pb-2 pt-0.5" role="group" aria-label="Day">
        {days.map((d) => {
          const p = dayParts(d.day);
          const on = d.day === day, full = !d.slots.length;
          return (
            <button key={d.day} type="button" disabled={full} aria-pressed={on} aria-label={`${dayLabel(d.day)}${full ? ", no free times" : ""}`} onClick={() => onDay(d.day)}
              className={`flex w-[62px] shrink-0 flex-col items-center rounded-xl border py-2 transition ${
                on ? "border-[#173B2E] bg-[#173B2E] text-white" : full ? "border-transparent bg-black/[0.03] text-[#132A20]/35" : "border-black/10 bg-white text-[#132A20] hover:border-[#173B2E]"}`}>
              <span className={`text-xs ${on ? "text-white/80" : ""}`}>{p.week}</span>
              <span className={`text-lg font-bold leading-tight ${full ? "line-through" : ""}`}>{p.date}</span>
              <span className={`text-xs ${on ? "text-white/80" : ""}`}>{p.month}</span>
            </button>
          );
        })}
      </div>
      {day && GROUPS.map((g) => {
        const list = slots.filter((s) => g.test(Number(s.slice(0, 2))));
        return list.length > 0 && (
          <div key={g.label} className="mt-4">
            <p className="mb-2 text-sm font-medium text-[#132A20]/65">{g.label}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {list.map((s) => (
                <button key={s} type="button" aria-pressed={s === time} onClick={() => onTime(s)}
                  className={`h-11 rounded-xl border text-sm font-medium tabular-nums transition ${
                    s === time ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white text-[#132A20] hover:border-[#173B2E]"}`}>{timeLabel(s)}</button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default SlotPicker;