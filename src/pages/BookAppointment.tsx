// 📁 safesight/src/pages/BookAppointment.tsx
// PUBLIC: /book. Anyone can book a visit, no account needed. /book?doctor=<id> starts with that doctor chosen. The database checks every booking again.
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarX, Loader2, MapPin, Phone } from "lucide-react";
import SlotPicker from "@/components/appointments/SlotPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { appointmentErrorText, bookAppointment, dayLabel, isTaken, loadBookingPage, loadPublicSlots, timeLabel } from "@/lib/appointmentData";

const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t border-black/[0.08] py-6 first:border-0 first:pt-0"><h2 className="mb-3 text-lg font-semibold text-[#132A20]">{title}</h2>{children}</section>
);
const Choice = ({ on, title, sub, onClick }: { on: boolean; title: string; sub?: string | null; onClick: () => void }) => (
  <button type="button" aria-pressed={on} onClick={onClick}
    className={`min-h-[48px] rounded-xl border px-4 py-2.5 text-left transition ${on ? "border-[#173B2E] bg-[#173B2E]/[0.06] ring-1 ring-[#173B2E]" : "border-black/10 bg-white hover:border-[#173B2E]"}`}>
    <span className="block text-sm font-medium text-[#132A20]">{title}</span>{sub && <span className="block text-xs text-[#132A20]/60">{sub}</span>}
  </button>
);
const Call = ({ phone }: { phone?: string | null }) => phone
  ? <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="inline-flex min-h-[44px] items-center gap-2 font-medium text-[#173B2E] hover:underline"><Phone className="h-4 w-4" />{phone}</a> : null;
/** They looked at the doctors and don't mind who */
const NO_PREF = "any";
const field = "mt-1 h-12 rounded-xl bg-white text-base";

const BookAppointment = () => {
  const navigate = useNavigate();
  const page = useQuery({ queryKey: ["booking-page"], queryFn: loadBookingPage, staleTime: 0 });
  const p = page.data;
  const [pickedLoc, setLoc] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [pickedDoctor, setDoctor] = useState<string | null>(params.get("doctor"));
  // Only a doctor who can be booked now; with no doctors to choose from, there's no question
  const doctor = !p?.doctors?.length ? NO_PREF : pickedDoctor === NO_PREF || p.doctors.some((d) => d.id === pickedDoctor) ? pickedDoctor : null;
  const doctorId = doctor === NO_PREF ? null : doctor;
  const [service, setService] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", phone: "", email: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Start on the main location, so choosing a doctor shows dates and times straight away
  const loc = (p?.locations?.find((l) => l.id === pickedLoc) ?? p?.locations?.[0])?.id ?? null;

  const slots = useQuery({ queryKey: ["booking-slots", loc, doctor], enabled: !!p?.enabled && !!loc && !!doctor, queryFn: () => loadPublicSlots(loc!, doctorId), staleTime: 0, refetchInterval: 60_000 });
  const days = slots.data;
  // Start on the first day with a free time; drop a chosen time that is no longer free
  useEffect(() => {
    if (!days) return;
    const cur = days.find((d) => d.day === day);
    if (!cur?.slots.length) { setDay(days.find((d) => d.slots.length)?.day ?? null); setTime(null); }
    else if (time && !cur.slots.includes(time)) setTime(null);
  }, [days, day, time]);

  useEffect(() => { const t = document.title; if (p?.brand.name) document.title = `Book an appointment | ${p.brand.name}`; return () => { document.title = t; }; }, [p?.brand.name]);

  if (page.isLoading) return <div className="mx-auto max-w-2xl space-y-4 px-4 py-10">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-black/[0.04]" />)}</div>;
  if (!p) return (
    <div className="mx-auto max-w-md px-4 py-24 text-center"><p className="font-semibold text-[#132A20]">Couldn't open the booking page</p><p className="mt-1 text-sm text-[#132A20]/65">{appointmentErrorText(page.error)}</p>
      <Button variant="outline" className="mt-5 h-11 rounded-xl" onClick={() => void page.refetch()}>Try again</Button></div>
  );
  if (!p.enabled || !p.locations?.length) return (
    <div className="mx-auto max-w-md px-4 py-24 text-center"><CalendarX className="mx-auto h-9 w-9 text-[#173B2E]/50" /><h1 className="mt-3 text-xl font-bold text-[#132A20]">Online booking is closed right now</h1>
      <p className="mt-1 text-[#132A20]/65">{p.brand.phone ? `Please call ${p.brand.name} to book.` : "Please check again later."}</p><Call phone={p.brand.phone} /></div>
  );

  const place = p.locations.find((l) => l.id === loc);
  const needService = !!p.services?.length;
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const missing = !loc ? "Choose a location first." : !doctor ? "Choose a doctor, or no preference." : needService && !service ? "Choose what the visit is for." : !day || !time ? "Choose a day and time." : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (missing) { setError(missing); return; }
    if (f.phone.replace(/\D/g, "").length < 10) { setError("Please enter a valid phone number."); return; }
    setBusy(true); setError(null);
    try {
      const r = await bookAppointment({ ...f, location_id: loc, doctor_id: doctorId, service, day, time });
      navigate(`/appointment/${r.token}`, { replace: true, state: { booked: true } });
    } catch (err) {
      setBusy(false); setError(appointmentErrorText(err));
      if (isTaken(err)) { setTime(null); void slots.refetch(); }
    }
  };

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:py-12">
      <h1 className="text-3xl font-bold tracking-tight text-[#132A20]">Book an appointment</h1>
      <p className="mt-2 text-[#132A20]/70">at {p.brand.name}. You don't need an account.</p>
      {p.note && <p className="mt-4 whitespace-pre-line rounded-xl bg-[#F2C14E]/20 px-4 py-3 text-sm text-[#132A20]">{p.note}</p>}

      <form onSubmit={submit} className="mt-8" noValidate>
        {p.locations.length > 1 ? (
          <Step title="Where?"><div className="grid gap-2 sm:grid-cols-2">{p.locations.map((l) => <Choice key={l.id} on={loc === l.id} title={l.name} sub={l.address} onClick={() => { setLoc(l.id); setError(null); }} />)}</div></Step>
        ) : place && <p className="mb-6 flex items-start gap-2 text-sm text-[#132A20]/75"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /><span className="whitespace-pre-line">{[place.name, place.address || p.brand.address].filter(Boolean).join(", ")}</span></p>}

        {!!p.doctors?.length && (
          <Step title="Choose a doctor"><div className="grid gap-2 sm:grid-cols-2">
            {p.doctors.map((d) => <Choice key={d.id} on={doctor === d.id} title={d.name} sub={d.specialization} onClick={() => { setDoctor(d.id); setError(null); }} />)}
            <Choice on={doctor === NO_PREF} title="No preference" sub="Our staff will arrange a doctor for you" onClick={() => { setDoctor(NO_PREF); setError(null); }} />
          </div></Step>
        )}

        {needService && <Step title="What is the visit for?"><div className="grid gap-2 sm:grid-cols-2">{p.services!.map((s) => <Choice key={s} on={service === s} title={s} onClick={() => { setService(s); setError(null); }} />)}</div></Step>}

        <Step title="When?">
          {!loc || !doctor ? <p className="text-sm text-[#132A20]/65">Choose {!loc ? "a location" : "a doctor"} to see free times.</p>
            : slots.error && !days ? <p className="text-sm text-red-600">{appointmentErrorText(slots.error)} <button type="button" className="font-medium underline" onClick={() => void slots.refetch()}>Try again</button></p>
            : !days ? <div className="h-40 animate-pulse rounded-xl bg-black/[0.04]" />
            : !days.some((d) => d.slots.length) ? <div className="rounded-xl bg-white px-4 py-6 text-sm text-[#132A20]/75">No free times in the next {p.days_ahead} days{doctorId ? " with this doctor. Try another doctor, or call us" : ""}. <Call phone={p.brand.phone} /></div>
            : <SlotPicker days={days} day={day} time={time} onDay={(d) => { setDay(d); setTime(null); }} onTime={(t) => { setTime(t); setError(null); }} />}
        </Step>

        <Step title="Your details">
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label htmlFor="b-name">Full name</Label><Input id="b-name" autoComplete="name" required maxLength={120} value={f.name} onChange={set("name")} className={field} /></div>
            <div><Label htmlFor="b-phone">Phone number</Label><Input id="b-phone" type="tel" autoComplete="tel" required maxLength={25} value={f.phone} onChange={set("phone")} className={field} /></div>
            <div className="sm:col-span-2"><Label htmlFor="b-email">Email (optional)</Label><Input id="b-email" type="email" autoComplete="email" maxLength={200} value={f.email} onChange={set("email")} className={field} /></div>
            <div className="sm:col-span-2"><Label htmlFor="b-notes">Anything we should know? (optional)</Label><Textarea id="b-notes" rows={3} maxLength={1000} value={f.notes} onChange={set("notes")} className="mt-1 rounded-xl bg-white text-base" /></div>
          </div>
        </Step>

        <div className="border-t border-black/[0.08] pt-6">
          {day && time && <p className="mb-3 text-[#132A20]"><b>{dayLabel(day)}, {timeLabel(time)}</b>{doctorId ? ` with ${p.doctors!.find((d) => d.id === doctorId)?.name}` : ""}{place && p.locations.length > 1 ? ` at ${place.name}` : ""}</p>}
          {error && <p role="alert" className="mb-3 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <Button type="submit" disabled={busy} className="h-12 w-full rounded-xl bg-[#173B2E] text-base font-semibold text-[#F2C14E] hover:bg-[#0d251c]">{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{p.auto_confirm ? "Book appointment" : "Request appointment"}</Button>
          <p className="mt-3 text-sm text-[#132A20]/65">{p.auto_confirm ? "" : "We'll check your request and confirm it. "}Your details are only used for this appointment. <Link to="/privacy" className="underline">Privacy policy</Link></p>
        </div>
      </form>
    </div>
  );
};

export default BookAppointment;