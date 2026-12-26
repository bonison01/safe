// 📁 invoicenov2/src/components/hr/FormBuilder.tsx
// Choose what a job's application form asks: each standard field Off / Optional / Required,
// plus your own questions (short / long answer, number, yes-no, pick one). Name & email are always asked.
import { ArrowDown, ArrowUp, Lock, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  FORM_FIELD_DEFS, MAX_QUESTIONS, QUESTION_TYPES, newQuestion,
  type FieldKey, type FieldMode, type FormQuestion, type QuestionType,
} from "@/lib/hrApplicants";
import { Segment, cx } from "@/components/hr/HrUi";

const MODES: { value: FieldMode; label: string; activeCls: string }[] = [
  { value: "off", label: "Off", activeCls: "bg-white text-[#132A20]/70 shadow-sm" },
  { value: "optional", label: "Optional", activeCls: "bg-white text-[#173B2E] shadow-sm ring-1 ring-black/5" },
  { value: "required", label: "Required", activeCls: "bg-[#173B2E] text-white shadow-sm" },
];
const GROUPS = ["Contact", "Experience", "Pay", "Links & documents"] as const;
const PRESETS: { label: string; hint: string; fields: Partial<Record<FieldKey, FieldMode>> }[] = [
  { label: "Quick", hint: "Name, email, phone and resume", fields: Object.fromEntries(FORM_FIELD_DEFS.map((d) => [d.key, d.key === "phone" || d.key === "resume" ? "required" : "off"])) },
  { label: "Standard", hint: "The usual details", fields: Object.fromEntries(FORM_FIELD_DEFS.map((d) => [d.key, d.def])) },
  { label: "Detailed", hint: "Ask for everything", fields: Object.fromEntries(FORM_FIELD_DEFS.map((d) => [d.key, ["phone", "resume", "location", "experience_years", "expected_salary", "notice_period"].includes(d.key) ? "required" : "optional"])) },
];

export default function FormBuilder({ fields, questions, onFields, onQuestions }: {
  fields: Record<FieldKey, FieldMode>; questions: FormQuestion[];
  onFields: (f: Record<FieldKey, FieldMode>) => void; onQuestions: (q: FormQuestion[]) => void;
}) {
  const setQ = (i: number, p: Partial<FormQuestion>) => onQuestions(questions.map((q, n) => (n === i ? { ...q, ...p } : q)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= questions.length) return;
    const next = [...questions];
    [next[i], next[j]] = [next[j], next[i]];
    onQuestions(next);
  };
  const asked = FORM_FIELD_DEFS.filter((d) => fields[d.key] !== "off").length + 2;

  return (
    <div className="space-y-6">
      {/* Presets */}
      <div>
        <div className="mb-2 text-sm font-semibold text-[#132A20]">Start from</div>
        <div className="grid gap-2 sm:grid-cols-3">
          {PRESETS.map((p) => {
            const active = FORM_FIELD_DEFS.every((d) => (p.fields[d.key] ?? d.def) === fields[d.key]);
            return (
              <button key={p.label} type="button" onClick={() => onFields({ ...fields, ...p.fields } as Record<FieldKey, FieldMode>)}
                className={cx("rounded-xl border p-3 text-left transition", active ? "border-[#173B2E] bg-[#173B2E]/[0.04] ring-1 ring-[#173B2E]" : "border-black/10 hover:bg-black/[0.02]")}>
                <div className="text-sm font-bold text-[#132A20]">{p.label}</div>
                <div className="text-xs text-[#132A20]/55">{p.hint}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Standard fields */}
      <div className="overflow-hidden rounded-xl border border-black/[0.07]">
        <div className="flex items-center justify-between bg-[#FAF8F3] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-[#132A20]/60">
          <span>Field</span><span>{asked} asked</span>
        </div>
        {[{ label: "Full name" }, { label: "Email" }].map((x) => (
          <div key={x.label} className="flex items-center gap-3 border-t border-black/[0.05] px-4 py-2.5">
            <div className="flex-1 text-sm font-medium text-[#132A20]">{x.label}</div>
            <span className="flex items-center gap-1 text-xs text-[#132A20]/50"><Lock className="h-3 w-3" />Always required</span>
          </div>
        ))}
        {GROUPS.map((g) => (
          <div key={g}>
            <div className="border-t border-black/[0.05] bg-[#FAF8F3]/60 px-4 py-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#173B2E]/70">{g}</div>
            {FORM_FIELD_DEFS.filter((d) => d.group === g).map((d) => (
              <div key={d.key} className={cx("flex flex-wrap items-center gap-3 border-t border-black/[0.05] px-4 py-2.5", fields[d.key] === "off" && "bg-black/[0.015]")}>
                <div className="min-w-[160px] flex-1">
                  <div className={cx("text-sm font-medium", fields[d.key] === "off" ? "text-[#132A20]/45 line-through decoration-black/20" : "text-[#132A20]")}>{d.label}</div>
                  {d.hint && <div className="text-xs text-[#132A20]/45">{d.hint}</div>}
                </div>
                <Segment size="sm" value={fields[d.key]} options={MODES} onChange={(v) => onFields({ ...fields, [d.key]: v })} />
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Custom questions */}
      <div>
        <div className="mb-2 flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold text-[#132A20]">Your own questions</div>
            <div className="text-xs text-[#132A20]/55">e.g. “Do you have a two-wheeler?”, “Preferred shift”, “Typing speed”</div>
          </div>
          <Button type="button" size="sm" variant="outline" disabled={questions.length >= MAX_QUESTIONS} onClick={() => onQuestions([...questions, newQuestion()])}>
            <Plus className="mr-1 h-4 w-4" />Add question
          </Button>
        </div>
        {questions.length === 0 ? (
          <button type="button" onClick={() => onQuestions([newQuestion()])}
            className="w-full rounded-xl border-2 border-dashed border-black/10 p-5 text-sm text-[#132A20]/55 hover:bg-black/[0.015]">
            No questions yet — add one
          </button>
        ) : (
          <ol className="space-y-3">
            {questions.map((q, i) => {
              const incomplete = !q.label.trim() || (q.type === "choice" && (q.options ?? []).filter((o) => o.trim()).length < 2);
              return (
                <li key={q.id} className={cx("rounded-xl border bg-white p-3.5", incomplete ? "border-amber-300" : "border-black/[0.08]")}>
                  <div className="flex items-start gap-2">
                    <span className="mt-2.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FAF8F3] text-xs font-bold text-[#173B2E]">{i + 1}</span>
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <Input value={q.label} maxLength={200} onChange={(e) => setQ(i, { label: e.target.value })} placeholder="Type your question" className="font-medium" />
                      <div className="flex flex-wrap items-center gap-3">
                        <Select value={q.type} onValueChange={(v) => setQ(i, { type: v as QuestionType, options: v === "choice" ? (q.options?.length ? q.options : ["", ""]) : q.options })}>
                          <SelectTrigger className="h-9 w-[160px]"><SelectValue /></SelectTrigger>
                          <SelectContent>{QUESTION_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}<span className="ml-2 text-xs text-muted-foreground">{t.hint}</span></SelectItem>)}</SelectContent>
                        </Select>
                        <label className="flex items-center gap-2 text-sm text-[#132A20]/80"><Switch checked={q.required} onCheckedChange={(v) => setQ(i, { required: v })} />Required</label>
                        <div className="flex-1" />
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8" disabled={i === questions.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                        <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-red-600 hover:bg-red-50" onClick={() => onQuestions(questions.filter((_, n) => n !== i))} aria-label="Delete question"><Trash2 className="h-4 w-4" /></Button>
                      </div>
                      {q.type === "choice" && (
                        <div className="space-y-2 rounded-lg bg-[#FAF8F3] p-2.5">
                          {(q.options ?? []).map((o, oi) => (
                            <div key={oi} className="flex items-center gap-2">
                              <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-black/20" />
                              <Input value={o} maxLength={80} className="h-9 bg-white" placeholder={`Option ${oi + 1}`}
                                onChange={(e) => setQ(i, { options: (q.options ?? []).map((x, n) => (n === oi ? e.target.value : x)) })} />
                              <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label="Remove option"
                                onClick={() => setQ(i, { options: (q.options ?? []).filter((_, n) => n !== oi) })}><X className="h-4 w-4" /></Button>
                            </div>
                          ))}
                          {(q.options ?? []).length < 12 && <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => setQ(i, { options: [...(q.options ?? []), ""] })}><Plus className="mr-1 h-3.5 w-3.5" />Add option</Button>}
                        </div>
                      )}
                      {incomplete && <p className="text-xs text-amber-700">{!q.label.trim() ? "Type the question — empty questions aren't shown." : "Add at least 2 options."}</p>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}