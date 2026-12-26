// 📁 safesight/src/components/Navbar.tsx
// Top bar: logo, the pages used most, a Menu with every page in groups, and the account menu.
// Items appear only for what the signed-in person is allowed to use.
// Logo: public/logo.png. If that file is missing, the logo from Company settings, then the initials.
import { useEffect, useRef, useState, type ComponentType } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  Activity, BookOpen, Briefcase, CalendarCheck, CalendarClock, CalendarPlus, ChevronDown, CreditCard, FileSignature, FileText, HandCoins,
  Home, LayoutDashboard, LayoutGrid, LogOut, Megaphone, Menu, Package, Palette, Plus, Save, Settings, ShoppingCart, Stethoscope, UserCircle2,
  Users, Users2, Wallet, X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import { useMyDoctor } from "@/hooks/useDoctors";
import { ROLE_INFO, type PermKey } from "@/lib/permissions";

type Item = { to: string; label: string; icon: ComponentType<{ className?: string }>; perm?: PermKey | PermKey[]; adminOnly?: boolean };

/** Always on the bar on a computer */
const MAIN: Item[] = [
  { to: "/", label: "Home", icon: Home },
  { to: "/appointments", label: "Appointments", icon: CalendarClock, perm: "appointments" },
  { to: "/saved-invoices", label: "Invoices", icon: FileText, perm: "invoices" },
  { to: "/customers", label: "Customers", icon: Users, perm: "customers" },
  { to: "/inventory", label: "Inventory", icon: Package, perm: "inventory" },
];

const GROUPS: { title: string; items: Item[] }[] = [
  { title: "Sales", items: [
    { to: "/invoices", label: "New invoice", icon: Plus, perm: "invoices" },
    { to: "/saved-invoices", label: "Saved invoices", icon: Save, perm: "invoices" },
    { to: "/draft-invoices", label: "Draft invoices", icon: FileText, perm: "invoices" },
    { to: "/customers", label: "Customers", icon: Users, perm: "customers" },
    { to: "/appointments", label: "Appointments", icon: CalendarClock, perm: "appointments" },
    { to: "/doctors", label: "Doctors", icon: Stethoscope, perm: "invoices" },
  ] },
  { title: "Stock and money", items: [
    { to: "/inventory", label: "Inventory", icon: Package, perm: "inventory" },
    { to: "/purchase-invoices", label: "Purchases", icon: ShoppingCart, perm: "cashbook" },
    { to: "/cashbook", label: "Cashbook", icon: BookOpen, perm: "cashbook" },
    { to: "/cashflow", label: "Cashflow", icon: Wallet, perm: ["cashflow_expenses", "cashflow_full"] },
    { to: "/loans", label: "Loans", icon: HandCoins, perm: "loans" },
  ] },
  { title: "Team", items: [
    { to: "/attendance", label: "Attendance", icon: CalendarCheck },
    { to: "/employees", label: "Employees", icon: CreditCard, perm: "employees" },
    { to: "/hr", label: "Job openings", icon: Briefcase, perm: "hr" },
    { to: "/letters", label: "Letters", icon: FileSignature, perm: "letters" },
  ] },
  { title: "Public pages", items: [
    { to: "/book", label: "Booking page", icon: CalendarPlus },
    { to: "/careers", label: "Careers page", icon: Megaphone },
  ] },
];

const ACCOUNT: Item[] = [
  { to: "/account", label: "My account", icon: UserCircle2 },
  { to: "/business-settings", label: "Company settings", icon: Settings, adminOnly: true },
  { to: "/invoice-template", label: "Invoice template", icon: Palette, perm: "invoice_settings" },
  { to: "/team-settings", label: "Team access", icon: Users2, perm: "team_settings" },
  { to: "/activity-log", label: "Activity log", icon: Activity, perm: "activity_log" },
];

const initialsOf = (name: string) =>
  name.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";

const focus = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F2C14E]";

/** Logo on a white tile, so a logo of any colour can be seen */
const Brand = ({ name, savedLogo }: { name: string; savedLogo: string | null }) => {
  const sources = ["/logo.png", savedLogo].filter(Boolean) as string[];
  const [failed, setFailed] = useState<string[]>([]);
  const [wide, setWide] = useState(false);
  const src = sources.find((s) => !failed.includes(s));
  return (
    <Link to="/" aria-label={`${name}, home`} className={`flex min-w-0 shrink-0 items-center gap-2.5 rounded-xl ${focus}`}>
      <span className="flex h-11 min-w-[44px] items-center justify-center rounded-xl bg-white px-1.5">
        {src
          ? <img src={src} alt="" className="h-9 max-w-[150px] object-contain" onError={() => setFailed((f) => [...f, src])}
              onLoad={(e) => setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.8)} />
          : <span className="text-sm font-bold text-[#173B2E]">{initialsOf(name)}</span>}
      </span>
      {/* A wide logo already has the name in it */}
      {!(src && wide) && <span className="truncate text-lg font-bold tracking-tight text-white">{name}</span>}
    </Link>
  );
};

const Navbar = () => {
  const [open, setOpen] = useState<"menu" | "account" | "mobile" | null>(null);
  const { user, signOut } = useAuth();
  const { me, has, isAdmin, isActive, role, displayName } = useMe();
  const { name: companyName, logoUrl } = useCompany();
  const { doctor, onlyDoctor } = useMyDoctor();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const bar = useRef<HTMLElement>(null);

  useEffect(() => { setOpen(null); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    // The page behind the phone menu shouldn't scroll
    const before = document.body.style.overflow;
    if (open === "mobile") document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = before;
    };
  }, [open]);

  const allowed = (i: Item) =>
    isActive && (!i.adminOnly || isAdmin) && (!i.perm || (Array.isArray(i.perm) ? i.perm.some(has) : has(i.perm)))
    && !(onlyDoctor && i.to === "/attendance"); // a doctor's login without staff access doesn't punch in
  const isOn = (to: string) => pathname === to || (to !== "/" && pathname.startsWith(`${to}/`));
  const main = MAIN.filter(allowed);
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(allowed) })).filter((g) => g.items.length);
  const account: Item[] = [...(doctor ? [{ to: "/my-dashboard", label: "My dashboard", icon: LayoutDashboard }] : []), ...ACCOUNT.filter(allowed)];
  const email = me?.email ?? user?.email ?? "";
  const roleLabel = role && isActive ? ROLE_INFO[role].label : null;
  const canInvoice = isActive && has("invoices");
  const toggle = (k: "menu" | "account" | "mobile") => setOpen((v) => (v === k ? null : k));
  const close = () => setOpen(null);

  const handleSignOut = async () => {
    close();
    await signOut();
    navigate("/auth");
  };

  const avatar = me?.avatar_url
    ? <img src={me.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
    : <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F2C14E] text-sm font-bold text-[#132A20]">{initialsOf(displayName)}</span>;

  const barLink = (to: string, label: string) => (
    <Link key={to} to={to} aria-current={isOn(to) ? "page" : undefined}
      className={`relative flex h-16 items-center px-3 text-sm font-medium transition-colors ${focus} ${isOn(to)
        ? "text-white after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:rounded-t after:bg-[#F2C14E]" : "text-white/75 hover:text-white"}`}>{label}</Link>
  );
  const row = (i: Item) => (
    <Link key={i.to} to={i.to} onClick={close} aria-current={isOn(i.to) ? "page" : undefined}
      className={`flex min-h-[44px] items-center gap-3 rounded-lg px-2.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173B2E] ${isOn(i.to)
        ? "bg-[#173B2E]/[0.08] font-semibold text-[#173B2E]" : "text-[#132A20] hover:bg-[#FAF8F3]"}`}>
      <i.icon className="h-[18px] w-[18px] shrink-0 text-[#173B2E]/70" /><span className="truncate">{i.label}</span>
    </Link>
  );
  const heading = (t: string) => <p className="px-2.5 pb-1 text-xs font-semibold text-[#132A20]/55">{t}</p>;
  const signOutButton = (
    <button type="button" onClick={() => void handleSignOut()} className="flex min-h-[44px] w-full items-center gap-3 rounded-lg px-2.5 text-left text-sm font-medium text-red-600 hover:bg-red-50">
      <LogOut className="h-[18px] w-[18px]" />Sign out
    </button>
  );
  const newInvoice = "items-center justify-center rounded-xl bg-[#F2C14E] font-semibold text-[#132A20] transition-colors hover:bg-[#e6b238]";

  return (
    <nav ref={bar} aria-label="Main" className="fixed inset-x-0 top-0 z-50 bg-[#173B2E] text-white shadow-md print:hidden">
      <div className="relative mx-auto flex h-16 w-full max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-8">
        <Brand name={companyName} savedLogo={logoUrl} />

        {/* ── Computer ── */}
        <div className="ml-4 hidden items-center lg:flex">{main.map((i) => barLink(i.to, i.label))}</div>
        <div className="ml-auto hidden items-center gap-2 md:flex">
          {!user && <>{barLink("/book", "Book appointment")}{barLink("/careers", "Careers")}</>}
          {groups.length > 0 && (
            <button type="button" aria-expanded={open === "menu"} aria-controls="nav-menu" onClick={() => toggle("menu")}
              className={`flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium transition-colors ${focus} ${open === "menu" ? "bg-white/20" : "bg-white/10 hover:bg-white/20"}`}>
              <LayoutGrid className="h-4 w-4" />Menu
            </button>
          )}
          {canInvoice && <Link to="/invoices" className={`flex h-10 px-4 text-sm ${newInvoice} ${focus}`}><Plus className="mr-1.5 h-4 w-4" />New invoice</Link>}
          {user ? (
            <button type="button" aria-expanded={open === "account"} aria-controls="nav-account" aria-label={`Account of ${displayName}`} onClick={() => toggle("account")}
              className={`flex items-center gap-1.5 rounded-full p-0.5 pr-2 transition-colors ${focus} ${open === "account" ? "bg-white/20" : "hover:bg-white/10"}`}>
              {avatar}<ChevronDown className={`h-4 w-4 text-white/70 transition-transform ${open === "account" ? "rotate-180" : ""}`} />
            </button>
          ) : <Link to="/auth" className={`flex h-10 px-5 text-sm ${newInvoice} ${focus}`}>Sign in</Link>}
        </div>

        {open === "menu" && (
          <div id="nav-menu" className="absolute right-4 top-full mt-2 hidden max-h-[calc(100dvh-6rem)] w-[min(860px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-black/10 bg-white p-4 text-[#132A20] shadow-2xl sm:right-6 md:block lg:right-8">
            <div className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">{groups.map((g) => <div key={g.title}>{heading(g.title)}{g.items.map(row)}</div>)}</div>
          </div>
        )}
        {open === "account" && (
          <div id="nav-account" className="absolute right-4 top-full mt-2 hidden w-72 rounded-2xl border border-black/10 bg-white p-2 text-[#132A20] shadow-2xl sm:right-6 md:block lg:right-8">
            <div className="px-2.5 py-2"><p className="truncate text-sm font-semibold">{displayName}</p><p className="truncate text-xs text-[#132A20]/60">{email}</p>{roleLabel && <p className="text-xs text-[#132A20]/60">{roleLabel}</p>}</div>
            <div className="border-t border-black/[0.08] py-1">{account.map(row)}</div>
            <div className="border-t border-black/[0.08] pt-1">{signOutButton}</div>
          </div>
        )}

        {/* ── Phone ── */}
        <div className="ml-auto flex items-center gap-2 md:hidden">
          {canInvoice && <Link to="/invoices" aria-label="New invoice" className={`flex h-11 w-11 ${newInvoice} ${focus}`}><Plus className="h-5 w-5" /></Link>}
          <button type="button" aria-label={open === "mobile" ? "Close menu" : "Open menu"} aria-expanded={open === "mobile"} aria-controls="nav-mobile" onClick={() => toggle("mobile")}
            className={`flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 ${focus}`}>{open === "mobile" ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        </div>
      </div>

      {open === "mobile" && (
        <div id="nav-mobile" className="h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain bg-white px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-4 text-[#132A20] md:hidden">
          {user && <div className="mb-4 flex items-center gap-3 px-2.5">{avatar}<div className="min-w-0"><p className="truncate text-sm font-semibold">{displayName}</p><p className="truncate text-xs text-[#132A20]/60">{[roleLabel, email].filter(Boolean).join(" · ")}</p></div></div>}
          {isActive && row(MAIN[0])}
          {!user && <>{row({ to: "/book", label: "Book appointment", icon: CalendarPlus })}{row({ to: "/careers", label: "Careers", icon: Megaphone })}
            <Link to="/auth" onClick={close} className="mt-4 flex h-12 items-center justify-center rounded-xl bg-[#173B2E] font-semibold text-white">Sign in</Link></>}
          {groups.map((g) => <div key={g.title} className="mt-4 border-t border-black/[0.08] pt-4">{heading(g.title)}<div className="grid grid-cols-2 gap-x-2">{g.items.map(row)}</div></div>)}
          {user && <div className="mt-4 border-t border-black/[0.08] pt-4">{heading("Account")}<div className="grid grid-cols-2 gap-x-2">{account.map(row)}</div>{signOutButton}</div>}
        </div>
      )}
    </nav>
  );
};

export default Navbar;