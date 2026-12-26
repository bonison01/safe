// 📁 safesight/src/components/Navbar.tsx
// Top bar. No company switcher: everyone works in Safesight. Menu items appear only for
// what the signed-in person is allowed to use.
import { useEffect, useRef, useState, type ComponentType } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, BookOpen, Briefcase, CalendarCheck, CalendarClock, ChevronDown, CreditCard, FileSignature, FileText, HandCoins,
  LayoutDashboard, LogOut, Menu, Package, Palette, Save, Settings, ShoppingCart, Stethoscope, UserCircle2, Users, Users2, Wallet, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import { useMyDoctor } from "@/hooks/useDoctors";
import { ROLE_INFO, type PermKey } from "@/lib/permissions";

type Item = { to: string; label: string; icon: ComponentType<{ className?: string }>; perm?: PermKey | PermKey[]; adminOnly?: boolean };

const MANAGE: Item[] = [
  { to: "/appointments", label: "Appointments", icon: CalendarClock, perm: "appointments" },
  { to: "/saved-invoices", label: "Saved invoices", icon: Save, perm: "invoices" },
  { to: "/draft-invoices", label: "Draft invoices", icon: FileText, perm: "invoices" },
  { to: "/customers", label: "Customers", icon: Users, perm: "customers" },
  { to: "/doctors", label: "Doctors", icon: Stethoscope, perm: "invoices" },
  { to: "/inventory", label: "Inventory", icon: Package, perm: "inventory" },
  { to: "/purchase-invoices", label: "Purchases", icon: ShoppingCart, perm: "cashbook" },
  { to: "/cashbook", label: "Cashbook", icon: BookOpen, perm: "cashbook" },
  { to: "/cashflow", label: "Cashflow", icon: Wallet, perm: ["cashflow_expenses", "cashflow_full"] },
  { to: "/loans", label: "Loans & borrowings", icon: HandCoins, perm: "loans" },
  { to: "/employees", label: "Employees & ID cards", icon: CreditCard, perm: "employees" },
  { to: "/hr", label: "HR · Job openings", icon: Briefcase, perm: "hr" },
  { to: "/letters", label: "Letters & notices", icon: FileSignature, perm: "letters" },
];

const ACCOUNT: Item[] = [
  { to: "/account", label: "My account", icon: UserCircle2 },
  { to: "/attendance", label: "Attendance", icon: CalendarCheck },
  { to: "/business-settings", label: "Company settings", icon: Settings, adminOnly: true },
  { to: "/invoice-template", label: "Invoice template", icon: Palette, perm: "invoice_settings" },
  { to: "/team-settings", label: "Team access", icon: Users2, perm: "team_settings" },
  { to: "/activity-log", label: "Activity log", icon: Activity, perm: "activity_log" },
];

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

const initialsOf = (name: string) =>
  name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

const Navbar = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const { user, signOut } = useAuth();
  const { me, has, isAdmin, isActive, role, displayName } = useMe();
  const { name: companyName, logoUrl } = useCompany();
  const { doctor, onlyDoctor } = useMyDoctor();
  const navigate = useNavigate();
  const location = useLocation();

  const manageRef = useDismiss(manageOpen, () => setManageOpen(false));
  const accountRef = useDismiss(accountOpen, () => setAccountOpen(false));
  useEffect(() => { setMobileOpen(false); setManageOpen(false); setAccountOpen(false); }, [location.pathname]);

  const allowed = (i: Item) =>
    isActive && (!i.adminOnly || isAdmin) && (!i.perm || (Array.isArray(i.perm) ? i.perm.some(has) : has(i.perm)));
  const manageItems = MANAGE.filter(allowed);
  // Someone with a doctor's login gets their dashboard; if they aren't staff too, no attendance
  const accountItems: Item[] = [
    ...(doctor ? [{ to: "/my-dashboard", label: "My dashboard", icon: LayoutDashboard }] : []),
    ...ACCOUNT.filter((i) => allowed(i) && !(onlyDoctor && i.to === "/attendance")),
  ];
  const email = me?.email ?? user?.email ?? "";
  const avatarUrl = me?.avatar_url ?? undefined;
  const roleLabel = role ? ROLE_INFO[role].label : null;

  const handleSignOut = async () => {
    setAccountOpen(false); setMobileOpen(false);
    await signOut();
    navigate("/auth");
  };
  const go = (to: string) => { setManageOpen(false); setAccountOpen(false); setMobileOpen(false); navigate(to); };

  const linkCls = ({ isActive: on }: { isActive: boolean }) =>
    `rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
      on ? "bg-[#173B2E]/[0.07] text-[#173B2E]" : "text-[#132A20]/70 hover:bg-black/[0.04] hover:text-[#132A20]"}`;

  const Avatar = ({ size = "h-9 w-9", text = "text-sm" }: { size?: string; text?: string }) =>
    avatarUrl ? (
      <img src={avatarUrl} alt="" className={`${size} shrink-0 rounded-full object-cover ring-2 ring-white`} />
    ) : (
      <span className={`${size} ${text} flex shrink-0 items-center justify-center rounded-full bg-[#173B2E] font-semibold text-[#F2C14E] ring-2 ring-white`}>
        {initialsOf(displayName)}
      </span>
    );

  const Brand = () => (
    <NavLink to="/" className="flex min-w-0 shrink-0 items-center gap-2" aria-label={`${companyName} home`}>
      {logoUrl
        ? <img src={logoUrl} alt={companyName} className="h-10 max-w-[120px] object-contain" />
        : <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#173B2E] text-sm font-bold text-[#F2C14E]">{initialsOf(companyName)}</span>}
      <span className="hidden truncate text-base font-bold tracking-tight text-[#132A20] sm:block">{companyName}</span>
    </NavLink>
  );

  const MenuButton = ({ i, onClick }: { i: Item; onClick: () => void }) => (
    <button type="button" role="menuitem" onClick={onClick}
      className={`flex min-h-[44px] w-full items-center gap-2.5 px-4 py-2 text-left text-sm hover:bg-[#FAF8F3] ${
        location.pathname === i.to ? "font-medium text-[#173B2E]" : "text-[#132A20]"}`}>
      <i.icon className="h-4 w-4 text-[#173B2E]/70" />{i.label}
    </button>
  );

  return (
    <nav className="fixed left-0 right-0 top-0 z-50 border-b border-black/[0.06] bg-white/95 backdrop-blur">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-3">
          <Brand />

          {/* ── Desktop ── */}
          <div className="hidden items-center gap-1 md:flex">
            {isActive && <NavLink to="/" end className={linkCls}>Home</NavLink>}

            {manageItems.length > 0 && (
              <div className="relative" ref={manageRef}>
                <button type="button" aria-haspopup="menu" aria-expanded={manageOpen}
                  onClick={() => { setManageOpen((v) => !v); setAccountOpen(false); }}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    manageOpen ? "bg-black/[0.05] text-[#132A20]" : "text-[#132A20]/70 hover:bg-black/[0.04] hover:text-[#132A20]"}`}>
                  Manage <ChevronDown className={`h-4 w-4 transition-transform ${manageOpen ? "rotate-180" : ""}`} />
                </button>
                {manageOpen && (
                  <div role="menu" className="absolute left-0 mt-2 w-60 overflow-hidden rounded-xl border border-black/10 bg-white py-1.5 shadow-xl">
                    {manageItems.map((i) => <MenuButton key={i.to} i={i} onClick={() => go(i.to)} />)}
                  </div>
                )}
              </div>
            )}

            {has("invoices") && <NavLink to="/invoices" className={linkCls}>New invoice</NavLink>}
            {!user && <NavLink to="/book" className={linkCls}>Book appointment</NavLink>}
            <NavLink to="/careers" className={linkCls}>Careers</NavLink>

            {user ? (
              <div className="relative ml-2" ref={accountRef}>
                <button type="button" aria-haspopup="menu" aria-expanded={accountOpen} aria-label="Account menu"
                  onClick={() => { setAccountOpen((v) => !v); setManageOpen(false); }}
                  className={`flex items-center gap-2 rounded-full py-1 pl-1 pr-2.5 transition-colors ${accountOpen ? "bg-black/[0.06]" : "hover:bg-black/[0.04]"}`}>
                  <Avatar />
                  <span className="hidden max-w-[150px] text-left lg:block">
                    <span className="block truncate text-sm font-semibold leading-tight text-[#132A20]">{displayName}</span>
                    {roleLabel && isActive && <span className="block truncate text-[11px] leading-tight text-[#132A20]/50">{roleLabel}</span>}
                  </span>
                  <ChevronDown className={`h-4 w-4 text-[#132A20]/50 transition-transform ${accountOpen ? "rotate-180" : ""}`} />
                </button>
                {accountOpen && (
                  <div role="menu" className="absolute right-0 mt-2 w-72 overflow-hidden rounded-2xl border border-black/10 bg-white shadow-2xl">
                    <div className="flex items-center gap-3 bg-[#FAF8F3] px-4 py-3.5">
                      <Avatar size="h-11 w-11" text="text-base" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#132A20]">{displayName}</p>
                        <p className="truncate text-xs text-[#132A20]/55">{email}</p>
                        {roleLabel && isActive && <p className="truncate text-[11px] text-[#132A20]/50">{roleLabel} · {companyName}</p>}
                      </div>
                    </div>
                    {accountItems.length > 0 && (
                      <div className="py-1.5">{accountItems.map((i) => <MenuButton key={i.to} i={i} onClick={() => go(i.to)} />)}</div>
                    )}
                    <div className="border-t border-black/[0.06] py-1.5">
                      <button type="button" role="menuitem" onClick={handleSignOut}
                        className="flex min-h-[44px] w-full items-center gap-2.5 px-4 text-left text-sm font-medium text-red-600 hover:bg-red-50">
                        <LogOut className="h-4 w-4" />Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Button onClick={() => navigate("/auth")} className="ml-2 h-9 rounded-xl bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]">Sign in</Button>
            )}
          </div>

          {/* ── Mobile ── */}
          <button type="button" onClick={() => setMobileOpen((v) => !v)} aria-label={mobileOpen ? "Close menu" : "Open menu"} aria-expanded={mobileOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[#132A20]/70 hover:bg-black/[0.05] md:hidden">
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-black/[0.06] bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          {user && (
            <div className="flex items-center gap-3 bg-[#FAF8F3] px-4 py-4">
              <Avatar size="h-11 w-11" text="text-base" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#132A20]">{displayName}</p>
                <p className="truncate text-xs text-[#132A20]/55">{email}</p>
                {roleLabel && isActive && <p className="truncate text-[11px] text-[#132A20]/50">{roleLabel}</p>}
              </div>
            </div>
          )}
          <div className="space-y-4 py-3">
            <div>
              {isActive && <MenuButton i={{ to: "/", label: "Home", icon: UserCircle2 }} onClick={() => go("/")} />}
              {has("invoices") && <MenuButton i={{ to: "/invoices", label: "New invoice", icon: FileText }} onClick={() => go("/invoices")} />}
              {!user && <MenuButton i={{ to: "/book", label: "Book appointment", icon: CalendarClock }} onClick={() => go("/book")} />}
              <MenuButton i={{ to: "/careers", label: "Careers", icon: Briefcase }} onClick={() => go("/careers")} />
            </div>
            {manageItems.length > 0 && (
              <div>
                <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#132A20]/45">Manage</p>
                {manageItems.map((i) => <MenuButton key={i.to} i={i} onClick={() => go(i.to)} />)}
              </div>
            )}
            {accountItems.length > 0 && (
              <div>
                <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[#132A20]/45">Account</p>
                {accountItems.map((i) => <MenuButton key={i.to} i={i} onClick={() => go(i.to)} />)}
              </div>
            )}
            <div className="border-t border-black/[0.06] px-4 pt-3">
              {user ? (
                <Button onClick={handleSignOut} variant="outline" className="h-11 w-full rounded-xl border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700">
                  <LogOut className="mr-1.5 h-4 w-4" />Sign out
                </Button>
              ) : (
                <Button onClick={() => go("/auth")} className="h-11 w-full rounded-xl bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]">Sign in</Button>
              )}
            </div>
          </div>
        </div>
      )}
    </nav>
  );
};

export default Navbar;