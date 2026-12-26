// 📁 safesight/src/pages/Attendance.tsx
// Punch in / out for yourself; owner, admins and people with "Team attendance" also see the whole team.
import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useCachedState } from "@/hooks/useCachedState";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";
import {
  PHOTO_BUCKET,
  compressImage,
  getLocation,
  getTodayStr,
  reverseGeocode,
} from "@/hooks/useAttendance";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "@/hooks/use-toast";
import { Switch } from "@/components/ui/switch";
import { fetchAttendanceOff, setMemberAttendance } from "@/lib/attendanceSetting";
import { attendancePhotoPath } from "@/hooks/useAttendance";
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  LogIn,
  Loader2,
  LogOut,
  MapPin,
  UserCheck,
  UserX,
  Users,
} from "lucide-react";
import Navbar from "@/components/Navbar";

/** A row of public.attendance, with the place fields under the names this page uses */
interface AttendanceRecord {
  id: string;
  user_id: string;
  email: string | null;
  full_name: string | null;
  attendance_date: string;
  punch_in_at: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  location_name: string | null;
  photo_path: string | null;
  punch_out_at: string | null;
  out_latitude: number | null;
  out_longitude: number | null;
  out_accuracy: number | null;
  out_location_name: string | null;
}

interface Member {
  user_id: string;
  email: string;
}

const ATTENDANCE_SELECT = "*, app_users(full_name, email)";

const toRecord = (r: any): AttendanceRecord => ({
  id: r.id,
  user_id: r.user_id,
  email: r.app_users?.email ?? null,
  full_name: r.app_users?.full_name ?? null,
  attendance_date: r.attendance_date,
  punch_in_at: r.punch_in_at,
  latitude: r.in_lat,
  longitude: r.in_lng,
  accuracy: r.in_accuracy_m,
  location_name: r.in_place,
  photo_path: r.photo_path,
  punch_out_at: r.punch_out_at,
  out_latitude: r.out_lat,
  out_longitude: r.out_lng,
  out_accuracy: r.out_accuracy_m,
  out_location_name: r.out_place,
});

type Status = "working" | "completed" | "missed";

// ── helpers ──────────────────────────────────────────────
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

// The owner id of the active company, whatever your useCompany calls it
const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

const formatDate = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const diffMs = (inIso: string, outIso: string | null, now: number) =>
  Math.max(0, (outIso ? new Date(outIso).getTime() : now) - new Date(inIso).getTime());

const formatDuration = (ms: number) => {
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return `${h}h ${String(m).padStart(2, "0")}m`;
};

const initials = (s: string) =>
  s
    .split(/[\s@._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("") || "?";

const statusOf = (r: AttendanceRecord): Status =>
  r.punch_out_at ? "completed" : r.attendance_date === getTodayStr() ? "working" : "missed";

const hoursOf = (iso: string) => {
  const d = new Date(iso);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
};

const hourLabel = (h: number) => {
  const hh = ((Math.floor(h) % 24) + 24) % 24;
  const ap = hh >= 12 ? "pm" : "am";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}${ap}`;
};

const useNow = (ms: number) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
};

const csvEscape = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const mapLink = (lat: number | null, lon: number | null) =>
  lat != null && lon != null ? `https://www.google.com/maps?q=${lat},${lon}` : "";

const locText = (name: string | null, lat: number | null, lon: number | null) =>
  name || (lat != null && lon != null ? `${lat.toFixed(5)}, ${lon.toFixed(5)}` : "");

const firstOfMonth = () => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString("en-CA");
};

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("en-CA");
};

const shiftDate = (date: string, n: number) => {
  const d = new Date(date + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};

// Brand: deep green #173B2E, gold #F2C14E, cream #FAF8F3, ink #132A20 (same as Inventory)
const barClass: Record<Status, string> = {
  working: "bg-emerald-500",
  completed: "bg-[#173B2E]",
  missed: "bg-[#F2C14E]",
};

// ── small components ─────────────────────────────────────
const RailClock = () => {
  const now = useNow(1000);
  const d = new Date(now);
  return (
    <div className="rounded-xl bg-white/5 px-3 py-2.5">
      <p className="text-xl font-semibold tabular-nums">
        {d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}
      </p>
      <p className="text-[11px] text-white/60">
        {d.toLocaleDateString("en-IN", {
          weekday: "long",
          day: "2-digit",
          month: "short",
          year: "numeric",
        })}
      </p>
    </div>
  );
};

const Elapsed = ({ since }: { since: string }) => {
  const n = useNow(1000);
  const total = Math.max(0, Math.floor((n - new Date(since).getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p = (x: number) => String(x).padStart(2, "0");
  return (
    <p className="text-5xl font-bold tabular-nums tracking-tight">
      {p(h)}:{p(m)}:{p(s)}
    </p>
  );
};

const StatusBadge = ({ status }: { status: Status }) => {
  if (status === "working")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 whitespace-nowrap">
        <span className="relative flex h-1.5 w-1.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
        </span>
        Working
      </span>
    );
  if (status === "completed")
    return (
      <span className="inline-flex items-center rounded-full bg-[#173B2E]/10 px-2 py-0.5 text-[11px] font-medium text-[#173B2E] ring-1 ring-[#173B2E]/20 whitespace-nowrap">
        Completed
      </span>
    );
  return (
    <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200 whitespace-nowrap">
      No punch-out
    </span>
  );
};

const Avatar = ({ text, className = "" }: { text: string; className?: string }) => (
  <div
    className={`w-9 h-9 rounded-full bg-[#173B2E]/10 text-[#173B2E] flex items-center justify-center text-xs font-semibold shrink-0 ${className}`}
  >
    {initials(text)}
  </div>
);

// Place name on one line; resolves it from coordinates for older records
const LocationText = ({
  label,
  lat,
  lon,
  name,
  light = false,
}: {
  label?: string;
  lat: number | null;
  lon: number | null;
  name: string | null;
  light?: boolean;
}) => {
  const [resolved, setResolved] = useState<string | null>(name);

  useEffect(() => {
    setResolved(name);
    if (!name && lat != null && lon != null) {
      let cancelled = false;
      reverseGeocode(lat, lon).then((n) => {
        if (!cancelled && n) setResolved(n);
      });
      return () => {
        cancelled = true;
      };
    }
  }, [name, lat, lon]);

  const muted = light ? "text-white/60" : "text-[#132A20]/45";
  const base = light
    ? "text-white/85 hover:text-white"
    : "text-[#132A20]/70 hover:text-[#173B2E]";

  if (lat == null || lon == null)
    return (
      <span className={`flex items-center gap-1 text-[11px] ${muted}`}>
        <MapPin className="w-3 h-3 shrink-0" />
        {label ? `${label}: ` : ""}no location
      </span>
    );

  const text = resolved ?? `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  return (
    <a
      href={mapLink(lat, lon)}
      target="_blank"
      rel="noreferrer"
      title={text}
      className={`flex items-center gap-1 min-w-0 max-w-[260px] text-[11px] ${base}`}
    >
      <MapPin className="w-3 h-3 shrink-0" />
      <span className="truncate">
        {label && <span className="font-semibold">{label}: </span>}
        {text}
      </span>
    </a>
  );
};

// ── page ─────────────────────────────────────────────────
const Attendance = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin, has, loading: meLoading, displayName, role } = useMe();
  const { name: companyTitle } = useCompany();
  const now = useNow(30000);

  // Owner, admins and people with "Team attendance" see everyone
  const isAdminHere = isAdmin || has("attendance_view");

  const [myToday, setMyToday, hasToday] = useCachedState<AttendanceRecord[]>(`attendance-me:${getTodayStr()}`, []);
  const [fetchingToday, setLoadingToday] = useState(true);
  const loadingToday = fetchingToday && !hasToday;
  const [busyId, setBusyId] = useState<string | null>(null); // record id or "punch"

  const [selectedDate, setSelectedDate] = useState(getTodayStr());
  const [records, setRecords, hasRecords] = useCachedState<AttendanceRecord[]>(`attendance:${isAdminHere}:${selectedDate}`, []);
  const [members, setMembers] = useCachedState<Member[]>("attendance-members", []);
  const [fetchingList, setLoadingList] = useState(true);
  const loadingList = fetchingList && !hasRecords;

  // People whose attendance is turned off (owner / admin can change it)
  const [offIds, setOffIds] = useCachedState<Set<string>>("attendance-off", new Set());
  const offReady = isAdmin; // only the owner and admins see the on/off switches
  const [savingOff, setSavingOff] = useState<string | null>(null);

  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});

  // export
  const [exportFrom, setExportFrom] = useState(firstOfMonth());
  const [exportTo, setExportTo] = useState(getTodayStr());
  const [exportUser, setExportUser] = useState("all");
  const [exporting, setExporting] = useState(false);

  const companyName = (_id?: string) => companyTitle;

  const loadSignedUrls = useCallback(async (recs: AttendanceRecord[]) => {
    const paths = recs.map((r) => r.photo_path).filter(Boolean) as string[];
    if (paths.length === 0) return;
    const { data } = await supabase.storage
      .from(PHOTO_BUCKET)
      .createSignedUrls(paths, 3600);
    if (data) {
      setPhotoUrls((prev) => {
        const next = { ...prev };
        data.forEach((d) => {
          if (d.path && d.signedUrl) next[d.path] = d.signedUrl;
        });
        return next;
      });
    }
  }, []);

  // ── My punch-in today ──
  const fetchToday = useCallback(async () => {
    if (!user) return;
    setLoadingToday(true);
    const { data } = await supabase
      .from("attendance")
      .select(ATTENDANCE_SELECT)
      .eq("user_id", user.id)
      .eq("attendance_date", getTodayStr());
    const list = (data ?? []).map(toRecord);
    setMyToday(list);
    loadSignedUrls(list);
    setLoadingToday(false);
  }, [user, loadSignedUrls]);

  // ── Team (owner / admin / team attendance) or own history (otherwise) ──
  const fetchList = useCallback(async () => {
    if (!user) return;
    setLoadingList(true);

    if (isAdminHere) {
      const [{ data: recs }, { data: people }] = await Promise.all([
        supabase
          .from("attendance")
          .select(ATTENDANCE_SELECT)
          .eq("attendance_date", selectedDate)
          .order("punch_in_at", { ascending: true }),
        supabase
          .from("app_users")
          .select("id, email, full_name, attendance_exempt")
          .eq("status", "active")
          .order("full_name"),
      ]);

      const list = (recs ?? []).map(toRecord);
      setRecords(list);
      loadSignedUrls(list);

      setOffIds(new Set((people ?? []).filter((p: any) => p.attendance_exempt).map((p: any) => p.id as string)));
      setMembers(
        (people ?? []).map((p: any) => ({
          user_id: p.id,
          email: p.full_name ? `${p.full_name} (${p.email})` : p.email,
        }))
      );
    } else {
      const { data: recs } = await supabase
        .from("attendance")
        .select(ATTENDANCE_SELECT)
        .eq("user_id", user.id)
        .order("attendance_date", { ascending: false })
        .limit(30);
      const list = (recs ?? []).map(toRecord);
      setRecords(list);
      setMembers([]);
      loadSignedUrls(list);
    }
    setLoadingList(false);
  }, [user, isAdminHere, selectedDate, loadSignedUrls]);

  useEffect(() => {
    fetchToday();
  }, [fetchToday]);

  useEffect(() => {
    if (!meLoading) fetchList();
  }, [fetchList, meLoading]);

  // Owner / admin: turn attendance on or off for one person (yourself included)
  const toggleMember = async (m: Member, on: boolean) => {
    const prev = offIds;
    const next = new Set(prev);
    if (on) next.delete(m.user_id); else next.add(m.user_id);
    setOffIds(next);
    setSavingOff(m.user_id);
    try {
      await setMemberAttendance(m.user_id, on);
      const who = m.user_id === user?.id ? "you" : m.email;
      toast({
        title: on ? "Attendance turned on" : "Attendance turned off",
        description: on
          ? `${who === "you" ? "You'll" : `${who} will`} be asked to punch in again.`
          : `No punch-in reminder for ${who}, and not counted as absent.`,
      });
    } catch (err: any) {
      setOffIds(prev);
      toast({ title: "Couldn't change it", description: err.message || "Something went wrong.", variant: "destructive" });
    } finally {
      setSavingOff(null);
    }
  };

  const refreshAll = async () => {
    await fetchToday();
    await fetchList();
  };

  // ── Actions ─────────────────────────────────────────
  const handlePunchIn = async () => {
    if (!user) return;
    setBusyId("punch");
    const loc = await getLocation();
    const { error } = await (supabase as any).rpc("attendance_punch_in", {
      p_lat: loc?.latitude ?? null,
      p_lng: loc?.longitude ?? null,
      p_accuracy: loc?.accuracy ?? null,
      p_place: loc?.name ?? null,
    });
    if (error) {
      toast({ title: "Punch-in failed ❌", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Punched In ✅", description: "Your attendance is recorded." });
    }
    await refreshAll();
    setBusyId(null);
  };

  const handlePunchOut = async (rec: AttendanceRecord) => {
    setBusyId(rec.id);
    const loc = await getLocation();
    const { error } = await supabase
      .from("attendance")
      .update({
        punch_out_at: new Date().toISOString(),
        out_lat: loc?.latitude ?? null,
        out_lng: loc?.longitude ?? null,
        out_accuracy_m: loc?.accuracy ?? null,
        out_place: loc?.name ?? null,
      })
      .eq("id", rec.id);
    if (error) {
      toast({ title: "Punch-out failed ❌", description: error.message, variant: "destructive" });
    } else {
      toast({
        title: "Punched Out 👋",
        description: `Worked ${formatDuration(diffMs(rec.punch_in_at, new Date().toISOString(), Date.now()))} today.`,
      });
      await refreshAll();
    }
    setBusyId(null);
  };

  const handleUpdateLocation = async (rec: AttendanceRecord) => {
    setBusyId(rec.id);
    const loc = await getLocation();
    if (!loc) {
      toast({
        title: "Location unavailable",
        description: "Please allow location access in your browser and try again.",
        variant: "destructive",
      });
      setBusyId(null);
      return;
    }
    const { error } = await supabase
      .from("attendance")
      .update({
        in_lat: loc.latitude,
        in_lng: loc.longitude,
        in_accuracy_m: loc.accuracy,
        in_place: loc.name,
      })
      .eq("id", rec.id);
    if (error) {
      toast({ title: "Update failed ❌", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Location updated ✅" });
      await refreshAll();
    }
    setBusyId(null);
  };

  const handlePhoto = async (e: React.ChangeEvent<HTMLInputElement>, rec: AttendanceRecord) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    setBusyId(rec.id);
    try {
      const blob = await compressImage(file);
      const path = attendancePhotoPath(user.id, rec.attendance_date);
      const { error: upErr } = await supabase.storage
        .from(PHOTO_BUCKET)
        .upload(path, blob, { contentType: "image/jpeg" });
      if (upErr) throw upErr;

      const { error } = await supabase
        .from("attendance")
        .update({ photo_path: path })
        .eq("id", rec.id);
      if (error) throw error;

      toast({ title: "Photo saved ✅" });
      await refreshAll();
    } catch (err: any) {
      toast({
        title: "Photo upload failed ❌",
        description: err.message || "Something went wrong.",
        variant: "destructive",
      });
    }
    setBusyId(null);
  };

  // ── Export (CSV) ────────────────────────────────────
  const handleExport = async () => {
    if (exportFrom > exportTo) {
      toast({
        title: "Invalid range",
        description: "'From' date must be before 'To' date.",
        variant: "destructive",
      });
      return;
    }
    setExporting(true);
    try {
      const rows: AttendanceRecord[] = [];
      for (let from = 0; ; from += 1000) {
        let q = supabase
          .from("attendance")
          .select(ATTENDANCE_SELECT)
          .gte("attendance_date", exportFrom)
          .lte("attendance_date", exportTo)
          .order("attendance_date", { ascending: true })
          .order("punch_in_at", { ascending: true })
          .range(from, from + 999);
        if (exportUser !== "all") q = q.eq("user_id", exportUser);
        const { data, error } = await q;
        if (error) throw error;
        rows.push(...(data ?? []).map(toRecord));
        if (!data || data.length < 1000) break;
      }

      if (rows.length === 0) {
        toast({ title: "Nothing to export", description: "No records in this range." });
        return;
      }

      const header = [
        "Date",
        "Name",
        "Email",
        "Status",
        "Punch In",
        "Punch Out",
        "Hours Worked",
        "In Location",
        "In Map Link",
        "Out Location",
        "Out Map Link",
      ];
      const lines = rows.map((r) => {
        const hours = r.punch_out_at
          ? (diffMs(r.punch_in_at, r.punch_out_at, 0) / 3600000).toFixed(2)
          : "";
        const st = statusOf(r);
        const status =
          st === "completed" ? "Completed" : st === "working" ? "Working" : "No punch-out";
        return [
          r.attendance_date,
          r.full_name || r.email || r.user_id,
          r.email ?? "",
          status,
          formatTime(r.punch_in_at),
          r.punch_out_at ? formatTime(r.punch_out_at) : "",
          hours,
          locText(r.location_name, r.latitude, r.longitude),
          mapLink(r.latitude, r.longitude),
          locText(r.out_location_name, r.out_latitude, r.out_longitude),
          mapLink(r.out_latitude, r.out_longitude),
        ]
          .map(csvEscape)
          .join(",");
      });

      const csv = "\uFEFF" + [header.map(csvEscape).join(","), ...lines].join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const who =
        exportUser === "all"
          ? "all-team"
          : (members.find((m) => m.user_id === exportUser)?.email ?? "member").split("@")[0];
      const a = document.createElement("a");
      a.href = url;
      a.download = `attendance_${who}_${exportFrom}_to_${exportTo}.csv`.replace(/[^\w.\-]+/g, "_");
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      toast({ title: "Export ready ✅", description: `${rows.length} record(s) exported.` });
    } catch (err: any) {
      toast({
        title: "Export failed ❌",
        description: err.message || "Something went wrong.",
        variant: "destructive",
      });
    } finally {
      setExporting(false);
    }
  };

  if (meLoading) return null;

  const todayRec = myToday[0] ?? null;
  const presentIds = new Set(records.map((r) => r.user_id));
  const absent = members.filter((m) => !presentIds.has(m.user_id) && !offIds.has(m.user_id));
  const offCount = members.filter((m) => offIds.has(m.user_id)).length;
  const stillWorking = records.filter((r) => statusOf(r) === "working").length;

  const durationText = (r: AttendanceRecord) =>
    statusOf(r) === "missed" ? "—" : formatDuration(diffMs(r.punch_in_at, r.punch_out_at, now));

  const photoThumb = (r: AttendanceRecord, size = "w-9 h-9") =>
    r.photo_path && photoUrls[r.photo_path] ? (
      <a href={photoUrls[r.photo_path]} target="_blank" rel="noreferrer" className="shrink-0">
        <img
          src={photoUrls[r.photo_path]}
          alt="Attendance"
          className={`${size} rounded-full object-cover ring-2 ring-white shadow`}
        />
      </a>
    ) : null;

  // ── left rail: companies ────────────────────────────
  const rail = (
    <aside className="w-full lg:w-72 shrink-0 lg:sticky lg:top-4">
      <div className="relative overflow-hidden rounded-2xl bg-[#173B2E] text-white p-4 space-y-4 shadow-xl">
        <div className="absolute -right-8 -top-10 w-36 h-36 rounded-full bg-[#F2C14E]/10 pointer-events-none" />
        <div className="relative flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate("/")}
            className="h-8 w-8 p-0 bg-white/10 hover:bg-white/20 text-white"
            title="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </Button>
          <div>
            <p className="font-semibold leading-tight">Attendance</p>
            <p className="text-[11px] text-white/60">{companyTitle}</p>
          </div>
        </div>

        <div className="relative flex items-center gap-3 rounded-xl px-3 py-2.5 bg-white text-[#173B2E] shadow-lg">
          <div className="w-9 h-9 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 bg-[#173B2E] text-[#F2C14E]">
            {initials(displayName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold truncate">{displayName}</p>
            <p className="text-[11px] truncate text-[#173B2E]/60">
              {cap(role ?? "staff")} · {!todayRec ? "Not punched in" : statusOf(todayRec) === "working" ? "Working" : "Done today"}
            </p>
          </div>
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              !todayRec ? "bg-[#173B2E]/30" : statusOf(todayRec) === "working" ? "bg-emerald-400 animate-pulse" : "bg-[#F2C14E]"
            }`}
          />
        </div>

        <div className="relative">
          <RailClock />
        </div>
      </div>
    </aside>
  );

  // ── hero: my punch card for the selected company ────
  const hero = (() => {
    if (loadingToday) {
      return (
        <div className="rounded-2xl bg-white border border-black/10 p-6 text-sm text-[#132A20]/45">Loading...</div>
      );
    }
    const busy = todayRec ? busyId === todayRec.id : false;
    const st = todayRec ? statusOf(todayRec) : null;
    const ghost =
      "inline-flex items-center justify-center h-9 w-9 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer transition";

    return (
      <div className="relative overflow-hidden rounded-2xl bg-[#173B2E] text-white p-6 shadow-lg">
        <div className="absolute -right-10 -top-12 w-48 h-48 rounded-full bg-[#F2C14E]/10 pointer-events-none" />
        <div className="absolute -right-2 bottom-0 w-28 h-28 rounded-full bg-[#F2C14E]/10 pointer-events-none" />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="space-y-1">
            {!todayRec && (
              <>
                <p className="text-sm text-white/70">
                  You're not punched in yet today
                </p>
                <p className="text-3xl font-bold">Ready to start?</p>
              </>
            )}
            {todayRec && st === "working" && (
              <>
                <p className="text-sm text-white/70">
                  Working since {formatTime(todayRec.punch_in_at)}
                </p>
                <Elapsed since={todayRec.punch_in_at} />
              </>
            )}
            {todayRec && st === "completed" && (
              <>
                <p className="text-sm text-white/70">
                  {formatTime(todayRec.punch_in_at)} → {formatTime(todayRec.punch_out_at!)}
                </p>
                <p className="text-4xl font-bold">{durationText(todayRec)}</p>
                <p className="text-sm text-white/70">worked today</p>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {!todayRec && (
              <Button
                onClick={handlePunchIn}
                disabled={busyId === "punch"}
                className="h-11 px-6 bg-[#F2C14E] text-[#173B2E] hover:bg-[#e0af3a] font-semibold"
              >
                <LogIn className="w-4 h-4 mr-2" />
                {busyId === "punch" ? "Punching in..." : "Punch In"}
              </Button>
            )}

            {todayRec && (
              <>
                {!todayRec.punch_out_at && (
                  <Button
                    onClick={() => handlePunchOut(todayRec)}
                    disabled={busy}
                    className="h-11 px-6 bg-white text-red-600 hover:bg-red-50 font-semibold"
                  >
                    <LogOut className="w-4 h-4 mr-2" />
                    {busy ? "Working..." : "Punch Out"}
                  </Button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUpdateLocation(todayRec)}
                  className={ghost}
                  title={todayRec.latitude != null ? "Refresh location" : "Add location"}
                >
                  <MapPin className="w-4 h-4" />
                </button>

                <Label
                  htmlFor={`photo-${todayRec.id}`}
                  title={todayRec.photo_path ? "Retake photo" : "Add photo"}
                  className={`${ghost} ${busy ? "opacity-50 pointer-events-none" : ""}`}
                >
                  <Camera className="w-4 h-4" />
                </Label>
                <input
                  id={`photo-${todayRec.id}`}
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="hidden"
                  onChange={(e) => handlePhoto(e, todayRec)}
                />

                {photoThumb(todayRec, "w-11 h-11")}
              </>
            )}
          </div>
        </div>

        {todayRec && (
          <div className="relative mt-4 flex flex-wrap gap-x-6 gap-y-1">
            <LocationText
              light
              label="In"
              lat={todayRec.latitude}
              lon={todayRec.longitude}
              name={todayRec.location_name}
            />
            {todayRec.punch_out_at && (
              <LocationText
                light
                label="Out"
                lat={todayRec.out_latitude}
                lon={todayRec.out_longitude}
                name={todayRec.out_location_name}
              />
            )}
          </div>
        )}
      </div>
    );
  })();

  // ── team: day timeline ──────────────────────────────
  const isTodayView = selectedDate === getTodayStr();
  const nd = new Date(now);
  const nowH = nd.getHours() + nd.getMinutes() / 60;

  let lo = 9;
  let hi = 18;
  if (records.length > 0) {
    lo = Math.min(...records.map((r) => hoursOf(r.punch_in_at)));
    hi = Math.max(
      ...records.map((r) =>
        r.punch_out_at
          ? hoursOf(r.punch_out_at)
          : isTodayView
          ? nowH
          : hoursOf(r.punch_in_at) + 1
      )
    );
  }
  lo = Math.max(0, Math.floor(lo) - 1);
  hi = Math.min(24, Math.ceil(hi) + 1);
  if (hi - lo < 8) {
    hi = Math.min(24, lo + 8);
    lo = Math.max(0, hi - 8);
  }
  const span = hi - lo;
  const step = span <= 10 ? 1 : span <= 16 ? 2 : 3;
  const ticks: number[] = [];
  for (let t = lo; t <= hi; t += step) ticks.push(t);
  const pos = (h: number) => Math.min(100, Math.max(0, ((h - lo) / span) * 100));

  const rowGrid = "md:grid-cols-[220px_minmax(0,1fr)_150px]";

  const renderTimelineRow = (r: AttendanceRecord) => {
    const st = statusOf(r);
    const title = r.full_name || r.email || r.user_id;
    const inH = hoursOf(r.punch_in_at);
    const outH = r.punch_out_at ? hoursOf(r.punch_out_at) : isTodayView ? nowH : inH;
    const left = pos(inH);
    const width = Math.max(pos(Math.max(outH, inH)) - left, 0.9);

    return (
      <div
        key={r.id}
        className={`grid grid-cols-1 ${rowGrid} gap-x-4 gap-y-2 items-center px-4 py-3 border-t border-black/5 first:border-t-0 hover:bg-[#FAF8F3]/70`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <Avatar text={title} />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#132A20] truncate" title={title}>
              {title}
            </p>
            {r.full_name && r.email && (
              <p className="text-[11px] text-[#132A20]/45 truncate">{r.email}</p>
            )}
          </div>
        </div>

        <div className="min-w-0 space-y-1.5">
          <div className="relative h-5 rounded-full bg-black/[0.06] overflow-hidden">
            {ticks.map((t) => (
              <span
                key={t}
                className="absolute top-0 bottom-0 w-px bg-black/10"
                style={{ left: `${pos(t)}%` }}
              />
            ))}
            <div
              className={`absolute top-0.5 bottom-0.5 rounded-full ${barClass[st]}`}
              style={{ left: `${left}%`, width: `${width}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11px] text-[#132A20]/60">
            <span className="font-medium text-[#132A20]/80">
              {formatTime(r.punch_in_at)} → {r.punch_out_at ? formatTime(r.punch_out_at) : "…"}
            </span>
            <span className="font-semibold text-[#173B2E]">{durationText(r)}</span>
            <LocationText label="In" lat={r.latitude} lon={r.longitude} name={r.location_name} />
            {r.punch_out_at && (
              <LocationText
                label="Out"
                lat={r.out_latitude}
                lon={r.out_longitude}
                name={r.out_location_name}
              />
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 md:justify-end">
          <StatusBadge status={st} />
          {photoThumb(r)}
        </div>
      </div>
    );
  };

  const teamSection = (
    <div className="space-y-4">
      {/* summary + date nav */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-white border border-black/10 px-4 py-3">
        <div className="flex items-center gap-4 text-sm">
          <span className="flex items-center gap-1.5 text-[#132A20]/70">
            <Users className="w-4 h-4 text-[#173B2E]/50" />
            <b className="text-[#132A20]">{members.length}</b> team
          </span>
          <span className="text-emerald-700">
            <b>{records.length}</b> present
          </span>
          <span className="text-[#173B2E]">
            <b>{stillWorking}</b> working
          </span>
          <span className="text-red-600">
            <b>{absent.length}</b> absent
          </span>
          {offCount > 0 && (
            <span className="text-[#132A20]/50">
              <b>{offCount}</b> off
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}
            title="Previous day"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Input
            type="date"
            max={getTodayStr()}
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value || getTodayStr())}
            className="h-8 w-[150px] text-xs"
          />
          <Button
            variant="outline"
            size="sm"
            className="h-8 w-8 p-0"
            disabled={selectedDate >= getTodayStr()}
            onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}
            title="Next day"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 px-3 text-xs"
            onClick={() => setSelectedDate(getTodayStr())}
          >
            Today
          </Button>
        </div>
      </div>

      {/* timeline */}
      <div className="rounded-2xl bg-white border border-black/10 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-black/5 bg-[#FAF8F3]">
          <p className="text-sm font-semibold text-[#132A20]">
            Day timeline · <span className="font-normal text-[#132A20]/60">{formatDate(selectedDate)}</span>
          </p>
          <div className="hidden sm:flex items-center gap-3 text-[11px] text-[#132A20]/60">
            <span className="flex items-center gap-1">
              <span className="w-3 h-1.5 rounded-full bg-emerald-500" />
              working
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-1.5 rounded-full bg-[#173B2E]" />
              completed
            </span>
            <span className="flex items-center gap-1">
              <span className="w-3 h-1.5 rounded-full bg-[#F2C14E]" />
              no punch-out
            </span>
          </div>
        </div>

        {loadingList ? (
          <p className="p-6 text-sm text-[#132A20]/45">Loading...</p>
        ) : records.length === 0 ? (
          <p className="p-10 text-center text-sm text-[#132A20]/45">
            No attendance recorded for this date.
          </p>
        ) : (
          <>
            {/* axis */}
            <div className={`hidden md:grid ${rowGrid} gap-x-4 px-4 pt-3`}>
              <span />
              <div className="relative h-4">
                {ticks.map((t) => (
                  <span
                    key={t}
                    className="absolute text-[10px] text-[#132A20]/45 -translate-x-1/2"
                    style={{ left: `${pos(t)}%` }}
                  >
                    {hourLabel(t)}
                  </span>
                ))}
              </div>
              <span />
            </div>
            {records.map(renderTimelineRow)}
          </>
        )}
      </div>

      {/* absent */}
      {!loadingList && absent.length > 0 && (
        <div className="rounded-2xl bg-white border border-black/10 p-4 space-y-3">
          <p className="text-sm font-semibold text-[#132A20] flex items-center gap-2">
            <UserX className="w-4 h-4 text-red-500" /> Not punched in ({absent.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {absent.map((m) => (
              <span
                key={m.user_id}
                className="inline-flex items-center gap-2 rounded-full bg-red-50 pl-1 pr-3 py-1 text-xs text-red-800 ring-1 ring-red-100"
                title={m.email}
              >
                <span className="w-6 h-6 rounded-full bg-red-100 flex items-center justify-center text-[10px] font-semibold">
                  {initials(m.email)}
                </span>
                <span className="truncate max-w-[220px]">{m.email}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* who takes attendance (owner / admin) */}
      {!loadingList && offReady && members.length > 0 && (
        <div className="rounded-2xl bg-white border border-black/10 overflow-hidden">
          <div className="px-4 py-3 border-b border-black/5 bg-[#FAF8F3]">
            <p className="text-sm font-semibold text-[#132A20] flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#173B2E]" /> Who takes attendance
            </p>
            <p className="text-xs text-[#132A20]/60 mt-0.5">
              Turn it off for someone and they get no punch-in pop-up, banner or reminder, and aren't counted as absent.
              They can still punch in here if they want.
            </p>
          </div>
          <ul className="divide-y divide-black/5">
            {members.map((m) => {
              const on = !offIds.has(m.user_id);
              const me = m.user_id === user?.id;
              return (
                <li key={m.user_id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-[11px] font-semibold ${on ? "bg-[#173B2E]/10 text-[#173B2E]" : "bg-black/5 text-[#132A20]/40"}`}>
                    {initials(m.email)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm ${on ? "text-[#132A20]" : "text-[#132A20]/50"}`}>
                      {m.email}
                      {me && <span className="ml-1.5 rounded-full bg-[#F2C14E]/25 px-1.5 py-0.5 text-[10px] font-semibold text-[#7a5a0c]">You</span>}
                    </p>
                    <p className="text-[11px] text-[#132A20]/50">{on ? "Takes attendance" : "Attendance off"}</p>
                  </div>
                  {savingOff === m.user_id && <Loader2 className="w-4 h-4 animate-spin text-[#173B2E]" />}
                  <Switch
                    checked={on}
                    disabled={savingOff === m.user_id}
                    onCheckedChange={(v) => toggleMember(m, v)}
                    aria-label={`Attendance for ${m.email}`}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );

  // ── export (admin) ──────────────────────────────────
  const quickBtn = "h-7 px-3 text-xs rounded-full";
  const exportSection = (
    <div className="rounded-2xl bg-white border border-black/10 overflow-hidden">
      <div className="px-5 py-4 border-b border-black/5 bg-[#FAF8F3]">
        <p className="text-sm font-semibold text-[#132A20] flex items-center gap-2">
          <Download className="w-4 h-4 text-[#173B2E]" /> Export attendance
        </p>
        <p className="text-xs text-[#132A20]/60 mt-0.5">
          CSV for {companyName()} — opens in Excel or Google Sheets.
        </p>
      </div>

      <div className="p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-[minmax(220px,1fr)_170px_170px] gap-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Team member</Label>
            <Select value={exportUser} onValueChange={setExportUser}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All team members</SelectItem>
                {members.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="exp-from" className="text-xs">
              From
            </Label>
            <Input
              id="exp-from"
              type="date"
              max={getTodayStr()}
              value={exportFrom}
              onChange={(e) => setExportFrom(e.target.value)}
              className="h-9 text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="exp-to" className="text-xs">
              To
            </Label>
            <Input
              id="exp-to"
              type="date"
              max={getTodayStr()}
              value={exportTo}
              onChange={(e) => setExportTo(e.target.value)}
              className="h-9 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-[#132A20]/45">Quick range</span>
          <Button
            variant="outline"
            size="sm"
            className={quickBtn}
            onClick={() => {
              setExportFrom(getTodayStr());
              setExportTo(getTodayStr());
            }}
          >
            Today
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={quickBtn}
            onClick={() => {
              setExportFrom(daysAgo(6));
              setExportTo(getTodayStr());
            }}
          >
            Last 7 days
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={quickBtn}
            onClick={() => {
              setExportFrom(firstOfMonth());
              setExportTo(getTodayStr());
            }}
          >
            This month
          </Button>

          <Button
            onClick={handleExport}
            disabled={exporting}
            className="ml-auto h-9 bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c] font-semibold"
          >
            <Download className="w-4 h-4 mr-2" />
            {exporting ? "Preparing..." : "Download CSV"}
          </Button>
        </div>

        <p className="text-[11px] text-[#132A20]/45">
          Columns: date, name, email, company, status, punch in/out, hours worked, location names
          and map links.
        </p>
      </div>
    </div>
  );

  // ── history (non-admin of this company) ─────────────
  const historySection = (
    <div className="rounded-2xl bg-white border border-black/10 overflow-hidden">
      <div className="px-5 py-3 border-b border-black/5 bg-[#FAF8F3]">
        <p className="text-sm font-semibold text-[#132A20]">
          My history · <span className="font-normal text-[#132A20]/60">last 30 days</span>
        </p>
      </div>
      {loadingList ? (
        <p className="p-6 text-sm text-[#132A20]/45">Loading...</p>
      ) : records.length === 0 ? (
        <p className="p-10 text-center text-sm text-[#132A20]/45">
          No attendance records yet.
        </p>
      ) : (
        records.map((r) => {
          const st = statusOf(r);
          const d = new Date(r.attendance_date + "T00:00:00");
          return (
            <div
              key={r.id}
              className="flex items-center gap-4 px-5 py-3 border-t border-black/5 first:border-t-0 hover:bg-[#FAF8F3]/70"
            >
              <div className="w-12 shrink-0 rounded-xl bg-[#FAF8F3] py-1.5 text-center">
                <p className="text-lg font-bold leading-none text-[#173B2E]">{d.getDate()}</p>
                <p className="text-[10px] uppercase text-[#173B2E]/50 mt-0.5">
                  {d.toLocaleDateString("en-IN", { month: "short" })}
                </p>
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <p className="text-sm font-medium text-[#132A20]/85">
                  {formatTime(r.punch_in_at)} → {r.punch_out_at ? formatTime(r.punch_out_at) : "…"}
                  <span className="ml-3 font-semibold text-[#173B2E]">{durationText(r)}</span>
                </p>
                <div className="flex flex-wrap gap-x-4">
                  <LocationText label="In" lat={r.latitude} lon={r.longitude} name={r.location_name} />
                  {r.punch_out_at && (
                    <LocationText
                      label="Out"
                      lat={r.out_latitude}
                      lon={r.out_longitude}
                      name={r.out_location_name}
                    />
                  )}
                </div>
              </div>

              <StatusBadge status={st} />
              {photoThumb(r)}
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF8F3]">
      <Navbar />
      <div className="w-full px-4 lg:px-8 py-6">
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {rail}

          <main className="flex-1 min-w-0 w-full space-y-5">
            {/* company header */}
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#173B2E]/60">
                  Attendance
                </p>
                <h1 className="text-3xl font-bold tracking-tight text-[#132A20] leading-tight">
                  {companyName()}
                </h1>
              </div>
              <p className="flex items-center gap-1.5 text-sm text-[#132A20]/60">
                <Clock className="w-4 h-4" />
                {formatDate(getTodayStr())}
              </p>
            </div>

            {hero}

            {isAdminHere ? (
              <Tabs defaultValue="team" className="w-full">
                <TabsList className="mb-4 h-9 rounded-full bg-white border border-black/10 p-1">
                  <TabsTrigger
                    value="team"
                    className="rounded-full text-xs px-4 h-7 data-[state=active]:bg-[#173B2E] data-[state=active]:text-white"
                  >
                    Team today
                  </TabsTrigger>
                  <TabsTrigger
                    value="export"
                    className="rounded-full text-xs px-4 h-7 data-[state=active]:bg-[#173B2E] data-[state=active]:text-white"
                  >
                    Export
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="team" className="mt-0">
                  {teamSection}
                </TabsContent>
                <TabsContent value="export" className="mt-0">
                  {exportSection}
                </TabsContent>
              </Tabs>
            ) : (
              historySection
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

export default Attendance;