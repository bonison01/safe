// src/components/inventory/BarcodeScanField.tsx
// "Scan to add" bar for invoicing (or anywhere): works with a USB/Bluetooth scanner,
// typing the code (Enter or the Add button), or the camera (keeps scanning item after item).
//
// Usage:
//   <BarcodeScanField onScan={async (code) => ({ ok: true, message: `Added ${code}` })} />
import { useCallback, useRef, useState } from "react";
import { AlertCircle, Camera, CheckCircle2, Loader2, ScanBarcode, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CameraScanDialog } from "@/components/inventory/CameraScanDialog";
import { normalizeBarcode } from "@/lib/barcode";

export interface ScanResult { ok: boolean; message?: string }

interface BarcodeScanFieldProps {
  onScan: (code: string) => ScanResult | void | Promise<ScanResult | void>;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}

type Feedback = (ScanResult & { pending?: boolean }) | null;

export function BarcodeScanField({ onScan, placeholder = "Scan or type the barcode number", autoFocus, className = "" }: BarcodeScanFieldProps) {
  const [value, setValue] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handle = useCallback(async (raw: string): Promise<ScanResult> => {
    const code = normalizeBarcode(raw);
    if (!code) return { ok: false, message: "Enter a barcode" };
    setFeedback({ ok: true, message: `Looking up ${code}…`, pending: true });
    let res: ScanResult;
    try {
      res = (await onScan(code)) || { ok: true, message: code };
    } catch {
      res = { ok: false, message: `Couldn't look up ${code}. Try again.` };
    }
    setFeedback(res);
    return res;
  }, [onScan]);

  const closeCamera = useCallback((o: boolean) => {
    setCameraOpen(o);
    if (!o) setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  const hasValue = !!normalizeBarcode(value);

  return (
    <div className={className}>
      <form
        className="flex gap-2"
        onSubmit={(e) => { e.preventDefault(); if (!hasValue) return; handle(value); setValue(""); inputRef.current?.focus(); }}
      >
        <div className="relative min-w-0 flex-1">
          <ScanBarcode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#173B2E]/50" />
          <Input
            ref={inputRef}
            value={value}
            autoFocus={autoFocus}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            aria-label="Barcode"
            inputMode="text"
            autoComplete="off"
            className="h-11 rounded-xl border-black/15 bg-white pl-9 pr-9 font-mono text-base tracking-wide placeholder:font-sans placeholder:tracking-normal focus-visible:ring-[#173B2E]/30 sm:text-sm"
          />
          {value && (
            <button type="button" onClick={() => { setValue(""); inputRef.current?.focus(); }} aria-label="Clear"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:text-gray-700">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {hasValue && (
          <Button type="submit" className="h-11 rounded-xl bg-[#173B2E] px-4 font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
            Add
          </Button>
        )}
        <Button type="button" variant="outline" onClick={() => setCameraOpen(true)} aria-label="Scan with camera"
          className="h-11 rounded-xl border-black/15 px-3 sm:px-4">
          <Camera className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Camera</span>
        </Button>
      </form>

      {feedback?.message && (
        <p aria-live="polite"
          className={`mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs ${
            feedback.pending ? "bg-gray-50 text-gray-600" : feedback.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>
          {feedback.pending ? <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 animate-spin" />
            : feedback.ok ? <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0" />
              : <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />}
          <span className="min-w-0 flex-1">{feedback.message}</span>
          {!feedback.pending && (
            <button type="button" onClick={() => setFeedback(null)} aria-label="Dismiss" className="shrink-0 opacity-60 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </p>
      )}

      <CameraScanDialog
        open={cameraOpen}
        onOpenChange={closeCamera}
        onDetected={handle}
        continuous
        title="Scan items"
      />
    </div>
  );
}