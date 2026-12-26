// 📁 safesight/src/components/ProtectedRoute.tsx
// Every private page goes through here:
//   not signed in ............ → /auth
//   can't reach the server ... → "Couldn't connect" screen
//   signed in, not approved .. → "Waiting for approval" screen
//   disabled ................. → "Access turned off" screen
//   missing permission ....... → "No access" screen
import { useEffect, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Clock, Lock, LogOut, RefreshCw, ShieldOff, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";
import type { PermKey } from "@/lib/permissions";

interface Props {
  children: ReactNode;
  /** Needs this permission (or any of these) */
  perm?: PermKey | PermKey[];
  /** Owner or admin only */
  adminOnly?: boolean;
}

const Spinner = () => (
  <div className="flex min-h-[60vh] items-center justify-center">
    <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#173B2E]/15 border-t-[#173B2E]" aria-label="Loading" />
  </div>
);

const Screen = ({ icon: Icon, tone, title, children }: { icon: typeof Clock; tone: string; title: string; children: ReactNode }) => (
  <div className="flex min-h-[70vh] items-center justify-center px-4">
    <div className="w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-6 text-center shadow-sm sm:p-8">
      <span className={`mx-auto flex h-14 w-14 items-center justify-center rounded-full ${tone}`}><Icon className="h-6 w-6" /></span>
      <h1 className="mt-4 text-xl font-bold text-[#132A20]">{title}</h1>
      <div className="mt-2 space-y-4 text-sm text-[#132A20]/65">{children}</div>
    </div>
  </div>
);

export const WaitingForApproval = () => {
  const { signOut, user } = useAuth();
  const { refresh, me } = useMe();
  const { name } = useCompany();
  const navigate = useNavigate();
  return (
    <Screen icon={Clock} tone="bg-orange-50 text-orange-700" title="Waiting for approval">
      <p>
        Your account <strong className="text-[#132A20]">{me?.email ?? user?.email}</strong> has been created.
        The {name} owner or an admin needs to approve it and choose what you can use.
      </p>
      <p>This page updates by itself once you're approved.</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        <Button variant="outline" className="h-11 rounded-xl" onClick={() => void refresh()}>
          <RefreshCw className="mr-1.5 h-4 w-4" /> Check again
        </Button>
        <Button variant="ghost" className="h-11 rounded-xl text-red-600 hover:bg-red-50 hover:text-red-700"
          onClick={async () => { await signOut(); navigate("/auth"); }}>
          <LogOut className="mr-1.5 h-4 w-4" /> Sign out
        </Button>
      </div>
    </Screen>
  );
};

const CouldNotConnect = () => {
  const { refresh } = useMe();
  const [busy, setBusy] = useState(false);
  return (
    <Screen icon={WifiOff} tone="bg-zinc-100 text-zinc-700" title="Couldn't connect">
      <p>We couldn't load your account. Check your internet connection and try again.</p>
      <Button variant="outline" className="h-11 rounded-xl" disabled={busy}
        onClick={async () => { setBusy(true); await refresh(); setBusy(false); }}>
        <RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? "animate-spin" : ""}`} /> Try again
      </Button>
    </Screen>
  );
};

const AccessDisabled = () => {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  return (
    <Screen icon={ShieldOff} tone="bg-zinc-100 text-zinc-700" title="Access turned off">
      <p>Your access to this app has been turned off. Contact the owner or an admin if you think this is a mistake.</p>
      <Button variant="outline" className="h-11 rounded-xl" onClick={async () => { await signOut(); navigate("/auth"); }}>
        <LogOut className="mr-1.5 h-4 w-4" /> Sign out
      </Button>
    </Screen>
  );
};

export const NoAccess = () => {
  const navigate = useNavigate();
  return (
    <Screen icon={Lock} tone="bg-red-50 text-red-600" title="No access">
      <p>You don't have permission to open this page. Ask the owner or an admin if you need it.</p>
      <Button className="h-11 rounded-xl bg-[#173B2E] text-[#F2C14E] hover:bg-[#0d251c]" onClick={() => navigate("/")}>Go home</Button>
    </Screen>
  );
};

const ProtectedRoute = ({ children, perm, adminOnly }: Props) => {
  const { user, loading: authLoading } = useAuth();
  const { loading, failed, status, has, isAdmin } = useMe();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!authLoading && !user) navigate(`/auth?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  }, [authLoading, user, navigate, location.pathname, location.search]);

  if (authLoading || (user && loading)) return <Spinner />;
  if (!user) return null;
  if (failed) return <CouldNotConnect />;
  if (status === "disabled") return <AccessDisabled />;
  if (status !== "active") return <WaitingForApproval />;
  if (adminOnly && !isAdmin) return <NoAccess />;
  if (perm) {
    const list = Array.isArray(perm) ? perm : [perm];
    if (!list.some((p) => has(p))) return <NoAccess />;
  }
  return <>{children}</>;
};

export default ProtectedRoute;