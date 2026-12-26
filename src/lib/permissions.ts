// 📁 safesight/src/lib/permissions.ts
// What each person can do in Safesight. Same rules as public.has_perm() in the database —
// change both together. ("appointments" is public.can_appointments().)

export type PermKey =
  | "invoices" | "appointments" | "customers" | "inventory" | "inventory_edit" | "inventory_history"
  | "cashbook" | "cashflow_expenses" | "cashflow_full" | "loans"
  | "employees" | "attendance_view" | "hr" | "hr_jobs" | "hr_applicants" | "letters"
  | "activity_log" | "team_settings" | "invoice_settings";

export type Role = "owner" | "admin" | "manager" | "custom";
export type UserStatus = "pending" | "active" | "disabled";
export type Permissions = Partial<Record<PermKey, boolean>>;

/** What a Manager gets (money, team and settings stay with admins) */
export const MANAGER_PERMS: PermKey[] = [
  "invoices", "appointments", "customers", "inventory", "inventory_edit", "inventory_history",
  "cashbook", "hr", "hr_jobs", "hr_applicants", "letters", "employees",
];

export function resolvePermission(role: Role | null | undefined, status: UserStatus | null | undefined, perms: Permissions | null | undefined, key: PermKey): boolean {
  if (status !== "active" || !role) return false;
  if (role === "owner" || role === "admin") return true;
  if (role === "manager") return MANAGER_PERMS.includes(key);
  const p = perms ?? {};
  switch (key) {
    case "cashflow_expenses": return !!p.cashflow_expenses || !!p.cashflow_full;
    case "inventory_edit":    return !!p.inventory && !!p.inventory_edit;
    case "inventory_history": return !!p.inventory && !!p.inventory_history;
    case "hr_jobs":           return !!p.hr && !!p.hr_jobs;
    case "hr_applicants":     return !!p.hr && !!p.hr_applicants;
    default:                  return !!p[key];
  }
}

/** Removes ticks that don't mean anything (sub-permissions without their parent) */
export function cleanPermissions(p: Permissions): Permissions {
  const out: Permissions = {};
  (Object.keys(p) as PermKey[]).forEach((k) => { if (p[k]) out[k] = true; });
  if (!out.inventory) { delete out.inventory_edit; delete out.inventory_history; }
  if (!out.hr) { delete out.hr_jobs; delete out.hr_applicants; }
  if (out.cashflow_full) delete out.cashflow_expenses;
  return out;
}

export const PERM_LABEL: Record<PermKey, string> = {
  invoices: "Invoices", appointments: "Appointments", customers: "Customers", inventory: "Inventory", inventory_edit: "Edit inventory",
  inventory_history: "Stock history", cashbook: "Cashbook & purchases", cashflow_expenses: "Add expenses",
  cashflow_full: "Full cashflow", loans: "Loans", employees: "Employees & ID cards", attendance_view: "Team attendance",
  hr: "HR & hiring", hr_jobs: "Create & edit jobs", hr_applicants: "Manage applicants", letters: "Letters & notices",
  activity_log: "Activity log", team_settings: "Team access", invoice_settings: "Invoice settings",
};

export const ROLE_INFO: Record<Role, { label: string; hint: string; cls: string }> = {
  owner:   { label: "Owner",   hint: "Everything. Can't be changed or removed",   cls: "bg-[#F2C14E]/40 text-[#132A20]" },
  admin:   { label: "Admin",   hint: "Everything, including money and team",       cls: "bg-violet-100 text-violet-800" },
  manager: { label: "Manager", hint: "Invoices, appointments, customers, inventory, cashbook, HR, letters, employees", cls: "bg-sky-100 text-sky-800" },
  custom:  { label: "Custom",  hint: "Choose exactly what they can use",           cls: "bg-amber-100 text-amber-800" },
};

export const STATUS_INFO: Record<UserStatus, { label: string; cls: string }> = {
  pending:  { label: "Waiting for approval", cls: "bg-orange-100 text-orange-800" },
  active:   { label: "Active",               cls: "bg-emerald-100 text-emerald-800" },
  disabled: { label: "Disabled",             cls: "bg-zinc-200 text-zinc-700" },
};

/** Short list of what someone can use, for the team list */
export function permissionChips(role: Role, perms: Permissions | null | undefined): string[] {
  if (role === "owner" || role === "admin") return ["Everything"];
  if (role === "manager") return MANAGER_PERMS.map((k) => PERM_LABEL[k]);
  const p = cleanPermissions(perms ?? {});
  return (Object.keys(PERM_LABEL) as PermKey[]).filter((k) => p[k]).map((k) => PERM_LABEL[k]);
}