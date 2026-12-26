// 📁 invoicenov2/src/components/hr/HrUi.tsx
// Shared look for the HR pages: page header, stat tiles, panels, status pills, avatars, empty states,
// and the Off / Optional / Required switch. Mateng palette: ink #132A20, forest #173B2E, gold #F2C14E, paper #FAF8F3.
import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function PageHeader({ icon: Icon, title, subtitle, back, actions }: {
  icon: LucideIcon; title: ReactNode; subtitle?: ReactNode; back?: ReactNode; actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-center gap-4">
      {back}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#173B2E] text-[#F2C14E] shadow-sm"><Icon className="h-5 w-5" /></div>
        <div className="min-w-0">
          <h1 className="truncate text-xl font-bold tracking-tight text-[#132A20] sm:text-2xl">{title}</h1>
          {subtitle && <div className="truncate text-sm text-[#132A20]/60">{subtitle}</div>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, icon: Icon, right, children, className, pad = true }: {
  title?: ReactNode; icon?: LucideIcon; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean;
}) {
  return (
    <section className={cx("rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]", className)}>
      {title && (
        <div className="flex items-center gap-2 border-b border-black/[0.05] px-5 py-3.5">
          {Icon && <Icon className="h-4 w-4 text-[#173B2E]" />}
          <h2 className="flex-1 text-[13px] font-bold uppercase tracking-[0.08em] text-[#173B2E]">{title}</h2>
          {right}
        </div>
      )}
      <div className={pad ? "p-5" : ""}>{children}</div>
    </section>
  );
}

export function StatTile({ label, value, hint, icon: Icon, tone = "default", onClick, active }: {
  label: string; value: ReactNode; hint?: ReactNode; icon?: LucideIcon; tone?: "default" | "gold" | "green" | "amber" | "sky"; onClick?: () => void; active?: boolean;
}) {
  const tones = {
    default: "bg-white text-[#132A20]", gold: "bg-[#F2C14E]/15 text-[#132A20]", green: "bg-emerald-50 text-emerald-900",
    amber: "bg-amber-50 text-amber-900", sky: "bg-sky-50 text-sky-900",
  };
  const El: any = onClick ? "button" : "div";
  return (
    <El onClick={onClick} className={cx("rounded-2xl border border-black/[0.06] p-4 text-left transition", tones[tone],
      onClick && "hover:-translate-y-0.5 hover:shadow-md", active && "ring-2 ring-[#173B2E]")}>
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider opacity-70">{label}{Icon && <Icon className="h-4 w-4" />}</div>
      <div className="mt-1.5 text-2xl font-extrabold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-xs opacity-70">{hint}</div>}
    </El>
  );
}

export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold", className)}>{children}</span>;
}

const AVATAR = ["bg-emerald-100 text-emerald-800", "bg-sky-100 text-sky-800", "bg-violet-100 text-violet-800", "bg-amber-100 text-amber-900", "bg-rose-100 text-rose-800", "bg-teal-100 text-teal-800"];
export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("") || "?";
  const tone = AVATAR[[...name].reduce((s, ch) => s + ch.charCodeAt(0), 0) % AVATAR.length];
  return <div className={cx("flex shrink-0 items-center justify-center rounded-full font-bold", tone)} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials}</div>;
}

export function EmptyState({ icon: Icon, title, text, action }: { icon: LucideIcon; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-black/[0.08] bg-white/60 px-6 py-14 text-center">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF8F3]"><Icon className="h-7 w-7 text-[#173B2E]/60" /></div>
      <p className="mt-4 font-semibold text-[#132A20]">{title}</p>
      {text && <p className="mx-auto mt-1 max-w-sm text-sm text-[#132A20]/60">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Segmented control (e.g. Off / Optional / Required) */
export function Segment<T extends string>({ value, options, onChange, size = "md" }: {
  value: T; options: { value: T; label: string; activeCls?: string }[]; onChange: (v: T) => void; size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex rounded-lg border border-black/[0.08] bg-[#FAF8F3] p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cx("rounded-md font-semibold transition", size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-sm",
            value === o.value ? (o.activeCls ?? "bg-[#173B2E] text-white shadow-sm") : "text-[#132A20]/60 hover:text-[#132A20]")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}