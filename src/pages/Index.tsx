// 📁 safesight/src/pages/Index.tsx
// Home: today's numbers, the doctors' schedule, events, sales and shortcuts. Only what this person can use.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router-dom";
import type { ComponentType, ReactNode } from "react";
import {
  Activity, BookOpen, Briefcase, CalendarCheck, CalendarClock, ChevronRight, Clock, CreditCard, FileSignature, FileText, HandCoins,
  IndianRupee, Package, PackageMinus, Plus, Receipt, Save, Settings, ShoppingCart, Upload, Users, Users2, Wallet,
} from "lucide-react";
import EventsPanel from "@/components/dashboard/EventsPanel";
import { SalesPanel, TopDoctorsPanel } from "@/components/dashboard/SalesPanels";
import SchedulePanel from "@/components/dashboard/SchedulePanel";
import { Button } from "@/components/ui/button";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import { useMyDoctor } from "@/hooks/useDoctors";
import { supabase } from "@/integrations/supabase/client";
import type { PermKey } from "@/lib/permissions";
import { countRequests, loadAppointments, timeLabel } from "@/lib/appointmentData";

type IconType = ComponentType<{ className?: string }>;
const CONTAINER = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8";
const money = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const ymd = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const tone = (st?: string | null) => st === "Paid" ? "bg-emerald-50 text-emerald-700" : st === "Partial" ? "bg-amber-50 text-amber-700" : "bg-red-50 text-red-600";

const Card = ({ className = "", children }: { className?: string; children: ReactNode }) => (
  <section className={`rounded-2xl border border-black/[0.08] bg-white ${className}`}>{children}</section>
);

const Stat = ({ icon: Icon, label, value, sub, tint, loading, onClick }: { icon: IconType; label: string; value: string; sub?: string; tint: string; loading: boolean; onClick: () => void }) => (
  <button type="button" onClick={onClick}
    className="flex items-center gap-3 rounded-2xl border border-black/[0.08] bg-white p-4 text-left transition hover:border-black/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E]/40">
    <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></span>
    <span className="min-w-0">
      <span className="block text-xs text-[#132A20]/55">{label}</span>
      {loading ? <span className="mt-1 block h-5 w-20 animate-pulse rounded bg-black/[0.06]" />
        : <span className="block truncate text-lg font-bold leading-tight text-[#132A20]">{value}</span>}
      {sub && !loading && <span className="block truncate text-xs text-[#132A20]/45">{sub}</span>}
    </span>
  </button>
);

const Index = () => {
  const navigate = useNavigate();
  const { me, has, isAdmin, displayName } = useMe();
  const { company } = useCompany();
  const { onlyDoctor } = useMyDoctor();
  const canInvoices = has("invoices");
  const canInventory = has("inventory");
  const qc = useQueryClient();
  const today = ymd();
  const canAppointments = has("appointments");
  const requests = useQuery({ queryKey: ["appointments", me?.id, "count"], enabled: canAppointments, queryFn: countRequests, refetchInterval: 60_000 });

  const stats = useQuery({
    queryKey: ["home", me?.id, today, canInvoices, canInventory],
    enabled: !!me,
    queryFn: async () => {
      const none = Promise.resolve({ data: null, error: null });
      const [sales, unpaid, recent, low, punch] = await Promise.all([
        canInvoices ? supabase.from("invoices").select("total").eq("invoice_date", today).eq("status", "final") : none,
        canInvoices ? supabase.from("invoices").select("total, amount_paid").eq("status", "final").neq("payment_status", "Paid").limit(5000) : none,
        canInvoices ? supabase.from("invoices").select("id, invoice_number, customer_name, total, payment_status, invoice_date")
          .order("created_at", { ascending: false }).limit(5) : none,
        canInventory ? supabase.from("v_stock_on_hand").select("variant_id").eq("is_low", true).limit(5000) : none,
        supabase.from("attendance").select("punch_in_at, punch_out_at").eq("user_id", me!.id).eq("attendance_date", today).maybeSingle(),
      ]);
      const s = (sales.data ?? []) as { total: number }[];
      const u = (unpaid.data ?? []) as { total: number; amount_paid: number }[];
      const lowIds = new Set(((low.data ?? []) as { variant_id: string | null }[]).map((r) => r.variant_id));
      return {
        sales: canInvoices ? { total: s.reduce((a, r) => a + Number(r.total), 0), count: s.length } : null,
        unpaid: canInvoices ? { total: u.reduce((a, r) => a + Number(r.total) - Number(r.amount_paid), 0), count: u.length } : null,
        recent: (recent.data ?? []) as { id: string; invoice_number: string; customer_name: string; total: number; payment_status: string | null; invoice_date: string }[],
        low: canInventory ? lowIds.size : null,
        punch: (punch.data ?? null) as { punch_in_at: string; punch_out_at: string | null } | null,
      };
    },
  });

  const visits = useQuery({ queryKey: ["appointments", me?.id, "today"], enabled: canAppointments, queryFn: () => loadAppointments("today"), refetchInterval: 60_000 });
  const todays = (visits.data ?? []).filter((a) => a.status !== "cancelled");
  const nowTime = new Date().toTimeString().slice(0, 5);
  const next = todays.find((a) => (a.status === "pending" || a.status === "confirmed") && a.start_time.slice(0, 5) >= nowTime);

  // A doctor's login has nothing else to see here
  if (onlyDoctor) return <Navigate to="/my-dashboard" replace />;

  const loading = stats.isLoading;
  const d = stats.data;
  const attendanceOn = (company?.attendance_enabled ?? true) && !me?.attendance_exempt;
  const firstName = displayName.split(" ")[0];
  const dateLine = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });

  const quick: { icon: IconType; label: string; to: string; perm: PermKey }[] = [
    { icon: CalendarClock, label: "Appointments", to: "/appointments", perm: "appointments" },
    { icon: Save, label: "Saved invoices", to: "/saved-invoices", perm: "invoices" },
    { icon: Users, label: "Customers", to: "/customers", perm: "customers" },
    { icon: Package, label: "Inventory", to: "/inventory", perm: "inventory" },
    { icon: BookOpen, label: "Cashbook", to: "/cashbook", perm: "cashbook" },
  ];

  const tools: { icon: IconType; label: string; to: string; show: boolean }[] = [
    { icon: Upload, label: "Bulk upload", to: "/bulk-upload", show: canInvoices },
    { icon: ShoppingCart, label: "Purchases", to: "/purchase-invoices", show: has("cashbook") },
    { icon: Wallet, label: has("cashflow_full") ? "Cashflow" : "Add expenses", to: "/cashflow", show: has("cashflow_expenses") },
    { icon: HandCoins, label: "Loans & borrowings", to: "/loans", show: has("loans") },
    { icon: CreditCard, label: "Employees & ID cards", to: "/employees", show: has("employees") },
    { icon: Briefcase, label: "HR · Job openings", to: "/hr", show: has("hr") },
    { icon: FileSignature, label: "Letters & notices", to: "/letters", show: has("letters") },
    { icon: CalendarCheck, label: "Attendance", to: "/attendance", show: true },
    { icon: Users2, label: "Team access", to: "/team-settings", show: has("team_settings") },
    { icon: Activity, label: "Activity log", to: "/activity-log", show: has("activity_log") },
    { icon: Settings, label: "Company settings", to: "/business-settings", show: isAdmin },
  ].filter((t) => t.show);

  const hasMain = canAppointments || canInvoices;
  const statCards = [
    ...(canAppointments ? [
      { icon: CalendarClock, label: "Appointments today", tint: "bg-sky-50 text-sky-700", value: visits.error ? "—" : String(todays.length),
        sub: next ? `Next at ${timeLabel(next.start_time)}` : todays.length ? "No more today" : "None booked", onClick: () => navigate("/appointments") },
    ] : []),
    ...(d?.sales || (loading && canInvoices) ? [
      { icon: IndianRupee, label: "Sales today", tint: "bg-emerald-50 text-emerald-700", value: d?.sales ? money(d.sales.total) : "—",
        sub: d?.sales ? plural(d.sales.count, "invoice") : undefined, onClick: () => navigate("/saved-invoices") },
      { icon: FileText, label: "Still to be paid", tint: "bg-red-50 text-red-600", value: d?.unpaid ? money(d.unpaid.total) : "—",
        sub: d?.unpaid ? plural(d.unpaid.count, "invoice") : undefined, onClick: () => navigate("/saved-invoices") },
    ] : []),
    ...(canInventory ? [
      { icon: PackageMinus, label: "Running low", tint: "bg-amber-50 text-amber-700",
        value: d?.low == null ? "—" : plural(d.low, "item"), sub: "Check inventory", onClick: () => navigate("/inventory") },
    ] : []),
    { icon: CalendarCheck, label: "Attendance", tint: "bg-violet-50 text-violet-700",
      value: d?.punch ? `In at ${timeOf(d.punch.punch_in_at)}` : attendanceOn ? "Not punched in" : "Not required",
      sub: d?.punch?.punch_out_at ? `Out at ${timeOf(d.punch.punch_out_at)}` : "Open attendance", onClick: () => navigate("/attendance") },
  ];

  return (
    <div className={`${CONTAINER} py-6 sm:py-8`}>
      <header>
        <p className="text-sm text-[#132A20]/55">{dateLine}</p>
        <h1 className="truncate text-2xl font-bold tracking-tight text-[#132A20] sm:text-3xl">{greeting()}, {firstName}</h1>
      </header>

      {!!requests.data && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-[#173B2E]/15 bg-white px-4 py-3">
          <p className="min-w-0 flex-1 text-sm font-medium text-[#132A20]">{requests.data} appointment request{requests.data === 1 ? "" : "s"} waiting for you to confirm.</p>
          <Button onClick={() => navigate("/appointments")} size="sm" variant="outline" className="h-9 rounded-lg px-4">See requests</Button>
        </div>
      )}

      {!loading && attendanceOn && !d?.punch && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <Clock className="h-5 w-5 shrink-0 text-amber-700" />
          <p className="min-w-0 flex-1 text-sm text-amber-900">You haven't punched in today.</p>
          <Button onClick={() => navigate("/attendance")} size="sm" className="h-9 rounded-lg bg-[#173B2E] px-4 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">Punch in</Button>
        </div>
      )}

      {(canInvoices || quick.some((q) => has(q.perm))) && (
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap">
          {canInvoices && (
            <Button onClick={() => navigate("/invoices")} className="col-span-2 h-11 rounded-xl bg-[#173B2E] px-5 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
              <Plus className="mr-1.5 h-4 w-4" /> New invoice
            </Button>
          )}
          {quick.filter((q) => has(q.perm)).map(({ icon: Icon, label, to }) => (
            <Button key={to} onClick={() => navigate(to)} variant="outline" className="h-11 rounded-xl border-black/10 bg-white px-4 text-[#132A20]">
              <Icon className="mr-1.5 h-4 w-4 text-[#173B2E]/70" /> {label}
            </Button>
          ))}
        </div>
      )}

      <div className="mt-8 flex items-baseline justify-between">
        <h2 className="text-base font-semibold text-[#132A20]">Today</h2>
        <button type="button" onClick={() => void qc.invalidateQueries()} className="text-sm font-medium text-[#173B2E] hover:underline">Refresh</button>
      </div>
      <div className={`mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 ${statCards.length > 4 ? "lg:grid-cols-3 xl:grid-cols-5" : "lg:grid-cols-4"}`}>
        {statCards.map((s) => <Stat key={s.label} {...s} loading={loading} />)}
      </div>

      {/* Two columns on a computer; on a phone one list, in the "order-" order */}
      <div className="mt-8 grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        {hasMain && (
        <div className="contents lg:col-span-2 lg:block lg:space-y-5">
        {canAppointments && <SchedulePanel className="order-1" />}
        {canInvoices && <SalesPanel className="order-3" />}
        {canInvoices && (
          <Card className="order-5 overflow-hidden">
            <header className="flex items-center justify-between border-b border-black/[0.06] px-4 py-3 sm:px-5">
              <h2 className="text-base font-semibold text-[#132A20]">Recent invoices</h2>
              <button type="button" onClick={() => navigate("/saved-invoices")} className="inline-flex items-center text-sm font-medium text-[#173B2E] hover:underline">
                View all <ChevronRight className="h-4 w-4" />
              </button>
            </header>
            {loading ? (
              <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-black/[0.04]" />)}</div>
            ) : !d?.recent.length ? (
              <div className="flex flex-col items-center px-6 py-12 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FAF8F3] text-[#173B2E]"><Receipt className="h-5 w-5" /></span>
                <p className="mt-3 font-medium text-[#132A20]">No invoices yet</p>
                <Button onClick={() => navigate("/invoices")} className="mt-4 h-10 rounded-xl bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]"><Plus className="mr-1.5 h-4 w-4" /> Create an invoice</Button>
              </div>
            ) : (
              <ul className="divide-y divide-black/[0.06]">
                {d.recent.map((r) => (
                  <li key={r.id}>
                    <button type="button" onClick={() => navigate(`/saved-invoices?open=${r.id}`)}
                      className="flex min-h-[60px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#FAF8F3] sm:px-5">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-[#132A20]">{r.customer_name || "Customer"}</span>
                        <span className="block truncate text-xs text-[#132A20]/50">#{r.invoice_number} · {new Date(r.invoice_date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                      </span>
                      <span className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline ${tone(r.payment_status)}`}>{r.payment_status ?? "Unpaid"}</span>
                      <span className="w-24 text-right text-sm font-bold text-[#132A20]">{money(Number(r.total))}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        </div>
        )}
        <div className={`contents lg:block lg:space-y-5 ${hasMain ? "" : "lg:col-span-3"}`}>
        <EventsPanel className="order-2" />
        {canInvoices && <TopDoctorsPanel className="order-4" />}
        {tools.length > 0 && (
          <Card className="order-6 p-2">
            <h2 className="px-3 pb-1 pt-2 text-base font-semibold text-[#132A20]">{hasMain ? "More" : "Your tools"}</h2>
            <div className={hasMain ? "" : "grid sm:grid-cols-2 lg:grid-cols-3"}>
              {tools.map(({ icon: Icon, label, to }) => (
                <button key={to} type="button" onClick={() => navigate(to)}
                  className="group flex min-h-[48px] w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-[#132A20] transition hover:bg-[#FAF8F3]">
                  <Icon className="h-[18px] w-[18px] shrink-0 text-[#173B2E]/70" />
                  <span className="flex-1 truncate">{label}</span>
                  <ChevronRight className="h-4 w-4 text-[#132A20]/25 transition group-hover:translate-x-0.5" />
                </button>
              ))}
            </div>
          </Card>
        )}
        </div>
      </div>
    </div>
  );
};

export default Index;