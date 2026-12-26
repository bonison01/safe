// 📁 invoicenov2/src/components/PunchInDialog.tsx
// src/components/PunchInDialog.tsx
// Daily punch-in. The layout is fixed from the first frame: every section reserves its
// space up front, so nothing jumps when the location or the photo arrives.
// Phones: opens as a bottom sheet with the buttons pinned to the bottom.
import { useEffect, useState } from "react";
import { fetchAttendanceSettings } from "@/lib/attendanceSetting";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/hooks/useCompany";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "@/hooks/use-toast";
import {
  Building2, Camera, CheckCircle2, Clock, Loader2, MapPin, RefreshCw, X, AlertCircle, Crosshair,
} from "lucide-react";
import {
  PHOTO_BUCKET,
  PositionInfo,
  compressImage,
  getLocation,
  getTodayStr,
} from "@/hooks/useAttendance";

interface PunchInDialogProps {
  user: { id: string; email?: string | null; user_metadata?: any } | null;
  ownerId: string | undefined;
  /** Change this number to open the dialog on demand (e.g. a "Punch in now" button) */
  openRequest?: number;
  /** Called after a successful punch-in, so the page can refresh its status */
  onPunched?: () => void;
}

interface CompanyOption {
  ownerId: string;
  name: string;
  isOwn: boolean;
  punchedAt: string | null; // set if already punched in today
}

// The owner id of the active company, whatever your useCompany calls it
const ownerIdOf = (c: any): string | undefined =>
  c?.ownerId ?? c?.companyOwnerId ?? c?.company_owner_id ?? c?.owner_id ?? undefined;

const formatTime = (iso: string | Date) =>
  new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

const PunchInDialog = ({ user, ownerId, openRequest, onPunched }: PunchInDialogProps) => {
  const { activeCompany } = useCompany();

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [loc, setLoc] = useState<PositionInfo | null>(null);
  const [locTried, setLocTried] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  const [now, setNow] = useState(new Date());

  const dismissKey =
    user && ownerId ? `punch-dismissed:${user.id}:${ownerId}:${getTodayStr()}` : "";

  // Live clock in the header while the dialog is open
  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, [open]);

  const fetchLocation = async () => {
    setLocating(true);
    const l = await getLocation();
    setLoc(l);
    setLocating(false);
    setLocTried(true);
  };

  // Every company this user can punch in for: their own first, then any they have a role in
  const loadCompanies = async (): Promise<CompanyOption[]> => {
    if (!user) return [];
    const today = getTodayStr();

    const { data: roles } = await (supabase as any)
      .from("user_roles")
      .select("company_owner_id")
      .eq("user_id", user.id);

    const otherIds = Array.from(
      new Set<string>(
        ((roles ?? []) as any[])
          .map((r) => r.company_owner_id as string)
          .filter((id) => id !== user.id)
      )
    );
    // Only companies that take attendance (Business settings → Take attendance)
    const enabled = await fetchAttendanceSettings([user.id, ...otherIds]);
    const ids: string[] = [user.id, ...otherIds].filter((id) => enabled[id]);
    if (!ids.length) return [];

    const names: Record<string, string> = {};
    try {
      const { data: biz } = await (supabase as any)
        .from("business_settings")
        .select("user_id, business_name")
        .in("user_id", ids);
      (biz ?? []).forEach((b: any) => {
        if (b.business_name) names[b.user_id] = b.business_name;
      });
    } catch {
      /* ignore */
    }

    // Name from the company switcher goes to the company it belongs to
    const switcherName: string | undefined = (activeCompany as any)?.companyName;
    if (switcherName) {
      const resolved = ownerIdOf(activeCompany);
      if (activeCompany?.isOwn) names[user.id] = switcherName;
      else if (resolved && resolved !== user.id) names[resolved] = switcherName;
    }

    const meta: any = user.user_metadata ?? {};
    const ownFallback = meta.business_name || meta.company_name || meta.full_name || "My Company";

    const { data: recs } = await (supabase as any)
      .from("attendance")
      .select("company_owner_id, punch_in_at")
      .eq("user_id", user.id)
      .eq("attendance_date", today)
      .in("company_owner_id", ids);

    const punched: Record<string, string> = {};
    (recs ?? []).forEach((r: any) => {
      punched[r.company_owner_id] = r.punch_in_at;
    });

    return ids.map((id, i) => ({
      ownerId: id,
      isOwn: id === user.id,
      name: names[id] || (id === user.id ? ownFallback : `Company ${i}`),
      punchedAt: punched[id] ?? null,
    }));
  };

  const openDialog = async (force: boolean) => {
    if (!user || !ownerId) return;
    if (!force && sessionStorage.getItem(dismissKey)) return;
    setLoadingCompanies(true);
    if (force) setOpen(true);
    const list = await loadCompanies();
    setLoadingCompanies(false);

    // Companies that take attendance and still need today's punch-in (own or shared)
    const pending = list.filter((c) => !c.punchedAt);
    const active = pending.find((c) => c.ownerId === ownerId);
    // Pop up whenever any of them is waiting — not only the company being viewed
    if (!force && !pending.length) return;
    if (force && !list.length) {
      setOpen(false);
      toast({ title: "Attendance is turned off", description: "None of your companies take attendance." });
      return;
    }

    setCompanies(list);
    // Pre-select the company being viewed; if it doesn't need it, every company that does
    setSelected(new Set(active ? [active.ownerId] : pending.map((c) => c.ownerId)));
    setOpen(true);
    if (!loc) fetchLocation();
  };

  // Open automatically if the active company has no punch-in today
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (cancelled) return;
      await openDialog(false);
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, ownerId]);

  // Open on demand (e.g. from a "Punch in now" button)
  useEffect(() => {
    if (openRequest) openDialog(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openRequest]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const toggleCompany = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      checked ? next.add(id) : next.delete(id);
      return next;
    });
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPreviewUrl(null);
  };

  const handleLater = () => {
    if (dismissKey) sessionStorage.setItem(dismissKey, "1");
    setOpen(false);
  };

  const handlePunchIn = async () => {
    if (!user || selected.size === 0) return;
    setSaving(true);

    const today = getTodayStr();
    const targets = companies.filter((c) => selected.has(c.ownerId) && !c.punchedAt);
    const failed: string[] = [];
    let photoFailed = false;

    let blob: Blob | null = null;
    if (photoFile) {
      try {
        blob = await compressImage(photoFile);
      } catch {
        photoFailed = true;
      }
    }

    for (const c of targets) {
      const { data: inserted, error } = await (supabase as any)
        .from("attendance")
        .insert({
          user_id: user.id,
          company_owner_id: c.ownerId,
          email: user.email ?? null,
          full_name: user.user_metadata?.full_name ?? null,
          attendance_date: today,
          punch_in_at: new Date().toISOString(),
          latitude: loc?.latitude ?? null,
          longitude: loc?.longitude ?? null,
          accuracy: loc?.accuracy ?? null,
          location_name: loc?.name ?? null,
        })
        .select("id")
        .single();

      // 23505 = already punched in (e.g. from another tab) — treat as done
      if (error && error.code !== "23505") {
        failed.push(c.name);
        continue;
      }

      if (blob && inserted?.id) {
        try {
          const path = `${c.ownerId}/${user.id}/${today}.jpg`;
          const { error: upErr } = await supabase.storage
            .from(PHOTO_BUCKET)
            .upload(path, blob, { contentType: "image/jpeg", upsert: true });
          if (upErr) throw upErr;
          const { error: updErr } = await (supabase as any)
            .from("attendance")
            .update({ photo_path: path })
            .eq("id", inserted.id);
          if (updErr) throw updErr;
        } catch {
          photoFailed = true;
        }
      }
    }

    const okCount = targets.length - failed.length;

    if (okCount > 0) {
      toast({
        title: "Punched in ✅",
        description:
          okCount === 1
            ? `Your attendance was recorded at ${formatTime(new Date())}.`
            : `Your attendance was recorded for ${okCount} companies.`,
      });
      onPunched?.();
    }
    if (failed.length > 0) {
      toast({
        title: "Punch-in failed",
        description: `Could not punch in for: ${failed.join(", ")}`,
        variant: "destructive",
      });
    }
    if (photoFailed) {
      toast({
        title: "Photo not saved",
        description: "You can add the photo later from the Attendance page.",
        variant: "destructive",
      });
    }

    setSaving(false);
    if (failed.length === 0) {
      setOpen(false);
      removePhoto();
    } else {
      setCompanies(await loadCompanies());
    }
  };

  const pendingSelected = companies.filter((c) => selected.has(c.ownerId) && !c.punchedAt).length;
  const allDone = companies.length > 0 && companies.every((c) => c.punchedAt);
  const locState: "loading" | "ok" | "missing" = locating || !locTried ? "loading" : loc ? "ok" : "missing";

  // Small round status mark used in section headers
  const Mark = ({ state }: { state: "done" | "wait" | "warn" | "optional" }) =>
    state === "done" ? <CheckCircle2 className="h-4 w-4 text-emerald-600" />
      : state === "wait" ? <Loader2 className="h-4 w-4 animate-spin text-[#132A20]/40" />
        : state === "warn" ? <AlertCircle className="h-4 w-4 text-amber-500" />
          : <span className="text-[11px] font-medium text-[#132A20]/40">Optional</span>;

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? setOpen(true) : handleLater())}>
      <DialogContent
        className={[
          // Fixed width on every screen; the content inside never changes it
          "flex w-full max-w-md flex-col gap-0 overflow-hidden border-0 p-0 shadow-2xl",
          // the built-in close (×) sits on the dark header
          "[&>button]:text-white [&>button]:opacity-80 [&>button:hover]:opacity-100",
          "sm:w-[calc(100%-2rem)] sm:rounded-3xl",
          // Phones: bottom sheet
          "max-sm:bottom-0 max-sm:top-auto max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:rounded-t-3xl",
          "max-h-[92dvh]",
        ].join(" ")}
      >
        {/* ── Header ── */}
        <div className="relative shrink-0 overflow-hidden bg-[#173B2E] px-5 pb-5 pt-5 text-white sm:px-6 sm:pt-6">
          <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-[#F2C14E]/25 blur-3xl" />
          {/* drag handle look on phones */}
          <div aria-hidden="true" className="mx-auto -mt-2 mb-3 h-1.5 w-10 rounded-full bg-white/25 sm:hidden" />
          <DialogHeader className="relative space-y-1 text-left">
            <p className="flex items-center gap-1.5 text-xs font-medium text-[#F2C14E]">
              <Clock className="h-3.5 w-3.5" />
              {now.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })} · {formatTime(now)}
            </p>
            <DialogTitle className="text-xl font-bold text-white sm:text-2xl">Punch in for today</DialogTitle>
            <DialogDescription className="text-sm text-white/70">
              Choose where you're working. Your location is recorded; a photo is optional.
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* ── Body (scrolls inside; the dialog itself keeps its size) ── */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[#FAF8F3] px-4 py-4 sm:px-6">

          {/* Company */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#132A20]/55">1 · Company</h3>
              <Mark state={loadingCompanies ? "wait" : pendingSelected > 0 || allDone ? "done" : "warn"} />
            </div>
            <div className="space-y-2">
              {loadingCompanies && companies.length === 0
                ? [0, 1].map((i) => <div key={i} className="h-[52px] animate-pulse rounded-xl bg-white ring-1 ring-black/5" />)
                : companies.map((c) => {
                    const on = !!c.punchedAt || selected.has(c.ownerId);
                    return (
                      <label
                        key={c.ownerId}
                        htmlFor={`co-${c.ownerId}`}
                        className={`flex min-h-[52px] items-center gap-3 rounded-xl bg-white px-3 py-2.5 ring-1 transition-colors ${
                          c.punchedAt
                            ? "ring-emerald-200"
                            : on
                              ? "cursor-pointer ring-2 ring-[#173B2E]"
                              : "cursor-pointer ring-black/10 hover:ring-black/25"
                        }`}
                      >
                        <Checkbox
                          id={`co-${c.ownerId}`}
                          checked={on}
                          disabled={!!c.punchedAt || saving}
                          onCheckedChange={(v) => toggleCompany(c.ownerId, !!v)}
                        />
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FAF8F3] text-[#173B2E]">
                          <Building2 className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-[#132A20]">{c.name}</span>
                          <span className="block truncate text-xs text-[#132A20]/50">{c.isOwn ? "Your company" : "Team member"}</span>
                        </span>
                        {c.punchedAt && (
                          <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> {formatTime(c.punchedAt)}
                          </span>
                        )}
                      </label>
                    );
                  })}
            </div>
          </section>

          {/* Location — fixed height in every state */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#132A20]/55">2 · Location</h3>
              <Mark state={locState === "loading" ? "wait" : locState === "ok" ? "done" : "warn"} />
            </div>
            <div className="grid h-[76px] grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-black/10">
              <span className={`flex h-10 w-10 items-center justify-center rounded-full ${
                locState === "missing" ? "bg-amber-50 text-amber-600" : "bg-emerald-50 text-emerald-700"
              }`}>
                {locState === "loading" ? <Crosshair className="h-5 w-5 animate-pulse" /> : <MapPin className="h-5 w-5" />}
              </span>

              <div className="min-w-0">
                {locState === "loading" ? (
                  <>
                    <p className="text-sm font-medium text-[#132A20]/70">Finding your location…</p>
                    <div className="mt-1.5 h-2.5 w-2/3 animate-pulse rounded bg-black/[0.06]" />
                  </>
                ) : locState === "ok" && loc ? (
                  <>
                    <p className="line-clamp-2 break-words text-sm font-medium leading-snug text-[#132A20]" title={loc.name ?? undefined}>
                      {loc.name ?? `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[#132A20]/50">±{Math.round(loc.accuracy)} m accuracy</p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium text-amber-800">Location not available</p>
                    <p className="truncate text-[11px] text-[#132A20]/50">Allow location in your browser, then retry</p>
                  </>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={fetchLocation}
                disabled={locating || saving}
                className="h-9 w-[84px] shrink-0 rounded-lg bg-white px-2"
              >
                {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : (
                  <><RefreshCw className="mr-1 h-3.5 w-3.5" />{loc ? "Refresh" : "Retry"}</>
                )}
              </Button>
            </div>
          </section>

          {/* Photo — the thumbnail space is always there */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#132A20]/55">3 · Photo</h3>
              <Mark state={photoFile ? "done" : "optional"} />
            </div>
            <div className="grid h-[96px] grid-cols-[72px_minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-white px-3 ring-1 ring-black/10">
              <div className="relative h-[72px] w-[72px] overflow-hidden rounded-xl bg-[#FAF8F3] ring-1 ring-black/5">
                {previewUrl ? (
                  <>
                    <img src={previewUrl} alt="Your photo" className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={removePhoto}
                      disabled={saving}
                      aria-label="Remove photo"
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/55 text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </>
                ) : (
                  <span className="flex h-full w-full items-center justify-center text-[#173B2E]/30">
                    <Camera className="h-6 w-6" />
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-[#132A20]">{photoFile ? "Photo added" : "Add a selfie"}</p>
                <p className="line-clamp-2 text-[11px] text-[#132A20]/50">
                  {photoFile ? "Tap Retake to change it." : "Helps confirm it's you. You can skip this."}
                </p>
              </div>
              <label
                htmlFor="punch-photo"
                className={`inline-flex h-9 w-[84px] shrink-0 cursor-pointer items-center justify-center rounded-lg border border-input bg-white text-sm font-medium hover:bg-accent ${
                  saving ? "pointer-events-none opacity-50" : ""
                }`}
              >
                <Camera className="mr-1 h-3.5 w-3.5" />{photoFile ? "Retake" : "Take"}
              </label>
              <input
                id="punch-photo"
                type="file"
                accept="image/*"
                capture="user"
                className="hidden"
                onChange={handlePhotoChange}
              />
            </div>
          </section>
        </div>

        {/* ── Footer (pinned) ── */}
        <div className="shrink-0 border-t border-black/[0.06] bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-5">
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <Button type="button" variant="outline" onClick={handleLater} disabled={saving} className="h-12 rounded-xl px-5 sm:h-11">
              Later
            </Button>
            <Button
              type="button"
              onClick={handlePunchIn}
              disabled={saving || pendingSelected === 0}
              className="h-12 rounded-xl bg-[#173B2E] text-base font-semibold text-[#F2C14E] hover:bg-[#0d251c] sm:h-11 sm:text-sm"
            >
              {saving ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Punching in…</>
              ) : allDone ? (
                "Already punched in"
              ) : pendingSelected > 1 ? (
                `Punch in · ${pendingSelected} companies`
              ) : (
                <><CheckCircle2 className="mr-2 h-4 w-4" />Punch in</>
              )}
            </Button>
          </div>
          {locState === "missing" && pendingSelected > 0 && (
            <p className="mt-2 text-center text-[11px] text-amber-700">You can punch in without a location, but it won't be recorded.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default PunchInDialog;