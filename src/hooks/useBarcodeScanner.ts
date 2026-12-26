// src/hooks/useBarcodeScanner.ts
// USB / Bluetooth barcode scanners behave like a keyboard: they type the code very fast
// and press Enter. This hook catches that anywhere on the page — except while the person
// is typing in a text box (a scan there just fills the box, handled by that box).
import { useEffect, useRef } from "react";

interface Options {
  enabled?: boolean;
  /** Shortest code that counts as a scan */
  minLength?: number;
  /** Max time between two keys of one scan (people type much slower than this) */
  maxGapMs?: number;
}

export function useBarcodeScanner(onScan: (code: string) => void, { enabled = true, minLength = 4, maxGapMs = 45 }: Options = {}) {
  const cb = useRef(onScan);
  cb.current = onScan;

  useEffect(() => {
    if (!enabled) return;
    let buffer = "";
    let last = 0;

    const isEditable = (el: EventTarget | null) =>
      el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditable(e.target)) { buffer = ""; return; }
      const now = performance.now();
      if (now - last > maxGapMs) buffer = "";
      last = now;
      if (e.key === "Enter") {
        if (buffer.length >= minLength) { e.preventDefault(); cb.current(buffer); }
        buffer = "";
        return;
      }
      if (e.key.length === 1) buffer += e.key;
    };

    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [enabled, minLength, maxGapMs]);
}