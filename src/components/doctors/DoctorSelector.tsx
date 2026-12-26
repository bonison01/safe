// 📁 safesight/src/components/doctors/DoctorSelector.tsx
// Pick the reference doctor for an invoice (searchable). Doctors are added in Company settings → Doctors.
import { useState } from "react";
import { Check, ChevronsUpDown, Loader2, Stethoscope, X } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDoctors } from "@/hooks/useDoctors";
import { doctorErrorText } from "@/lib/doctorData";

interface Props {
  doctorId?: string | null;
  doctorName?: string | null;
  onChange: (d: { id: string; name: string } | null) => void;
  busy?: boolean;
}

const DoctorSelector = ({ doctorId, doctorName, onChange, busy }: Props) => {
  const [open, setOpen] = useState(false);
  const { data, isLoading, error } = useDoctors();
  const doctors = (data ?? []).filter((d) => d.is_active || d.id === doctorId);
  const shown = doctors.find((d) => d.id === doctorId)?.name ?? doctorName;

  return (
    <div className="flex gap-2">
      <Popover open={open} onOpenChange={setOpen} modal>
        <PopoverTrigger asChild>
          <button type="button" role="combobox" aria-expanded={open} aria-label="Reference doctor" disabled={busy}
            className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-sm disabled:opacity-60 sm:h-10">
            {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-400" /> : <Stethoscope className="h-4 w-4 shrink-0 text-gray-400" />}
            <span className={`flex-1 truncate ${shown ? "" : "text-muted-foreground"}`}>{shown || "Choose a doctor (optional)"}</span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[min(340px,calc(100vw-2rem))] p-0">
          <Command>
            <CommandInput placeholder="Search name, clinic or phone…" />
            <CommandList>
              {error ? <p className="p-4 text-sm text-red-600">{doctorErrorText(error)}</p>
                : isLoading ? <p className="p-4 text-sm text-gray-500">Loading doctors…</p>
                : <CommandEmpty className="px-4 py-5 text-center text-sm text-gray-500">
                    {doctors.length ? "No doctor matches." : "No doctors yet. The owner or an admin can add them in Company settings → Doctors."}
                  </CommandEmpty>}
              <CommandGroup>
                {doctors.map((d) => (
                  <CommandItem key={d.id} value={`${d.name} ${d.clinic ?? ""} ${d.specialization ?? ""} ${d.phone ?? ""} ${d.id}`} className="min-h-[44px] gap-2"
                    onSelect={() => { onChange({ id: d.id, name: d.name }); setOpen(false); }}>
                    <Check className={`h-4 w-4 shrink-0 ${d.id === doctorId ? "" : "opacity-0"}`} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{d.name}</span>
                      {(d.specialization || d.clinic) && <span className="block truncate text-xs text-gray-500">{[d.specialization, d.clinic].filter(Boolean).join(" · ")}</span>}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {shown && !busy && (
        <button type="button" aria-label="Remove doctor" onClick={() => onChange(null)}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-input text-gray-500 hover:bg-gray-50 sm:h-10 sm:w-10"><X className="h-4 w-4" /></button>
      )}
    </div>
  );
};

export default DoctorSelector;