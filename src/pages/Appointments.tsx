// 📁 safesight/src/pages/Appointments.tsx
// Staff: confirm requests, see today's and upcoming visits, book for someone, and change the booking rules.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Check, Copy, ExternalLink, Loader2, MessageCircle, MoreVertical, Pencil, Phone, Search, Settings, Trash2, UserX, X } from "lucide-react";
import AppointmentDialog from "@/components/appointments/AppointmentDialog";
import AppointmentSettingsDialog from "@/components/appointments/AppointmentSettingsDialog";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCompany } from "@/hooks/useCompany";
import { useMe } from "@/hooks/useMe";
import { toast } from "@/hooks/use-toast";
import {
  appointmentErrorText, countRequests, dayLabel, deleteAppointment, loadAppointments, loadAppointmentSettings, setAppointmentStatus,
  statusInfo, timeLabel, todayIST, whatsappUrl, type Appointment, type AppointmentStatus, type Tab,
} from "@/lib/appointmentData";

const TABS: { key: Tab; label: string; empty: string }[] = [
  { key: "requests", label: "Requests", empty: "No requests waiting." },
  { key: "today", label: "Today", empty: "No appointments today." },
  { key: "upcoming", label: "Upcoming", empty: "No upcoming appointments." },
  { key: "past", label: "Past", empty: "No past appointments." },
];

const Appointments = () => {
  const qc = useQueryClient();
  const { me, isAdmin } = useMe();
  const { name: company } = useCompany();
  const [picked, setTab] = useState<Tab | null>(null);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Appointment | "new" | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [asking, setAsking] = useState<{ a: Appointment; what: "cancel" | "delete" } | null>(null);
  const [reason, setReason] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const settings = useQuery({ queryKey: ["appointment-settings"], queryFn: loadAppointmentSettings });
  const waiting = useQuery({ queryKey: ["appointments", me?.id, "count"], queryFn: countRequests, refetchInterval: 60_000 });
  // Start on the requests if there are any, otherwise on today
  const tab: Tab = picked ?? (waiting.data ? "requests" : "today");
  const list = useQuery({ queryKey: ["appointments", me?.id, tab], enabled: picked !== null || !waiting.isLoading, queryFn: () => loadAppointments(tab), refetchInterval: 60_000 });
  const reload = () => { void qc.invalidateQueries({ queryKey: ["appointments"] }); void qc.invalidateQueries({ queryKey: ["appointment-staff-slots"] }); };

  const days = useMemo(() => {
    const s = q.trim().toLowerCase(), digits = s.replace(/\D/g, "");
    const by = new Map<string, Appointment[]>();
    (list.data ?? []).filter((a) => !s || [a.name, a.code, a.doctor_name, a.service, a.location_name].some((v) => (v ?? "").toLowerCase().includes(s)) || (digits.length > 2 && a.phone.replace(/\D/g, "").includes(digits)))
      .forEach((a) => by.set(a.day, [...(by.get(a.day) ?? []), a]));
    return [...by];
  }, [list.data, q]);

  const act = async (a: Appointment, fn: () => Promise<void>, title: string) => {
    setBusyId(a.id);
    try { await fn(); toast({ title }); setAsking(null); reload(); }
    catch (e) { toast({ title: "Couldn't do that", description: appointmentErrorText(e), variant: "destructive" }); }
    setBusyId(null);
  };
  const setStatus = (a: Appointment, s: AppointmentStatus, title: string) => act(a, () => setAppointmentStatus(a.id, s), title);
  const link = `${window.location.origin}/book`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(link); toast({ title: "Booking link copied" }); }
    catch { toast({ title: "Copy this link", description: link }); }
  };

  const row = (a: Appointment) => {
    const open = a.status === "pending" || a.status === "confirmed";
    const come = a.day <= todayIST();
    const busy = busyId === a.id;
    return (
      <li key={a.id} className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start sm:px-5">
        <div className="flex min-w-0 flex-1 gap-3">
          <span className="w-[72px] shrink-0 text-sm font-bold tabular-nums text-[#132A20]">{timeLabel(a.start_time)}</span>
          <div className="min-w-0 flex-1 text-sm">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold text-[#132A20]">{a.name}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${statusInfo(a.status).cls}`}>{a.status === "cancelled" && a.cancelled_by === "customer" ? "Cancelled by customer" : statusInfo(a.status).label}</span></p>
            <p className="mt-0.5 text-[#132A20]/65">{[a.service, a.doctor_name, a.location_name].filter(Boolean).join(" · ")}</p>
            <a href={`tel:${a.phone.replace(/[^\d+]/g, "")}`} className="mt-0.5 inline-flex min-h-[28px] items-center gap-1.5 text-[#173B2E] hover:underline"><Phone className="h-3.5 w-3.5" />{a.phone}</a>
            {a.notes && <p className="mt-1 whitespace-pre-line break-words rounded-lg bg-[#FAF8F3] px-3 py-2 text-[#132A20]/80">{a.notes}</p>}
            {a.cancel_reason && <p className="mt-1 text-[#132A20]/60">Reason: {a.cancel_reason}</p>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 pl-[84px] sm:pl-0">
          {busy && <Loader2 className="h-4 w-4 animate-spin text-[#132A20]/50" />}
          {a.status === "pending" && <Button size="sm" disabled={busy} className="h-10 rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]" onClick={() => void setStatus(a, "confirmed", "Appointment confirmed")}><Check className="mr-1 h-4 w-4" />Confirm</Button>}
          {a.status === "confirmed" && come && <Button size="sm" variant="outline" disabled={busy} className="h-10 rounded-xl" onClick={() => void setStatus(a, "done", "Marked as completed")}><Check className="mr-1 h-4 w-4" />Completed</Button>}
          <Button asChild size="sm" variant="outline" className="h-10 rounded-xl"><a href={whatsappUrl(a, company)} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4 text-green-600" />WhatsApp</a></Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon" variant="ghost" disabled={busy} className="h-10 w-10" aria-label={`More for ${a.name}`}><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="[&>*]:min-h-[40px]">
              <DropdownMenuItem onSelect={() => setEditing(a)}><Pencil className="mr-2 h-4 w-4" />Change details or time</DropdownMenuItem>
              {open && come && <DropdownMenuItem onSelect={() => void setStatus(a, "no_show", "Marked as didn't come")}><UserX className="mr-2 h-4 w-4" />Didn't come</DropdownMenuItem>}
              {open && <DropdownMenuItem onSelect={() => { setReason(""); setAsking({ a, what: "cancel" }); }}><X className="mr-2 h-4 w-4" />{a.status === "pending" ? "Decline" : "Cancel appointment"}</DropdownMenuItem>}
              {!open && <DropdownMenuItem onSelect={() => void setStatus(a, "confirmed", "Appointment confirmed again")}><Check className="mr-2 h-4 w-4" />Set back to confirmed</DropdownMenuItem>}
              {isAdmin && <DropdownMenuItem className="text-red-600" onSelect={() => setAsking({ a, what: "delete" })}><Trash2 className="mr-2 h-4 w-4" />Delete</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </li>
    );
  };

  const error = list.error ?? settings.error;
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">Appointments</h1>
        <div className="flex flex-wrap gap-2">
          {isAdmin && settings.data && <Button variant="outline" className="h-11 rounded-xl bg-white" onClick={() => setSettingsOpen(true)}><Settings className="mr-1.5 h-4 w-4" />Booking settings</Button>}
          <Button className="h-11 rounded-xl bg-[#173B2E] px-5 font-semibold text-[#F2C14E] hover:bg-[#0d251c]" onClick={() => setEditing("new")}><CalendarPlus className="mr-1.5 h-4 w-4" />New appointment</Button>
        </div>
      </div>

      {settings.data && (settings.data.enabled ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[#132A20]/70">
          <span>Public booking page:</span><a href="/book" target="_blank" rel="noreferrer" className="inline-flex min-h-[36px] items-center gap-1 break-all font-medium text-[#173B2E] hover:underline">{link}<ExternalLink className="h-3.5 w-3.5 shrink-0" /></a>
          <Button variant="ghost" size="sm" className="h-9" onClick={() => void copy()}><Copy className="mr-1.5 h-3.5 w-3.5" />Copy link</Button>
        </div>
      ) : (
        <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Online booking is off, so the public page doesn't take bookings. {isAdmin ? "Check the opening times in Booking settings, then turn it on there." : "The owner or an admin can turn it on."}</p>
      ))}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div role="tablist" aria-label="Appointments" className="flex overflow-x-auto rounded-xl bg-black/[0.05] p-1">
          {TABS.map((t) => (
            <button key={t.key} role="tab" type="button" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`flex h-10 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium sm:flex-none sm:px-4 ${tab === t.key ? "bg-white text-[#132A20] shadow-sm" : "text-[#132A20]/65 hover:text-[#132A20]"}`}>
              {t.label}{t.key === "requests" && !!waiting.data && <span className="rounded-full bg-[#F2C14E] px-1.5 text-xs font-bold text-[#132A20]">{waiting.data}</span>}
            </button>
          ))}
        </div>
        <div className="relative sm:w-64"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or code" aria-label="Search appointments" className="h-11 rounded-xl bg-white pl-9" /></div>
      </div>

      <div className="mt-4 space-y-4">
        {error ? <p className="rounded-2xl border border-black/[0.08] bg-white p-6 text-sm text-red-600">{appointmentErrorText(error)}</p>
          : !list.data ? [0, 1, 2].map((i) => <div key={i} className="h-20 animate-pulse rounded-2xl bg-black/[0.04]" />)
          : !days.length ? <p className="rounded-2xl border border-black/[0.08] bg-white px-6 py-14 text-center text-sm text-[#132A20]/60">{q ? "Nothing here matches your search." : TABS.find((t) => t.key === tab)!.empty}</p>
          : days.map(([day, items]) => (
            <section key={day} className="overflow-hidden rounded-2xl border border-black/[0.08] bg-white">
              <h2 className="border-b border-black/[0.06] px-4 py-2.5 text-sm font-semibold text-[#132A20] sm:px-5">{day === todayIST() ? `Today, ${dayLabel(day)}` : dayLabel(day)}</h2>
              <ul className="divide-y divide-black/[0.06]">{items.map(row)}</ul>
            </section>
          ))}
        {list.data?.length === 500 && <p className="text-center text-sm text-[#132A20]/60">Showing the first 500.</p>}
      </div>

      {editing && <AppointmentDialog appointment={editing === "new" ? null : editing} services={settings.data?.services ?? []} onClose={() => setEditing(null)} onSaved={reload} />}
      {settingsOpen && settings.data && <AppointmentSettingsDialog settings={settings.data} onClose={() => setSettingsOpen(false)} />}
      <AlertDialog open={!!asking} onOpenChange={(o) => { if (!o && !busyId) setAsking(null); }}>
        <AlertDialogContent className="w-[calc(100%-1.5rem)] rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.what === "delete" ? "Delete" : asking?.a.status === "pending" ? "Decline" : "Cancel"} {asking?.a.name}'s appointment?</AlertDialogTitle>
            <AlertDialogDescription>{asking?.what === "delete" ? "It's removed completely and the customer's link stops working. This can't be undone." : "The time becomes free again. The customer isn't told automatically, so send them a WhatsApp message or call."}</AlertDialogDescription>
          </AlertDialogHeader>
          {asking?.what === "cancel" && <div><Label htmlFor="ap-reason">Reason (optional, the customer can see it)</Label><Input id="ap-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 h-11 rounded-xl" /></div>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busyId}>Go back</AlertDialogCancel>
            <Button variant="destructive" disabled={!!busyId} onClick={() => asking && void (asking.what === "delete"
              ? act(asking.a, () => deleteAppointment(asking.a.id), "Appointment deleted") : act(asking.a, () => setAppointmentStatus(asking.a.id, "cancelled", reason.trim()), "Appointment cancelled"))}>
              {asking?.what === "delete" ? "Delete" : asking?.a.status === "pending" ? "Decline request" : "Cancel appointment"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Appointments;