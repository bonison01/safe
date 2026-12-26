// src/components/inventory/CameraScanDialog.tsx
// Scan barcodes with the phone / laptop camera — or type the code when the camera can't read it.
// Needs: npm i @zxing/browser @zxing/library
import { useEffect, useRef, useState } from "react";
import { BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { AlertCircle, Camera, CheckCircle2, Flashlight, FlashlightOff, Keyboard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { normalizeBarcode } from "@/lib/barcode";

/** What a scan handler can return: a message, or a message with success / failure */
export type ScanFeedback = string | { ok: boolean; message?: string } | void;

interface CameraScanDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Called for every code read or typed. Return (or resolve to) feedback to show in the window. */
  onDetected: (code: string) => ScanFeedback | Promise<ScanFeedback>;
  /** true = keep scanning (invoice: item after item); false = close after the first code */
  continuous?: boolean;
  title?: string;
}

interface RecentScan { id: number; code: string; ok: boolean; message: string; pending: boolean }

// Short sound + vibration: high beep = OK, low buzz = problem
const feedbackSound = (ok: boolean) => {
  try {
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? "sine" : "square";
    osc.frequency.value = ok ? 1250 : 220;
    gain.gain.value = ok ? 0.08 : 0.05;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(); osc.stop(ctx.currentTime + (ok ? 0.09 : 0.22));
    osc.onended = () => ctx.close();
  } catch { /* no sound available */ }
  try { navigator.vibrate?.(ok ? 50 : [80, 60, 80]); } catch { /* ignore */ }
};

const toFeedback = (fb: ScanFeedback, code: string): { ok: boolean; message: string } =>
  typeof fb === "string" ? { ok: true, message: fb }
    : fb ? { ok: fb.ok, message: fb.message || code }
      : { ok: true, message: code };

export function CameraScanDialog({ open, onOpenChange, onDetected, continuous = false, title = "Scan barcode" }: CameraScanDialogProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [status, setStatus] = useState<"starting" | "scanning" | "error">("starting");
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentScan[]>([]);
  const [flash, setFlash] = useState<"ok" | "err" | null>(null);
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({ available: false, on: false });
  const [typed, setTyped] = useState("");
  const typedRef = useRef<HTMLInputElement>(null);

  // Keep the latest props in refs, so the camera is started ONCE per opening and never restarted
  // just because the page behind re-rendered (that restart is what made the window flicker after a scan).
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const continuousRef = useRef(continuous);
  continuousRef.current = continuous;

  const controlsRef = useRef<IScannerControls | null>(null);
  const lastRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const idRef = useRef(0);
  const flashTimer = useRef<number | undefined>(undefined);

  // Runs one code (from the camera or typed) through the handler and shows the result
  const handleCode = (code: string) => {
    const id = ++idRef.current;
    setRecent((r) => [{ id, code, ok: true, message: "Checking…", pending: true }, ...r].slice(0, 4));
    Promise.resolve(onDetectedRef.current(code))
      .then((fb) => toFeedback(fb, code))
      .catch(() => ({ ok: false, message: `Couldn't use ${code}. Try again.` }))
      .then((res) => {
        feedbackSound(res.ok);
        setRecent((r) => r.map((x) => (x.id === id ? { ...x, ...res, pending: false } : x)));
        setFlash(res.ok ? "ok" : "err");
        window.clearTimeout(flashTimer.current);
        flashTimer.current = window.setTimeout(() => setFlash(null), 650);
      });
    if (!continuousRef.current) {
      controlsRef.current?.stop();
      onOpenChangeRef.current(false);
    }
  };
  const handleCodeRef = useRef(handleCode);
  handleCodeRef.current = handleCode;

  // Reset everything each time the window opens
  useEffect(() => {
    if (open) return;
    setStatus("starting"); setError(null); setRecent([]); setFlash(null); setTyped("");
    setTorch({ available: false, on: false });
    lastRef.current = { code: "", at: 0 };
  }, [open]);

  // Start the camera once the <video> is on screen; stop it when the window closes
  useEffect(() => {
    if (!open || !video) return;
    let stopped = false;

    // Browsers only allow the camera on https:// (or localhost). On http://192.168.x.x it's blocked outright.
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError(
        !window.isSecureContext
          ? "The camera only works when this app is opened with https://. You're on an http:// address, so the browser blocks the camera."
          : "This browser can't use the camera. Try Safari or Chrome.",
      );
      setTimeout(() => typedRef.current?.focus(), 50);
      return;
    }

    const reader = new BrowserMultiFormatReader();
    setStatus("starting");

    reader
      .decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        video,
        (result) => {
          if (!result || stopped) return;
          const code = normalizeBarcode(result.getText());
          if (!code) return;
          // The camera reads the same code many times a second — ignore repeats for 2.5 s
          const now = Date.now();
          if (code === lastRef.current.code && now - lastRef.current.at < 2500) return;
          lastRef.current = { code, at: now };
          handleCodeRef.current(code);
        },
      )
      .then((c) => {
        if (stopped) { c.stop(); return; }
        controlsRef.current = c;
        setStatus("scanning");
        setTorch({ available: typeof c.switchTorch === "function", on: false });
      })
      .catch((e: any) => {
        if (stopped) return;
        setStatus("error");
        setError(
          e?.name === "NotAllowedError" || e?.name === "SecurityError"
            ? "Camera access was blocked. Allow the camera for this site (iPhone: Settings → Safari → Camera → Allow), then reopen this window."
            : e?.name === "NotFoundError" || e?.name === "OverconstrainedError"
              ? "No camera found on this device."
              : e?.name === "NotReadableError"
                ? "The camera is being used by another app. Close it and try again."
                : `Couldn't start the camera${e?.message ? ` (${e.message})` : ""}.`,
        );
        setTimeout(() => typedRef.current?.focus(), 50);
      });

    return () => {
      stopped = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [open, video]);

  useEffect(() => () => window.clearTimeout(flashTimer.current), []);

  const toggleTorch = async () => {
    const c = controlsRef.current;
    if (!c?.switchTorch) return;
    try { await c.switchTorch(!torch.on); setTorch((t) => ({ ...t, on: !t.on })); }
    catch { setTorch({ available: false, on: false }); }
  };

  const submitTyped = () => {
    const code = normalizeBarcode(typed);
    if (!code) { typedRef.current?.focus(); return; }
    setTyped("");
    handleCode(code);
    if (continuousRef.current) setTimeout(() => typedRef.current?.focus(), 30);
  };

  const okCount = recent.filter((r) => r.ok && !r.pending).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-1.5rem)] max-w-md flex-col gap-0 overflow-hidden rounded-2xl p-0">
        {/* Scan-line animation (kept local so no Tailwind config change is needed) */}
        <style>{`@keyframes scanline{0%{top:10%}50%{top:86%}100%{top:10%}}`}</style>

        <DialogHeader className="space-y-1 px-5 pb-3 pt-5 text-left">
          <DialogTitle className="flex items-center gap-2 text-base text-[#132A20]">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#173B2E] text-[#F2C14E]">
              <Camera className="h-4 w-4" />
            </span>
            {title}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Hold the barcode inside the frame, about a hand's length from the camera.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-3 overflow-y-auto px-5 pb-4">
          {/* ── Camera ── */}
          <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-[#0b1511]">
            {open && <video ref={setVideo} className="h-full w-full object-cover" muted playsInline autoPlay />}

            {status !== "error" && (
              <div className="pointer-events-none absolute inset-0">
                {/* Dim everything outside the frame */}
                <div className="absolute left-1/2 top-1/2 h-[42%] w-[80%] -translate-x-1/2 -translate-y-1/2 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]">
                  {/* Corners */}
                  {[
                    "left-0 top-0 border-l-[3px] border-t-[3px] rounded-tl-xl",
                    "right-0 top-0 border-r-[3px] border-t-[3px] rounded-tr-xl",
                    "left-0 bottom-0 border-l-[3px] border-b-[3px] rounded-bl-xl",
                    "right-0 bottom-0 border-r-[3px] border-b-[3px] rounded-br-xl",
                  ].map((c) => (
                    <span key={c} className={`absolute h-6 w-6 transition-colors duration-200 ${c} ${
                      flash === "ok" ? "border-emerald-400" : flash === "err" ? "border-red-400" : "border-[#F2C14E]"}`} />
                  ))}
                  {/* Moving scan line */}
                  {status === "scanning" && !flash && (
                    <span className="absolute left-3 right-3 h-0.5 rounded-full bg-red-500 shadow-[0_0_10px_2px_rgba(239,68,68,0.6)]"
                      style={{ animation: "scanline 2.2s ease-in-out infinite" }} />
                  )}
                </div>

                {/* Green / red flash after a scan */}
                {flash && (
                  <div className={`absolute inset-0 flex items-center justify-center ${flash === "ok" ? "bg-emerald-500/25" : "bg-red-500/25"}`}>
                    {flash === "ok"
                      ? <CheckCircle2 className="h-14 w-14 text-white drop-shadow-lg" />
                      : <AlertCircle className="h-14 w-14 text-white drop-shadow-lg" />}
                  </div>
                )}
              </div>
            )}

            {/* Status pill */}
            <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
              {status === "starting" && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-xs text-white backdrop-blur">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Starting camera…
                </span>
              )}
              {status === "scanning" && !flash && (
                <span className="rounded-full bg-black/60 px-3 py-1 text-xs text-white backdrop-blur">Looking for a barcode…</span>
              )}
            </div>

            {/* Flashlight (phones that support it) */}
            {status === "scanning" && torch.available && (
              <button type="button" onClick={toggleTorch} aria-pressed={torch.on} aria-label={torch.on ? "Turn flashlight off" : "Turn flashlight on"}
                className={`absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full backdrop-blur transition-colors ${
                  torch.on ? "bg-[#F2C14E] text-[#132A20]" : "bg-black/50 text-white hover:bg-black/70"}`}>
                {torch.on ? <FlashlightOff className="h-5 w-5" /> : <Flashlight className="h-5 w-5" />}
              </button>
            )}

            {status === "error" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
                <AlertCircle className="h-8 w-8 text-red-300" />
                <p className="text-sm text-white">{error}</p>
                <p className="text-xs text-white/60">You can type the code below instead.</p>
              </div>
            )}
          </div>

          {/* ── Recent scans ── */}
          {recent.length > 0 && (
            <ul className="space-y-1.5" aria-live="polite">
              {recent.map((r, i) => (
                <li key={r.id}
                  className={`flex items-start gap-2 rounded-xl px-3 py-2 text-sm transition-opacity ${
                    r.pending ? "bg-gray-50 text-gray-600"
                      : r.ok ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-800"
                  } ${i > 0 ? "opacity-60" : ""}`}>
                  {r.pending ? <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />
                    : r.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />}
                  <span className="min-w-0 flex-1">
                    <span className="block break-words leading-snug">{r.message}</span>
                    {r.message !== r.code && <span className="block font-mono text-[11px] opacity-60">{r.code}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* ── Type the code ── */}
          <form className="rounded-xl border border-black/10 bg-[#FAF8F3] p-3" onSubmit={(e) => { e.preventDefault(); submitTyped(); }}>
            <label htmlFor="camera-scan-typed" className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#132A20]/70">
              <Keyboard className="h-3.5 w-3.5" /> Can't scan? Type the number under the barcode
            </label>
            <div className="flex gap-2">
              <Input
                id="camera-scan-typed"
                ref={typedRef}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="e.g. 2004731958206"
                inputMode="text"
                autoComplete="off"
                className="h-11 min-w-0 flex-1 bg-white font-mono text-base tracking-wide sm:text-sm"
              />
              <Button type="submit" disabled={!normalizeBarcode(typed)}
                className="h-11 shrink-0 bg-[#173B2E] px-4 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                {continuous ? "Add" : "Use"}
              </Button>
            </div>
          </form>
        </div>

        {/* ── Footer ── */}
        <div className="flex items-center gap-3 border-t border-black/10 bg-white px-5 py-3">
          {continuous && okCount > 0 && (
            <p className="text-xs text-[#132A20]/60"><b className="text-[#132A20]">{okCount}</b> scanned</p>
          )}
          <Button className={`h-11 flex-1 ${continuous && okCount > 0 ? "bg-green-600 font-semibold text-white hover:bg-green-700" : ""}`}
            variant={continuous && okCount > 0 ? "default" : "outline"} onClick={() => onOpenChange(false)}>
            {continuous && okCount > 0 ? "Done — review list" : "Close"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}