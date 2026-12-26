// 📁 safesight/src/components/appointments/HoursEditor.tsx
// Opening times for each weekday, with breaks (a break = two sets of times).
import { Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { Hours, Ranges } from "@/lib/appointmentData";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** What's wrong with one day's times, or null */
export function rangesProblem(ranges: Ranges): string | null {
  let end = "";
  for (const [a, b] of ranges) {
    if (!a || !b) return "fill in both times.";
    if (a >= b) return "the closing time must be after the opening time.";
    if (a < end) return "the second times must start after the first ones end.";
    end = b;
  }
  return null;
}
/** What's wrong with these weekly times, or null */
export function hoursProblem(h: Hours): string | null {
  for (let i = 0; i < 7; i++) {
    const p = rangesProblem(h[String(i + 1)] ?? []);
    if (p) return `${DAYS[i]}: ${p}`;
  }
  return null;
}

/** From / to rows for one day; + adds times after a break */
export const RangeRows = ({ name, ranges, onChange }: { name: string; ranges: Ranges; onChange: (r: Ranges) => void }) => (
  <>
    {ranges.map((r, n) => (
      <div key={n} className="flex min-w-0 items-center gap-1 sm:gap-1.5">
        <Input type="time" value={r[0]} aria-label={`${name} from`} className="h-10 min-w-0 flex-1 rounded-lg px-1.5 text-sm sm:px-2" onChange={(e) => onChange(ranges.map((x, k) => (k === n ? [e.target.value, x[1]] : x)))} />
        <span className="text-sm text-[#132A20]/50">to</span>
        <Input type="time" value={r[1]} aria-label={`${name} to`} className="h-10 min-w-0 flex-1 rounded-lg px-1.5 text-sm sm:px-2" onChange={(e) => onChange(ranges.map((x, k) => (k === n ? [x[0], e.target.value] : x)))} />
        {n > 0
          ? <button type="button" aria-label={`Remove these ${name} times`} onClick={() => onChange(ranges.filter((_, k) => k !== n))} className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-[#132A20]/60 hover:bg-black/[0.04]"><X className="h-4 w-4" /></button>
          : <button type="button" disabled={ranges.length > 2} aria-label={`Add more ${name} times, for example after a lunch break`} title="Add times after a break" onClick={() => onChange([...ranges, ["", ""]])} className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg text-[#173B2E] hover:bg-black/[0.04] disabled:opacity-30"><Plus className="h-4 w-4" /></button>}
      </div>
    ))}
  </>
);

const HoursEditor = ({ value, onChange }: { value: Hours; onChange: (h: Hours) => void }) => {
  const set = (key: string, ranges: Ranges) => {
    const next = { ...value };
    if (ranges.length) next[key] = ranges; else delete next[key];
    onChange(next);
  };
  return (
    <ul className="divide-y divide-black/[0.06] rounded-xl border border-black/10 bg-white">
      {DAYS.map((name, i) => {
        const key = String(i + 1), ranges = value[key] ?? [];
        return (
          <li key={key} className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-start">
            <label className="flex h-10 w-36 shrink-0 items-center gap-2.5 text-sm font-medium text-[#132A20]">
              <Switch checked={ranges.length > 0} onCheckedChange={(on) => set(key, on ? [["10:00", "18:00"]] : [])} aria-label={`Open on ${name}`} />{name}
            </label>
            {!ranges.length ? <span className="hidden h-10 items-center text-sm text-[#132A20]/50 sm:flex">Closed</span> : (
              <div className="min-w-0 flex-1 space-y-2">
                <RangeRows name={name} ranges={ranges} onChange={(r) => set(key, r)} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
};

export default HoursEditor;