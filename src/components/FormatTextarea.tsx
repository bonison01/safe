// 📁 invoicenov2/src/components/FormatTextarea.tsx
// A <Textarea> with a formatting toolbar. Select words and press a button (or its shortcut):
//   Bold ⌘B · Italic ⌘I · Underline ⌘U · Strikethrough ⌘⇧X · Your colour ⌘⇧H · Centre line ⌘E · Clear formatting ⌘\
// Pressing a button again on formatted words removes that formatting.
// The marks it adds — ***bold italic***  **bold**  *italic*  __underline__  ~~strike~~  ==colour==  ">> " centred —
// are printed as formatting by letterhead.ts (preview, PDF and print).
// Drop-in: takes exactly the same props as <Textarea>. For one-line boxes (subject, title…) put
// onKeyDown={formatKeys} on an <Input> for the same shortcuts (centring is for the letter text only).
import { forwardRef, useImperativeHandle, useRef, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from "react";
import { Textarea } from "@/components/ui/textarea";
import { AlignCenter, Bold, Highlighter, Italic, RemoveFormatting, Strikethrough, Underline } from "lucide-react";
import { cn } from "@/lib/utils";

type Field = HTMLTextAreaElement | HTMLInputElement;
export type Mark = "**" | "*" | "__" | "~~" | "==";

/** Replaces part of the value the way typing does, so React's onChange fires and ⌘Z still undoes it */
function replaceRange(el: Field, start: number, end: number, text: string) {
  el.focus();
  el.setSelectionRange(start, end);
  if (!document.execCommand?.("insertText", false, text)) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
    setter.call(el, el.value.slice(0, start) + text + el.value.slice(end));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/** How many of character c sit in a row going left (dir -1) or right (dir 1) from position i */
const runOf = (v: string, i: number, dir: -1 | 1, c: string) => {
  let n = 0;
  if (dir < 0) while (v[i - 1 - n] === c) n++;
  else while (v[i + n] === c) n++;
  return n;
};

/** Is the text between s and e already wrapped in this mark? (bold and italic share "*", so count the stars) */
function wrapped(v: string, s: number, e: number, m: Mark) {
  if (m === "*" || m === "**") {
    const n = Math.min(runOf(v, s, -1, "*"), runOf(v, e, 1, "*"));
    return m === "*" ? n === 1 || n === 3 : n >= 2;
  }
  return v.slice(s - m.length, s) === m && v.slice(e, e + m.length) === m;
}

/** The selection, or the word under the cursor; spaces at the edges left out */
function pickRange(el: Field) {
  const v = el.value;
  let s = el.selectionStart ?? 0, e = el.selectionEnd ?? s;
  if (s === e) {
    while (s > 0 && /[^\s*_~=]/.test(v[s - 1])) s--;
    while (e < v.length && /[^\s*_~=]/.test(v[e])) e++;
  }
  while (s < e && /\s/.test(v[s])) s++;
  while (e > s && /\s/.test(v[e - 1])) e--;
  return { v, s, e };
}

const PLACEHOLDER: Record<Mark, string> = { "**": "bold text", "*": "italic text", "__": "underlined text", "~~": "struck text", "==": "coloured text" };

/** Add or remove a formatting mark around the selection */
export function toggleMark(el: Field, m: Mark) {
  const { v, s, e } = pickRange(el);

  if (s === e) {   // nothing to format: drop in placeholder text and select it
    const t = PLACEHOLDER[m];
    replaceRange(el, s, e, `${m}${t}${m}`);
    el.setSelectionRange(s + m.length, s + m.length + t.length);
    return;
  }
  // Already formatted: remove the mark next to the selection
  if (wrapped(v, s, e, m)) {
    replaceRange(el, s - m.length, e + m.length, v.slice(s, e));
    el.setSelectionRange(s - m.length, e - m.length);
    return;
  }
  // The selection includes the marks themselves: remove them
  const sel = v.slice(s, e);
  const inside = sel.slice(m.length, -m.length);
  if (sel.length > m.length * 2 && sel.startsWith(m) && sel.endsWith(m) && !inside.includes(m) && !(m === "*" && /^\*|\*$/.test(inside))) {
    replaceRange(el, s, e, inside);
    el.setSelectionRange(s, s + inside.length);
    return;
  }
  // Add it. Formatting can't run across a line break, so each line is wrapped on its own,
  // after any "- ", "1. " or ">> " at the start, and empty lines are left alone.
  const out = sel.split("\n").map((line) => {
    const [, lead = "", words, tail] = line.match(/^(\s*(?:>>\s?)?(?:[-•*]|\d+[.)])?\s*)(.*?)(\s*)$/)!;
    return words ? `${lead}${m}${words}${m}${tail}` : line;
  }).join("\n");
  replaceRange(el, s, e, out);
  // keep the words (not the marks) selected, so another button can be pressed straight away
  if (!out.includes("\n")) el.setSelectionRange(s + m.length, s + m.length + (out.length - m.length * 2));
  else el.setSelectionRange(s, s + out.length);
}

/** Centre (or un-centre) the lines the selection touches: they get ">> " in front */
export function toggleCentre(el: HTMLTextAreaElement) {
  const v = el.value;
  const s = v.lastIndexOf("\n", (el.selectionStart ?? 0) - 1) + 1;
  let e = v.indexOf("\n", el.selectionEnd ?? 0); if (e < 0) e = v.length;
  const lines = v.slice(s, e).split("\n");
  const filled = lines.filter((l) => l.trim());
  const allCentred = filled.length > 0 && filled.every((l) => /^>>\s?/.test(l));
  const out = lines.map((l) => (!l.trim() ? l : allCentred ? l.replace(/^>>\s?/, "") : /^>>\s?/.test(l) ? l : `>> ${l}`)).join("\n");
  replaceRange(el, s, e, out);
  el.setSelectionRange(s, s + out.length);
}

/** Remove all formatting from the selection (or the word under the cursor) */
export function clearFormatting(el: Field) {
  const { v, s: s0, e: e0 } = pickRange(el);
  // widen to take in marks just outside the selection
  let s = s0, e = e0;
  while (s > 0 && /[*_~=]/.test(v[s - 1]) && v[e] === v[s - 1]) { s--; e++; }
  if (s === e) return;
  let t = v.slice(s, e);
  for (let i = 0; i < 4; i++) t = t.replace(/(\*{1,3}|__|~~|==)(?=\S)([\s\S]*?\S)\1/g, "$2");
  t = t.replace(/^>>\s?/gm, "");
  replaceRange(el, s, e, t);
  el.setSelectionRange(s, s + t.length);
}

/** Keyboard shortcuts — use on any <Input> or <Textarea> */
export function formatKeys(e: KeyboardEvent<Field>) {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
  const k = e.key.toLowerCase(), el = e.currentTarget;
  const act =
    !e.shiftKey && k === "b" ? () => toggleMark(el, "**")
    : !e.shiftKey && k === "i" ? () => toggleMark(el, "*")
    : !e.shiftKey && k === "u" ? () => toggleMark(el, "__")
    : e.shiftKey && k === "x" ? () => toggleMark(el, "~~")
    : e.shiftKey && k === "h" ? () => toggleMark(el, "==")
    : !e.shiftKey && k === "\\" ? () => clearFormatting(el)
    : !e.shiftKey && k === "e" && el instanceof HTMLTextAreaElement ? () => toggleCentre(el)
    : null;
  if (act) { e.preventDefault(); act(); }
}
/** Older name, kept so existing code still works */
export const boldKeys = formatKeys;

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const key = (k: string, shift = false) => `${isMac ? "⌘" : "Ctrl+"}${shift ? (isMac ? "⇧" : "Shift+") : ""}${k}`;

type Props = TextareaHTMLAttributes<HTMLTextAreaElement> & { toolbarClassName?: string };

const FormatTextarea = forwardRef<HTMLTextAreaElement, Props>(function FormatTextarea({ className, toolbarClassName, onKeyDown, disabled, readOnly, ...props }, ref) {
  const inner = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => inner.current!);
  const locked = disabled || readOnly;

  const Btn = ({ label, shortcut, onClick, children }: { label: string; shortcut: string; onClick: (el: HTMLTextAreaElement) => void; children: ReactNode }) => (
    <button type="button" title={`${label} (${shortcut})`} aria-label={label}
      onMouseDown={(e) => e.preventDefault()}   // keep the selection in the text box
      onClick={() => inner.current && onClick(inner.current)}
      className="flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-[#132A20]/75 transition hover:bg-[#173B2E]/10 hover:text-[#132A20]">
      {children}
    </button>
  );
  const sep = <span className="mx-0.5 h-5 w-px bg-black/10" />;

  return (
    <div>
      {!locked && (
        <div className={cn("mb-1.5 flex flex-wrap items-center gap-0.5 rounded-lg border border-black/10 bg-white p-1", toolbarClassName)}>
          <Btn label="Bold" shortcut={key("B")} onClick={(el) => toggleMark(el, "**")}><Bold className="h-4 w-4" /></Btn>
          <Btn label="Italic" shortcut={key("I")} onClick={(el) => toggleMark(el, "*")}><Italic className="h-4 w-4" /></Btn>
          <Btn label="Underline" shortcut={key("U")} onClick={(el) => toggleMark(el, "__")}><Underline className="h-4 w-4" /></Btn>
          <Btn label="Strikethrough" shortcut={key("X", true)} onClick={(el) => toggleMark(el, "~~")}><Strikethrough className="h-4 w-4" /></Btn>
          {sep}
          <Btn label="Your colour" shortcut={key("H", true)} onClick={(el) => toggleMark(el, "==")}><Highlighter className="h-4 w-4" /></Btn>
          <Btn label="Centre line" shortcut={key("E")} onClick={toggleCentre}><AlignCenter className="h-4 w-4" /></Btn>
          {sep}
          <Btn label="Clear formatting" shortcut={key("\\")} onClick={clearFormatting}><RemoveFormatting className="h-4 w-4" /></Btn>
          <span className="ml-auto hidden pr-1.5 text-xs text-[#132A20]/45 sm:inline">Select words, then press a button</span>
        </div>
      )}
      <Textarea ref={inner} className={className} disabled={disabled} readOnly={readOnly}
        onKeyDown={(e) => { formatKeys(e); if (!e.defaultPrevented) onKeyDown?.(e); }} {...props} />
    </div>
  );
});

export default FormatTextarea;