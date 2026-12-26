// 📁 safesight/src/pages/AppointmentStatus.tsx
// PUBLIC: /appointment/:token. The customer's private link: see the appointment, or cancel it.
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Copy, Phone, XCircle } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { appointmentErrorText, cancelMyAppointment, dayLabel, lookupAppointment, timeLabel } from "@/lib/appointmentData";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const AppointmentStatus = () => {
  const { token = "" } = useParams();
  const justBooked = !!(useLocation().state as { booked?: boolean } | null)?.booked;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const q = useQuery({ queryKey: ["public-appointment", token], enabled: UUID.test(token), queryFn: () => lookupAppointment(token), staleTime: 0, refetchInterval: 60_000 });
  const a = q.data;

  if (q.isLoading) return <div className="mx-auto max-w-lg px-4 py-12"><div className="h-72 animate-pulse rounded-2xl bg-black/[0.04]" /></div>;
  if (!a) return (
    <div className="mx-auto max-w-md px-4 py-24 text-center"><h1 className="text-xl font-bold text-[#132A20]">{q.error ? "Couldn't open this appointment" : "Appointment not found"}</h1>
      <p className="mt-1 text-[#132A20]/65">{q.error ? appointmentErrorText(q.error) : "Check that you opened the full link."}</p>
      {q.error ? <Button variant="outline" className="mt-5 h-11 rounded-xl" onClick={() => void q.refetch()}>Try again</Button> : <Button asChild variant="outline" className="mt-5 h-11 rounded-xl"><Link to="/book">Book an appointment</Link></Button>}</div>
  );

  const head = {
    pending: { icon: Clock, cls: "text-amber-600", title: justBooked ? "Request sent" : "Waiting for confirmation", text: "Your time is held. Come back to this page to see when it's confirmed." },
    confirmed: { icon: CheckCircle2, cls: "text-emerald-600", title: "Your appointment is confirmed", text: "We look forward to seeing you." },
    done: { icon: CheckCircle2, cls: "text-emerald-600", title: "Visit completed", text: "Thank you for coming." },
    cancelled: { icon: XCircle, cls: "text-red-600", title: "Appointment cancelled", text: a.cancelled_by === "customer" ? "You cancelled this appointment." : a.cancel_reason || "Please book another time or call us." },
    no_show: { icon: XCircle, cls: "text-zinc-500", title: "You missed this appointment", text: "You're welcome to book another time." },
  }[a.status];
  const Icon = head.icon;
  const rows = [["Day", dayLabel(a.day)], ["Time", `${timeLabel(a.time)} (${a.minutes} minutes)`], ["Name", a.name], ["Visit for", a.service], ["Doctor", a.doctor], ["Place", [a.location, a.address || a.brand.address].filter(Boolean).join(", ")], ["Booking code", a.code]].filter((r) => r[1]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast({ title: "Link copied" }); } catch { toast({ title: "Copy the address from your browser's address bar" }); }
  };
  const cancel = async () => {
    setBusy(true);
    try { await cancelMyAppointment(token); toast({ title: "Appointment cancelled" }); } catch (e) { toast({ title: "Couldn't cancel", description: appointmentErrorText(e), variant: "destructive" }); }
    await q.refetch(); setBusy(false); setAsking(false);
  };

  return (
    <div className="mx-auto w-full max-w-lg px-4 py-8 sm:py-12">
      <div className="rounded-2xl border border-black/[0.08] bg-white p-5 sm:p-7">
        <Icon className={`h-10 w-10 ${head.cls}`} />
        <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#132A20]">{head.title}</h1>
        <p className="mt-1 text-[#132A20]/70">{head.text}</p>
        <dl className="mt-5 divide-y divide-black/[0.06] border-y border-black/[0.06]">
          {rows.map(([k, v]) => <div key={k} className="flex gap-4 py-2.5 text-sm"><dt className="w-28 shrink-0 text-[#132A20]/60">{k}</dt><dd className="min-w-0 whitespace-pre-line break-words font-medium text-[#132A20]">{v}</dd></div>)}
        </dl>
        {a.can_cancel && <p className="mt-4 text-sm text-[#132A20]/70">Save this link. It's the only way to see or cancel your appointment online.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {a.can_cancel && <Button className="h-11 rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]" onClick={() => void copy()}><Copy className="mr-1.5 h-4 w-4" />Copy link</Button>}
          {a.brand.phone && <Button asChild variant="outline" className="h-11 rounded-xl"><a href={`tel:${a.brand.phone.replace(/[^\d+]/g, "")}`}><Phone className="mr-1.5 h-4 w-4" />Call us</a></Button>}
          {a.can_cancel ? <Button variant="ghost" className="h-11 rounded-xl text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => setAsking(true)}>Cancel appointment</Button>
            : <Button asChild variant="outline" className="h-11 rounded-xl"><Link to="/book">Book another</Link></Button>}
        </div>
      </div>
      <AlertDialog open={asking} onOpenChange={(o) => { if (!busy) setAsking(o); }}>
        <AlertDialogContent className="w-[calc(100%-1.5rem)] rounded-2xl">
          <AlertDialogHeader><AlertDialogTitle>Cancel your appointment?</AlertDialogTitle><AlertDialogDescription>{dayLabel(a.day)} at {timeLabel(a.time)}. Someone else can then take this time.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy}>Keep it</AlertDialogCancel><Button variant="destructive" disabled={busy} onClick={() => void cancel()}>{busy ? "Cancelling…" : "Cancel appointment"}</Button></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default AppointmentStatus;