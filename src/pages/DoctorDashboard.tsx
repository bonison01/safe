// 📁 safesight/src/pages/DoctorDashboard.tsx
// One doctor's dashboard.
//   /doctors/:id .... for staff with "Invoices"
//   /my-dashboard ... for a doctor signed in with their own login (the database only returns their numbers)
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Copy, Download, Stethoscope } from "lucide-react";
import DoctorTimings from "@/components/appointments/DoctorTimings";
import MyAppointments from "@/components/appointments/MyAppointments";
import PeriodPicker, { usePeriod } from "@/components/doctors/PeriodPicker";
import { Button } from "@/components/ui/button";
import { useDoctors, useMyDoctor } from "@/hooks/useDoctors";
import { useMe } from "@/hooks/useMe";
import { toast } from "@/hooks/use-toast";
import { doctorErrorText, loadDoctorStats, money, niceDate, type DoctorStats } from "@/lib/doctorData";

const PAGE = 25;
const card = "rounded-2xl border border-black/[0.08] bg-white";
const tone = (s: string) => (s === "Paid" ? "bg-emerald-50 text-emerald-700" : s === "Partial" ? "bg-amber-50 text-amber-800" : "bg-red-50 text-red-600");
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });

/** Every month between the first and last one, so a month without invoices shows as empty (last 12) */
function fillMonths(ms: DoctorStats["months"]) {
  if (!ms.length) return [];
  const by = new Map(ms.map((m) => [m.month, m]));
  const out: DoctorStats["months"] = [];
  let [y, m] = ms[0].month.split("-").map(Number);
  const last = ms[ms.length - 1].month;
  for (let i = 0; i < 1200; i++) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    out.push(by.get(k) ?? { month: k, invoices: 0, sales: 0 });
    if (k >= last) break;
    if (++m > 12) { m = 1; y++; }
  }
  return out.slice(-12);
}

function exportCsv(name: string, list: DoctorStats["list"]) {
  // A leading = + - @ would run as a formula in Excel
  const esc = (v: string | number) => { const s = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [["Date", "Invoice", "Customer", "Total", "Received", "Due", "Status"],
    ...list.map((i) => [i.invoice_date, i.invoice_number, i.customer_name, Number(i.total).toFixed(2), Number(i.paid).toFixed(2), (i.total - i.paid).toFixed(2), i.payment_status])];
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((r) => r.map(esc).join(",")).join("\n")], { type: "text/csv;charset=utf-8;" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${name.replace(/[^\p{L}\p{N}]+/gu, "_")}_invoices.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
}

const DoctorDashboard = ({ own = false }: { own?: boolean }) => {
  const { id } = useParams();
  const { me, has } = useMe();
  const mine = useMyDoctor();
  const all = useDoctors();
  const doctor = own ? mine.doctor : (all.data ?? []).find((d) => d.id === id) ?? null;
  const finding = own ? mine.loading : all.isLoading;
  const period = usePeriod();
  const [shown, setShown] = useState(PAGE);

  const stats = useQuery({
    queryKey: ["doctor-stats", me?.id, own ? "mine" : id, period.range], enabled: !!doctor,
    queryFn: () => loadDoctorStats(own ? null : id!, period.range), placeholderData: (p) => p,
  });

  if (!doctor) {
    if (finding) return <div className="mx-auto max-w-6xl space-y-3 px-4 py-8 sm:px-6">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-black/[0.04]" />)}</div>;
    return (
      <div className="px-4 py-24 text-center">
        <Stethoscope className="mx-auto h-9 w-9 text-[#173B2E]/40" />
        <p className="mt-3 font-semibold text-[#132A20]">{own ? "Your login isn't linked to a doctor" : "Doctor not found"}</p>
        <p className="mt-1 text-sm text-[#132A20]/60">{own ? "Ask the owner or an admin to link it in Company settings → Doctors." : all.error ? doctorErrorText(all.error) : "They may have been deleted."}</p>
        {!own && <Button asChild variant="outline" className="mt-5 h-11 rounded-xl"><Link to="/doctors">All doctors</Link></Button>}
      </div>
    );
  }

  const copyLink = async () => {
    const link = `${window.location.origin}/book?doctor=${doctor.id}`;
    try { await navigator.clipboard.writeText(link); toast({ title: "Booking link copied", description: "It opens the booking page with this doctor chosen." }); }
    catch { toast({ title: "Copy this link", description: link }); }
  };
  const s = stats.data;
  const months = fillMonths(s?.months ?? []);
  const max = Math.max(1, ...months.map((m) => Number(m.sales)));
  const tiles = s ? [
    { label: "Invoices", value: s.invoices.toLocaleString("en-IN") },
    { label: "Customers", value: s.customers.toLocaleString("en-IN") },
    { label: "Total billed", value: money(s.sales) },
    { label: "Received", value: money(s.paid) },
    { label: "Still due", value: money(s.due) },
  ] : [];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      {!own && <Link to="/doctors" className="mb-2 inline-flex min-h-[36px] items-center text-sm font-medium text-[#173B2E] hover:underline"><ArrowLeft className="mr-1 h-4 w-4" />All doctors</Link>}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h1 className="break-words text-2xl font-bold tracking-tight text-[#132A20] sm:text-3xl">{doctor.name}</h1>
          <p className="mt-1 text-sm text-[#132A20]/60">{[doctor.specialization, doctor.clinic, doctor.phone].filter(Boolean).join(" · ") || "Reference doctor"}</p>
          {doctor.is_active && doctor.takes_appointments && <button type="button" onClick={() => void copyLink()} className="mt-1 inline-flex min-h-[36px] items-center text-sm font-medium text-[#173B2E] hover:underline"><Copy className="mr-1.5 h-3.5 w-3.5" />Copy booking link</button>}
        </div>
        <PeriodPicker p={{ ...period, setKey: (k) => { setShown(PAGE); period.setKey(k); } }} />
      </div>

      {own ? <MyAppointments /> : has("appointments") && <MyAppointments doctorId={doctor.id} />}
      {(own || has("appointments")) && <DoctorTimings doctorId={own ? null : doctor.id} />}

      {stats.error ? <p className={`${card} mt-6 p-6 text-sm text-red-600`}>{doctorErrorText(stats.error)}</p>
        : !s ? <div className="mt-6 space-y-3">{[0, 1].map((i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-black/[0.04]" />)}</div>
        : (
          <div className={stats.isPlaceholderData ? "opacity-60 transition-opacity" : ""}>
            <dl className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
              {tiles.map((t) => (
                <div key={t.label} className={`${card} p-4`}>
                  <dt className="text-xs text-[#132A20]/60">{t.label}</dt>
                  <dd className="mt-1 break-words text-xl font-bold tabular-nums text-[#132A20]">{t.value}</dd>
                </div>
              ))}
            </dl>

            {s.invoices === 0 ? (
              <p className={`${card} mt-4 px-6 py-14 text-center text-sm text-[#132A20]/60`}>No invoices with this doctor in this period.</p>
            ) : (
              <>
                <div className="mt-4 grid gap-4 lg:grid-cols-5">
                  <section className={`${card} p-5 lg:col-span-3`}>
                    <h2 className="font-semibold text-[#132A20]">Billed each month</h2>
                    <ul className="mt-4 space-y-2.5">
                      {months.map((m) => (
                        <li key={m.month} className="grid grid-cols-[56px_1fr_132px] items-center gap-3 text-sm">
                          <span className="text-[#132A20]/60">{monthName(m.month)}</span>
                          <span className="h-5"><span className="block h-full rounded-r bg-[#173B2E]" style={{ width: `${(Number(m.sales) / max) * 100}%` }} /></span>
                          <span className="text-right tabular-nums text-[#132A20]">{money(m.sales)} <span className="text-[#132A20]/50">({m.invoices})</span></span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-[#132A20]/50">Number of invoices in brackets{(s.months.length && fillMonths(s.months)[0].month > s.months[0].month) ? ". Showing the last 12 months" : ""}</p>
                  </section>
                  <section className={`${card} p-5 lg:col-span-2`}>
                    <h2 className="font-semibold text-[#132A20]">Top products</h2>
                    <ul className="mt-3 divide-y divide-black/[0.06]">
                      {s.products.map((p) => (
                        <li key={p.name} className="flex items-baseline gap-3 py-2 text-sm">
                          <span className="min-w-0 flex-1 truncate text-[#132A20]" title={p.name}>{p.name}</span>
                          <span className="text-xs text-[#132A20]/55">× {Number(p.quantity)}</span>
                          <span className="tabular-nums text-[#132A20]">{money(p.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>

                <section className={`${card} mt-4 overflow-hidden`}>
                  <header className="flex items-center justify-between gap-3 border-b border-black/[0.06] px-4 py-3 sm:px-5">
                    <h2 className="font-semibold text-[#132A20]">Invoices</h2>
                    <Button variant="outline" size="sm" className="h-9 rounded-lg" onClick={() => exportCsv(doctor.name, s.list)}><Download className="mr-1.5 h-4 w-4" />Export CSV</Button>
                  </header>
                  <ul className="divide-y divide-black/[0.06]">
                    {s.list.slice(0, shown).map((i) => (
                      <li key={i.id} className="flex min-h-[60px] items-center gap-3 px-4 py-2.5 sm:px-5">
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[#132A20]">{i.customer_name}</span>
                          <span className="block truncate text-xs text-[#132A20]/55">#{i.invoice_number} · {niceDate(i.invoice_date)}</span>
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone(i.payment_status)}`}>{i.payment_status}</span>
                        <span className="w-24 text-right text-sm font-bold tabular-nums text-[#132A20]">{money(i.total)}</span>
                      </li>
                    ))}
                  </ul>
                  {s.list.length > shown && <div className="border-t border-black/[0.06] p-3 text-center"><Button variant="ghost" className="h-10" onClick={() => setShown((n) => n + PAGE)}>Show more ({s.list.length - shown} left)</Button></div>}
                  {s.invoices > s.list.length && <p className="border-t border-black/[0.06] px-5 py-3 text-xs text-[#132A20]/55">The list and the export have the latest {s.list.length} invoices. Choose shorter dates to see older ones. The totals above include all {s.invoices}.</p>}
                </section>
              </>
            )}
          </div>
        )}
    </div>
  );
};

export default DoctorDashboard;