// 📁 safesight/src/components/dashboard/SalesPanels.tsx
// Home: sales for the last 7 days and this month, and the doctors whose patients bought most.
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useDoctors } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { supabase } from "@/integrations/supabase/client";
import { dayParts, todayIST } from "@/lib/appointmentData";
import { loadDoctorSummaries, money } from "@/lib/doctorData";
import { addDays } from "@/lib/eventData";

const box = "overflow-hidden rounded-2xl border border-black/[0.08] bg-white";
const Loading = () => <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-6 animate-pulse rounded bg-black/[0.04]" />)}</div>;

async function loadSales(from: string) {
  const rows: { invoice_date: string; total: number }[] = [];
  for (let i = 0; i < 20; i++) { // the server sends at most 1000 rows at a time
    const { data, error } = await supabase.from("invoices").select("id, invoice_date, total").eq("status", "final").gte("invoice_date", from).order("id").range(i * 1000, i * 1000 + 999);
    if (error) throw error;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) break;
  }
  return rows;
}

export const SalesPanel = ({ className = "" }: { className?: string }) => {
  const { me } = useMe();
  const today = todayIST(), month = `${today.slice(0, 7)}-01`, week = addDays(today, -6);
  const q = useQuery({ queryKey: ["home-sales", me?.id, today], queryFn: () => loadSales(week < month ? week : month) });
  const rows = q.data ?? [];
  const sum = (f: (d: string) => boolean) => rows.reduce((a, r) => a + (f(r.invoice_date) ? Number(r.total) : 0), 0);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i)).map((d) => ({ d, total: sum((x) => x === d), n: rows.filter((r) => r.invoice_date === d).length }));
  const max = Math.max(1, ...days.map((x) => x.total));
  return (
    <section className={`${box} ${className}`}>
      <header className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-4 border-b border-black/[0.06] px-4 py-2 sm:px-5">
        <h2 className="text-base font-semibold text-[#132A20]">Sales, last 7 days</h2>
        {q.data && <p className="text-sm text-[#132A20]/65">This month <b className="font-semibold tabular-nums text-[#132A20]">{money(sum((d) => d >= month && d <= today))}</b></p>}
      </header>
      {q.error ? <p className="p-5 text-sm text-red-600">Couldn't load sales.</p> : !q.data ? <Loading /> : (
        <ul className="space-y-2.5 p-4 sm:p-5">
          {days.map(({ d, total, n }) => (
            <li key={d} className="grid grid-cols-[64px_1fr_132px] items-center gap-3 text-sm">
              <span className={d === today ? "font-semibold text-[#132A20]" : "text-[#132A20]/65"}>{d === today ? "Today" : `${dayParts(d).week} ${dayParts(d).date}`}</span>
              <span className="h-5"><span className="block h-full rounded-r bg-[#173B2E]" style={{ width: `${(total / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums text-[#132A20]">{money(total)} <span className="text-[#132A20]/55">({n})</span></span>
            </li>
          ))}
          <li className="pt-1 text-xs text-[#132A20]/55">Number of invoices in brackets</li>
        </ul>
      )}
    </section>
  );
};

export const TopDoctorsPanel = ({ className = "" }: { className?: string }) => {
  const { me } = useMe();
  const month = `${todayIST().slice(0, 7)}-01`;
  const { data: doctors = [] } = useDoctors();
  const q = useQuery({ queryKey: ["doctor-summaries", me?.id, "home", month], queryFn: () => loadDoctorSummaries({ from: month, to: null }) });
  const rows = doctors.map((d) => ({ d, n: q.data?.get(d.id) })).filter((r) => r.n).sort((a, b) => b.n!.sales - a.n!.sales).slice(0, 6);
  return (
    <section className={`${box} ${className}`}>
      <header className="flex min-h-[56px] items-center justify-between border-b border-black/[0.06] px-4 sm:px-5">
        <h2 className="text-base font-semibold text-[#132A20]">Reference doctors this month</h2>
        <Link to="/doctors" className="inline-flex min-h-[36px] items-center text-sm font-medium text-[#173B2E] hover:underline">View all<ChevronRight className="h-4 w-4" /></Link>
      </header>
      {q.error ? <p className="p-5 text-sm text-red-600">Couldn't load this. Check that 30_doctors.sql has been run.</p> : !q.data ? <Loading />
        : !rows.length ? <p className="px-5 py-10 text-center text-sm text-[#132A20]/60">No invoices with a reference doctor this month.</p>
        : <ul className="divide-y divide-black/[0.06]">{rows.map(({ d, n }) => (
            <li key={d.id}><Link to={`/doctors/${d.id}`} className="flex min-h-[52px] items-center gap-3 px-4 py-2 text-sm hover:bg-[#FAF8F3] sm:px-5">
              <span className="min-w-0 flex-1 truncate font-medium text-[#132A20]">{d.name}</span><span className="text-[#132A20]/60">{n!.invoices} invoice{n!.invoices === 1 ? "" : "s"}</span><span className="font-semibold tabular-nums text-[#132A20]">{money(n!.sales)}</span></Link></li>
          ))}</ul>}
    </section>
  );
};