// 📁 safesight/src/components/doctors/PeriodPicker.tsx
import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PERIODS, periodRange, type Period, type PeriodKey } from "@/lib/doctorData";

export function usePeriod(initial: PeriodKey = "fy") {
  const [key, setKey] = useState<PeriodKey>(initial);
  const [custom, setCustom] = useState<Period>({ from: null, to: null });
  const range = useMemo(() => periodRange(key, custom), [key, custom]);
  return { key, setKey, custom, setCustom, range };
}

const PeriodPicker = ({ p }: { p: ReturnType<typeof usePeriod> }) => (
  <div className="flex flex-wrap items-center gap-2">
    <Select value={p.key} onValueChange={(v) => p.setKey(v as PeriodKey)}>
      <SelectTrigger aria-label="Period" className="h-11 w-full rounded-xl bg-white sm:w-[190px]"><SelectValue /></SelectTrigger>
      <SelectContent>{PERIODS.map((x) => <SelectItem key={x.key} value={x.key}>{x.label}</SelectItem>)}</SelectContent>
    </Select>
    {p.key === "custom" && (
      <div className="flex w-full items-center gap-2 sm:w-auto">
        <Input type="date" aria-label="From" value={p.custom.from ?? ""} max={p.custom.to ?? undefined} onChange={(e) => p.setCustom({ ...p.custom, from: e.target.value || null })} className="h-11 rounded-xl bg-white" />
        <span className="text-sm text-[#132A20]/50">to</span>
        <Input type="date" aria-label="To" value={p.custom.to ?? ""} min={p.custom.from ?? undefined} onChange={(e) => p.setCustom({ ...p.custom, to: e.target.value || null })} className="h-11 rounded-xl bg-white" />
      </div>
    )}
  </div>
);

export default PeriodPicker;