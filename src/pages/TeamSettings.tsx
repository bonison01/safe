// 📁 safesight/src/pages/TeamSettings.tsx
// Team access for Safesight.
//   • Waiting for approval: everyone who created an account. Approve → choose role, permissions,
//     locations and invoice history. Or turn them away (disabled).
//   • Team: change anyone's access, or turn it off.
//   • Only the owner can make or change admins. The owner can't be changed by anyone.
//   • Someone with "Team access" (not admin) can only hand out permissions they have themselves.
import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity, BookOpen, Briefcase, CalendarCheck, CalendarClock, CheckCircle2, Clock, CreditCard, FileSignature, FileText, HandCoins,
  History, Loader2, MapPin, Package, Palette, Pencil, Search, ShieldOff, UserCheck, Users, Users2, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "@/hooks/use-toast";
import { useMe } from "@/hooks/useMe";
import { useCompany, type Location } from "@/hooks/useCompany";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import {
  ROLE_INFO, STATUS_INFO, cleanPermissions, permissionChips,
  type PermKey, type Permissions, type Role, type UserStatus,
} from "@/lib/permissions";
import { DEFAULT_HISTORY, MONTH_CHOICES, historyLabel, parseHistory, type HistoryAccess } from "@/lib/historyAccess";

type AppUser = Tables<"app_users">;
type IconType = ComponentType<{ className?: string }>;
type EditableRole = Exclude<Role, "owner">;

const PAGE_PERMS: { key: PermKey; label: string; hint: string; icon: IconType }[] = [
  { key: "invoices", label: "Invoices", hint: "Create, view and take payment for invoices", icon: FileText },
  { key: "appointments", label: "Appointments", hint: "Confirm, book and change customer appointments", icon: CalendarClock },
  { key: "customers", label: "Customers", hint: "Customer list, details and statements", icon: Users },
  { key: "inventory", label: "Inventory", hint: "See products and stock", icon: Package },
  { key: "cashbook", label: "Cashbook & purchases", hint: "Income / expense book, suppliers and purchase bills", icon: BookOpen },
];
const PEOPLE_PERMS: { key: PermKey; label: string; hint: string; icon: IconType }[] = [
  { key: "employees", label: "Employees & ID cards", hint: "Employee records and ID cards", icon: CreditCard },
  { key: "attendance_view", label: "Team attendance", hint: "See everyone's punch-in records", icon: CalendarCheck },
  { key: "hr", label: "HR & hiring", hint: "See job openings, posters and applicants", icon: Briefcase },
  { key: "letters", label: "Letters & notices", hint: "Notices, letters and certificates on the letterhead", icon: FileSignature },
];
const TOOL_PERMS: { key: PermKey; label: string; hint: string; icon: IconType }[] = [
  { key: "loans", label: "Loans & borrowings", hint: "Money lent to or borrowed from people", icon: HandCoins },
  { key: "invoice_settings", label: "Invoice settings", hint: "Invoice design, prefix, terms and notes", icon: Palette },
  { key: "activity_log", label: "Activity log", hint: "See who changed what, and when", icon: Activity },
  { key: "team_settings", label: "Team access", hint: "Approve people and set their access (not admins)", icon: Users2 },
];

const card = "rounded-2xl border border-black/[0.08] bg-white";

// ── Small pieces ─────────────────────────────────────────────────────────────

const PermRow = ({ id, icon: Icon, label, hint, checked, disabled, onChange }: {
  id: string; icon: IconType; label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void;
}) => (
  <label htmlFor={id} className={`flex min-h-[52px] items-center gap-3 rounded-xl border px-3 py-2 transition ${
    checked ? "border-[#173B2E]/40 bg-[#173B2E]/[0.04]" : "border-black/10 bg-white"} ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:border-black/25"}`}>
    <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(!!c)} />
    <Icon className="h-4 w-4 shrink-0 text-[#173B2E]/70" />
    <span className="min-w-0">
      <span className="block text-sm font-medium text-[#132A20]">{label}</span>
      <span className="block text-xs text-[#132A20]/50">{hint}</span>
    </span>
  </label>
);

const SubTick = ({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: ReactNode }) => (
  <label className={`flex items-center gap-2 text-sm text-[#132A20] ${disabled ? "opacity-50" : ""}`}>
    <Checkbox checked={checked} disabled={disabled} onCheckedChange={(c) => onChange(!!c)} />{children}
  </label>
);

const Group = ({ title, icon: Icon, children }: { title: string; icon?: IconType; children: ReactNode }) => (
  <div>
    <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#132A20]/50">{Icon && <Icon className="h-3.5 w-3.5" />}{title}</p>
    {children}
  </div>
);

const PermissionFields = ({ perms, setPerms, canGrant }: {
  perms: Permissions; setPerms: (fn: (p: Permissions) => Permissions) => void; canGrant: (k: PermKey) => boolean;
}) => {
  const set = (k: PermKey, v: boolean) => setPerms((p) => ({
    ...p, [k]: v,
    ...(k === "inventory" && !v ? { inventory_edit: false, inventory_history: false } : {}),
    ...(k === "hr" ? { hr_jobs: v && canGrant("hr_jobs"), hr_applicants: v && canGrant("hr_applicants") } : {}),
  }));
  const cashflow: "none" | "expenses" | "full" = perms.cashflow_full ? "full" : perms.cashflow_expenses ? "expenses" : "none";
  const CF: { v: typeof cashflow; label: string; hint: string; need?: PermKey }[] = [
    { v: "none", label: "No access", hint: "Can't open cashflow" },
    { v: "expenses", label: "Add expenses", hint: "Only money going out", need: "cashflow_expenses" },
    { v: "full", label: "Full access", hint: "Money in, out and balances", need: "cashflow_full" },
  ];
  const rows = (list: typeof PAGE_PERMS) => list.map((p) => (
    <PermRow key={p.key} id={`perm-${p.key}`} icon={p.icon} label={p.label} hint={p.hint}
      checked={!!perms[p.key]} disabled={!canGrant(p.key)} onChange={(v) => set(p.key, v)} />
  ));

  return (
    <div className="space-y-5">
      <Group title="Sales & stock">
        <div className="grid gap-2 sm:grid-cols-2">{rows(PAGE_PERMS)}</div>
        {perms.inventory && (
          <div className="mt-2 space-y-1.5 pl-1">
            <SubTick checked={!!perms.inventory_edit} disabled={!canGrant("inventory_edit")} onChange={(v) => set("inventory_edit", v)}>
              Can also add, edit, restock and import products
            </SubTick>
            <SubTick checked={!!perms.inventory_history} disabled={!canGrant("inventory_history")} onChange={(v) => set("inventory_history", v)}>
              Can see stock history <span className="text-[#132A20]/45">(who changed what, and why)</span>
            </SubTick>
          </div>
        )}
      </Group>

      <Group title="Cashflow" icon={Wallet}>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Cashflow access">
          {CF.map((o) => {
            const on = cashflow === o.v;
            const disabled = !!o.need && !canGrant(o.need);
            return (
              <button key={o.v} type="button" role="radio" aria-checked={on} disabled={disabled}
                onClick={() => setPerms((p) => ({ ...p, cashflow_full: o.v === "full", cashflow_expenses: o.v === "expenses" }))}
                className={`rounded-xl border px-2.5 py-2 text-left transition ${on ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white text-[#132A20] hover:border-black/25"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
                <span className="block text-sm font-semibold">{o.label}</span>
                <span className={`block text-[11px] leading-tight ${on ? "text-white/70" : "text-[#132A20]/50"}`}>{o.hint}</span>
              </button>
            );
          })}
        </div>
      </Group>

      <Group title="People">
        <div className="grid gap-2 sm:grid-cols-2">{rows(PEOPLE_PERMS)}</div>
        {perms.hr && (
          <div className="mt-2 space-y-1.5 pl-1">
            <SubTick checked={!!perms.hr_jobs} disabled={!canGrant("hr_jobs")} onChange={(v) => set("hr_jobs", v)}>
              Can create and edit jobs <span className="text-[#132A20]/45">(form, posters, careers page)</span>
            </SubTick>
            <SubTick checked={!!perms.hr_applicants} disabled={!canGrant("hr_applicants")} onChange={(v) => set("hr_applicants", v)}>
              Can manage applicants <span className="text-[#132A20]/45">(stages, interviews, notes)</span>
            </SubTick>
          </div>
        )}
      </Group>

      <Group title="Settings & tools">
        <div className="grid gap-2 sm:grid-cols-2">{rows(TOOL_PERMS)}</div>
      </Group>
    </div>
  );
};

const LocationFields = ({ locations, value, onChange }: { locations: Location[]; value: string[] | null; onChange: (v: string[] | null) => void }) => {
  const limited = value !== null;
  const opt = (on: boolean) => `rounded-xl border px-3 py-2.5 text-sm font-medium text-left transition ${on ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white hover:border-black/25"}`;
  return (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onChange(null)} aria-pressed={!limited} className={opt(!limited)}>All locations</button>
        <button type="button" onClick={() => onChange(value ?? [])} aria-pressed={limited} className={opt(limited)}>Only some</button>
      </div>
      {limited && (
        <div className="mt-2 space-y-1 rounded-xl border border-black/10 bg-white p-2">
          {locations.map((l) => (
            <label key={l.id} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-[#FAF8F3]">
              <Checkbox checked={value!.includes(l.id)}
                onCheckedChange={(c) => onChange(c ? Array.from(new Set([...value!, l.id])) : value!.filter((x) => x !== l.id))} />
              <span className="text-sm text-[#132A20]">{l.name}{!l.is_active && <span className="text-[#132A20]/40"> (closed)</span>}</span>
            </label>
          ))}
          {value!.length === 0 && <p className="px-2 text-xs text-red-600">Pick at least one location.</p>}
        </div>
      )}
    </div>
  );
};

const HistoryFields = ({ value, onChange, allowAllTime }: { value: HistoryAccess; onChange: (v: HistoryAccess) => void; allowAllTime: boolean }) => {
  const v = value;
  const opt = (on: boolean, disabled = false) => `rounded-xl border px-3 py-2.5 text-sm font-medium text-left transition ${on ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white hover:border-black/25"} ${disabled ? "cursor-not-allowed opacity-40" : ""}`;
  const months = v.mode === "months" ? v.months : 3;
  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        <button type="button" className={opt(v.mode === "months")} onClick={() => onChange({ mode: "months", months })}>Recent</button>
        <button type="button" className={opt(v.mode === "range")} onClick={() => onChange({ mode: "range", from: v.mode === "range" ? v.from : null, to: v.mode === "range" ? v.to : null })}>Date range</button>
        <button type="button" disabled={!allowAllTime} className={opt(v.mode === "all", !allowAllTime)} onClick={() => allowAllTime && onChange({ mode: "all" })}
          title={allowAllTime ? undefined : "Only the owner or an admin can give all-time access"}>All time</button>
      </div>
      {v.mode === "months" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-black/10 bg-white p-2">
          {MONTH_CHOICES.map((m) => (
            <button key={m} type="button" onClick={() => onChange({ mode: "months", months: m })}
              className={`h-9 rounded-lg px-3 text-sm ${v.months === m ? "bg-[#F2C14E] font-semibold text-[#132A20]" : "bg-[#FAF8F3] text-[#132A20]/70 hover:bg-black/[0.05]"}`}>
              {m === 12 ? "1 year" : `${m} month${m > 1 ? "s" : ""}`}
            </button>
          ))}
          <label className="flex items-center gap-1.5 text-sm text-[#132A20]/70">
            <Input type="number" min={1} max={120} value={v.months} className="h-9 w-20 rounded-lg"
              onChange={(e) => onChange({ mode: "months", months: Math.min(120, Math.max(1, Number(e.target.value) || 1)) })} /> months
          </label>
        </div>
      )}
      {v.mode === "range" && (
        <div className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-black/10 bg-white p-2">
          <label className="text-xs text-[#132A20]/60">From
            <Input type="date" value={v.from ?? ""} max={v.to ?? undefined} className="mt-1 h-10 rounded-lg" onChange={(e) => onChange({ mode: "range", from: e.target.value || null, to: v.to ?? null })} />
          </label>
          <label className="text-xs text-[#132A20]/60">To <span className="text-[#132A20]/40">(empty = today)</span>
            <Input type="date" value={v.to ?? ""} min={v.from ?? undefined} className="mt-1 h-10 rounded-lg" onChange={(e) => onChange({ mode: "range", from: v.from ?? null, to: e.target.value || null })} />
          </label>
        </div>
      )}
      <p className="mt-1.5 text-xs text-[#132A20]/50">{v.mode === "all" ? "They can see every invoice." : `Invoices they can see: ${historyLabel(v).toLowerCase()}.`}</p>
    </div>
  );
};

const Step = ({ n, title, sub, children }: { n: number; title: string; sub?: string; children: ReactNode }) => (
  <section className="rounded-2xl border border-black/[0.07] bg-white p-4">
    <div className="mb-3 flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#173B2E] text-xs font-bold text-[#F2C14E]">{n}</span>
      <div className="min-w-0"><p className="text-sm font-semibold text-[#132A20]">{title}</p>{sub && <p className="text-xs text-[#132A20]/55">{sub}</p>}</div>
    </div>
    {children}
  </section>
);

// ── Access dialog (approve or edit) ─────────────────────────────────────────

interface Draft { role: EditableRole; perms: Permissions; locs: string[] | null; history: HistoryAccess; exempt: boolean }

const AccessDialog = ({ user, approving, onClose, onSaved }: { user: AppUser; approving: boolean; onClose: () => void; onSaved: () => void }) => {
  const me = useMe();
  const { locations } = useCompany();
  const [d, setD] = useState<Draft>(() => ({
    role: (user.role === "owner" ? "custom" : user.role) as EditableRole,
    perms: (user.permissions ?? {}) as Permissions,
    locs: user.allowed_location_ids?.length ? user.allowed_location_ids : null,
    history: parseHistory(user.history_access) ?? DEFAULT_HISTORY,
    exempt: user.attendance_exempt,
  }));
  const [saving, setSaving] = useState(false);
  const canGrant = (k: PermKey) => me.isAdmin || me.has(k);
  const roles: EditableRole[] = me.isOwner ? ["admin", "manager", "custom"] : ["manager", "custom"];
  const noLoc = d.role !== "admin" && d.locs !== null && d.locs.length === 0;

  const save = async () => {
    setSaving(true);
    const patch = {
      role: d.role,
      permissions: (d.role === "custom" ? cleanPermissions(d.perms) : {}) as unknown as Tables<"app_users">["permissions"],
      allowed_location_ids: d.role === "admin" ? null : d.locs,
      history_access: (d.role === "admin" ? null : d.history) as unknown as Tables<"app_users">["history_access"],
      attendance_exempt: d.exempt,
      ...(approving ? { status: "active" as UserStatus } : {}),
    };
    const { error } = await supabase.from("app_users").update(patch).eq("id", user.id);
    setSaving(false);
    if (error) return toast({ title: "Couldn't save", description: error.message, variant: "destructive" });
    toast({ title: approving ? "Approved" : "Access saved", description: `${user.full_name || user.email} · ${ROLE_INFO[d.role].label}` });
    onSaved();
  };

  let n = 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{approving ? "Approve" : "Access for"} {user.full_name || user.email}</DialogTitle>
          <DialogDescription>{user.email}{user.phone ? ` · ${user.phone}` : ""}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Step n={++n} title="Role" sub="Admins can do everything. Managers get a fixed set. Custom: you choose.">
            <Select value={d.role} onValueChange={(v) => setD({ ...d, role: v as EditableRole })}>
              <SelectTrigger className="h-11 rounded-xl bg-white"><SelectValue /></SelectTrigger>
              <SelectContent>
                {roles.map((r) => (
                  <SelectItem key={r} value={r}><span className="font-medium">{ROLE_INFO[r].label}</span><span className="text-[#132A20]/50"> — {ROLE_INFO[r].hint}</span></SelectItem>
                ))}
              </SelectContent>
            </Select>
            {d.role === "custom" && (
              <div className="mt-4"><PermissionFields perms={d.perms} setPerms={(fn) => setD((x) => ({ ...x, perms: fn(x.perms) }))} canGrant={canGrant} /></div>
            )}
          </Step>
          {d.role !== "admin" && locations.length > 1 && (
            <Step n={++n} title="Locations" sub="Which stores or branches they can work in">
              <LocationFields locations={locations} value={d.locs} onChange={(locs) => setD({ ...d, locs })} />
            </Step>
          )}
          {d.role !== "admin" && (
            <Step n={++n} title="Invoice history" sub="How far back they can see invoices">
              <HistoryFields value={d.history} onChange={(history) => setD({ ...d, history })} allowAllTime={me.isAdmin} />
            </Step>
          )}
          <Step n={++n} title="Attendance">
            <label className="flex items-center justify-between gap-3">
              <span className="text-sm text-[#132A20]">Needs to punch in every day<span className="block text-xs text-[#132A20]/50">Turn off for people who don't work shifts</span></span>
              <Switch checked={!d.exempt} onCheckedChange={(on) => setD({ ...d, exempt: !on })} />
            </label>
          </Step>
          {d.role === "admin" && (
            <p className="flex items-center gap-1.5 rounded-xl bg-[#FAF8F3] px-3 py-2.5 text-xs text-[#132A20]/60">
              <History className="h-3.5 w-3.5" /> Admins see every location and every invoice, and can change company settings and the team.
            </p>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} className="h-11 rounded-xl">Cancel</Button>
          <Button onClick={() => void save()} disabled={saving || noLoc} className="h-11 rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{approving ? "Approve" : "Save access"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ── Page ─────────────────────────────────────────────────────────────────────

const TeamSettings = () => {
  const me = useMe();
  const { locations } = useCompany();
  const qc = useQueryClient();
  const [tab, setTab] = useState<UserStatus>("pending");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<{ user: AppUser; approving: boolean } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const users = useQuery({
    queryKey: ["app_users"],
    queryFn: async () => {
      const { data, error } = await supabase.from("app_users").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });
  const reload = () => qc.invalidateQueries({ queryKey: ["app_users"] });

  const all = users.data ?? [];
  const counts = { pending: 0, active: 0, disabled: 0 } as Record<UserStatus, number>;
  all.forEach((u) => { counts[u.status as UserStatus]++; });
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter((u) => u.status === tab)
      .filter((u) => !s || u.email.toLowerCase().includes(s) || (u.full_name ?? "").toLowerCase().includes(s) || (u.phone ?? "").includes(s))
      .sort((a, b) => (a.role === "owner" ? -1 : b.role === "owner" ? 1 : 0));
  }, [all, tab, q]);

  // Owner: everyone but themselves. Admin / team_settings: not the owner, not admins (unless owner), not themselves.
  const canManage = (u: AppUser) => u.id !== me.me?.id && u.role !== "owner" && (me.isOwner || u.role !== "admin");
  const locName = (ids: string[] | null) =>
    !ids?.length ? "All locations" : locations.filter((l) => ids.includes(l.id)).map((l) => l.name).join(", ") || "—";

  const setStatus = async (u: AppUser, status: UserStatus) => {
    setBusyId(u.id);
    const { error } = await supabase.from("app_users").update({ status }).eq("id", u.id);
    setBusyId(null);
    if (error) return toast({ title: "Couldn't change", description: error.message, variant: "destructive" });
    toast({ title: status === "disabled" ? "Access turned off" : "Access turned back on", description: u.full_name || u.email });
    void reload();
  };

  const TABS: { v: UserStatus; label: string; icon: IconType }[] = [
    { v: "pending", label: "Waiting for approval", icon: Clock },
    { v: "active", label: "Team", icon: Users },
    { v: "disabled", label: "Turned off", icon: ShieldOff },
  ];

  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-bold tracking-tight text-[#132A20]">Team access</h1>
      <p className="mt-1 text-sm text-[#132A20]/60">
        Anyone can create an account, but they see nothing until you approve them here and choose what they can use.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        {TABS.map(({ v, label, icon: Icon }) => (
          <button key={v} type="button" onClick={() => setTab(v)} aria-pressed={tab === v}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-medium transition ${
              tab === v ? "border-[#173B2E] bg-[#173B2E] text-white" : "border-black/10 bg-white text-[#132A20] hover:border-black/25"}`}>
            <Icon className="h-4 w-4" />{label}
            <span className={`rounded-full px-1.5 text-xs ${tab === v ? "bg-white/20" : v === "pending" && counts.pending ? "bg-orange-100 text-orange-800" : "bg-black/[0.05]"}`}>{counts[v]}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#132A20]/40" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone" className="h-10 rounded-xl bg-white pl-9" />
        </div>
      </div>

      <section className={`${card} mt-4 overflow-hidden`}>
        {users.isLoading ? (
          <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-black/[0.04]" />)}</div>
        ) : list.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-12 text-center">
            <CheckCircle2 className="h-8 w-8 text-emerald-600/70" />
            <p className="mt-2 font-medium text-[#132A20]">{tab === "pending" ? "Nobody is waiting" : tab === "active" ? "No team members found" : "Nobody is turned off"}</p>
            {tab === "pending" && <p className="mt-1 text-sm text-[#132A20]/55">New sign-ups show up here.</p>}
          </div>
        ) : (
          <ul className="divide-y divide-black/[0.06]">
            {list.map((u) => {
              const role = u.role as Role;
              const chips = permissionChips(role, u.permissions as Permissions);
              const manage = canManage(u);
              return (
                <li key={u.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:px-5">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    {u.avatar_url
                      ? <img src={u.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                      : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#173B2E]/[0.08] text-sm font-semibold text-[#173B2E]">{(u.full_name || u.email).slice(0, 1).toUpperCase()}</span>}
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#132A20]">
                        <span className="truncate">{u.full_name || u.email}</span>
                        {u.status === "active" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${ROLE_INFO[role].cls}`}>{ROLE_INFO[role].label}</span>}
                        {u.status !== "active" && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_INFO[u.status as UserStatus].cls}`}>{STATUS_INFO[u.status as UserStatus].label}</span>}
                        {u.id === me.me?.id && <span className="text-xs font-normal text-[#132A20]/45">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-[#132A20]/55">{u.email}{u.phone ? ` · ${u.phone}` : ""}</p>
                      {u.status === "pending" && <p className="text-xs text-[#132A20]/45">Signed up {new Date(u.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>}
                      {u.status === "active" && role !== "owner" && (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {chips.slice(0, 6).map((c) => <span key={c} className="rounded-full bg-[#FAF8F3] px-2 py-0.5 text-[11px] text-[#132A20]/70 ring-1 ring-black/[0.06]">{c}</span>)}
                          {chips.length > 6 && <span className="text-[11px] text-[#132A20]/50">+{chips.length - 6} more</span>}
                          {chips.length === 0 && <span className="text-[11px] text-[#132A20]/50">Attendance only</span>}
                          {role !== "admin" && <span className="inline-flex items-center gap-1 text-[11px] text-[#132A20]/50"><MapPin className="h-3 w-3" />{locName(u.allowed_location_ids)}</span>}
                          {u.attendance_exempt && <span className="text-[11px] text-[#132A20]/50">· No punch-in</span>}
                        </div>
                      )}
                    </div>
                  </div>
                  {manage && (
                    <div className="flex shrink-0 flex-wrap gap-2">
                      {u.status === "pending" && (
                        <>
                          <Button onClick={() => setEditing({ user: u, approving: true })} className="h-10 rounded-xl bg-[#173B2E] font-semibold text-[#F2C14E] hover:bg-[#0d251c]">
                            <UserCheck className="mr-1.5 h-4 w-4" />Approve
                          </Button>
                          <Button variant="outline" disabled={busyId === u.id} onClick={() => void setStatus(u, "disabled")} className="h-10 rounded-xl">Turn away</Button>
                        </>
                      )}
                      {u.status === "active" && (
                        <>
                          <Button variant="outline" onClick={() => setEditing({ user: u, approving: false })} className="h-10 rounded-xl"><Pencil className="mr-1.5 h-4 w-4" />Edit access</Button>
                          <Button variant="ghost" disabled={busyId === u.id} onClick={() => void setStatus(u, "disabled")} className="h-10 rounded-xl text-red-600 hover:bg-red-50 hover:text-red-700">Turn off</Button>
                        </>
                      )}
                      {u.status === "disabled" && (
                        <Button variant="outline" onClick={() => setEditing({ user: u, approving: true })} className="h-10 rounded-xl">Give access again</Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editing && (
        <AccessDialog user={editing.user} approving={editing.approving} onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); void reload(); }} />
      )}
    </div>
  );
};

export default TeamSettings;