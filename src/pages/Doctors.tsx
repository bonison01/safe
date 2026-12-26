// 📁 safesight/src/pages/Doctors.tsx
// Every reference doctor with their numbers for a period. Tap one to open their dashboard.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Search, Settings, Stethoscope } from "lucide-react";
import PeriodPicker, { usePeriod } from "@/components/doctors/PeriodPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { doctorErrorText, loadDoctorSummaries, money, niceDate } from "@/lib/doctorData";

const Doctors = () => {
  const { me, isAdmin } = useMe();
  const period = usePeriod();
  const [q, setQ] = useState("");
  const doctors = useDoctors();
  const sums = useQuery({ queryKey: ["doctor-summaries", me?.id, period.range], queryFn: () => loadDoctorSummaries(period.range), placeholderData: (p) => p });
  const error = doctors.error ?? sums.error;

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (doctors.data ?? [])
      .filter((d) => !s || [d.name, d.clinic, d.specialization, d.phone].some((v) => (v ?? "").toLowerCase().includes(s)))
      .map((d) => ({ d, n: sums.data?.get(d.id) }))
      .sort((a, b) => (b.n?.sales ?? 0) - (a.n?.sales ?? 0) || a.d.name.localeCompare(b.d.name));
  }, [doctors.data, sums.data, q]);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">Doctors</h1>
          <p className="mt-1 text-sm text-[#132A20]/60">Invoices from each reference doctor. Open one to see their dashboard.</p>
        </div>
        {isAdmin && <Button asChild variant="outline" className="h-11 rounded-xl bg-white"><Link to="/business-settings#doctors"><Settings className="mr-1.5 h-4 w-4" />Add or edit doctors</Link></Button>}
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <PeriodPicker p={period} />
        <div className="relative flex-1 sm:min-w-[220px]">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search doctors" aria-label="Search doctors" className="h-11 rounded-xl bg-white pl-9" />
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
        {error ? <p className="p-6 text-sm text-red-600">{doctorErrorText(error)}</p>
          : doctors.isLoading || sums.isLoading ? <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-black/[0.04]" />)}</div>
          : !rows.length ? (
            <div className="px-6 py-14 text-center">
              <Stethoscope className="mx-auto h-8 w-8 text-[#173B2E]/40" />
              <p className="mt-3 font-medium text-[#132A20]">{doctors.data?.length ? "No doctor matches" : "No doctors yet"}</p>
              {!doctors.data?.length && <p className="mt-1 text-sm text-[#132A20]/55">{isAdmin ? "Add your first doctor in Company settings." : "The owner or an admin can add them in Company settings."}</p>}
            </div>
          ) : (
            <ul className="divide-y divide-black/[0.06]">
              {rows.map(({ d, n }) => (
                <li key={d.id}>
                  <Link to={`/doctors/${d.id}`} className="flex min-h-[64px] items-center gap-3 px-4 py-3 hover:bg-[#FAF8F3] sm:px-5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-[#132A20]">{d.name}{!d.is_active && <span className="ml-2 text-xs font-normal text-[#132A20]/45">Not active</span>}</span>
                      <span className="block truncate text-xs text-[#132A20]/55">{[d.specialization, d.clinic].filter(Boolean).join(" · ") || (n?.last_date ? `Last invoice ${niceDate(n.last_date)}` : "No invoices in this period")}</span>
                    </span>
                    <span className="hidden w-28 text-right text-sm text-[#132A20]/70 sm:block">{n?.customers ?? 0} customer{n?.customers === 1 ? "" : "s"}</span>
                    <span className="w-28 text-right">
                      <span className="block text-sm font-bold tabular-nums text-[#132A20]">{money(n?.sales ?? 0)}</span>
                      <span className="block text-xs text-[#132A20]/55">{n?.invoices ?? 0} invoice{n?.invoices === 1 ? "" : "s"}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#132A20]/30" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
      </div>
    </div>
  );
};

export default Doctors;