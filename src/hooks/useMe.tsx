// 📁 safesight/src/hooks/useMe.tsx
// The signed-in person: approval status, role, permissions, locations, invoice history window.
// Wrap the app in <MeProvider> (inside <AuthProvider>), then call useMe() anywhere.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { parseHistory, type HistoryAccess } from "@/lib/historyAccess";
import { resolvePermission, type PermKey, type Permissions, type Role, type UserStatus } from "@/lib/permissions";

export interface MeRow {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  avatar_url: string | null;
  status: UserStatus;
  role: Role;
  permissions: Permissions;
  allowed_location_ids: string[];
  history_access: unknown;
  attendance_exempt: boolean;
  history_from: string | null;
  history_to: string | null;
}

export interface MeContext {
  /** Only true until the person's access is known the first time; later refreshes are silent */
  loading: boolean;
  /** Access couldn't be loaded (e.g. no internet) and nothing is known yet */
  failed: boolean;
  me: MeRow | null;
  status: UserStatus | null;
  role: Role | null;
  isActive: boolean;
  isOwner: boolean;
  isAdmin: boolean;            // owner or admin
  has: (p: PermKey) => boolean;
  /** Location ids this person may use; null = every location */
  allowedLocationIds: string[] | null;
  locationAllowed: (locationId: string | null | undefined) => boolean;
  history: HistoryAccess | null;
  historyFrom: string | null;  // YYYY-MM-DD, null = no limit
  historyTo: string | null;
  displayName: string;
  refresh: () => Promise<void>;
}

// The last known access, kept on this device so opening or refreshing the app shows the page at
// once. It is checked with the server right after, and the database decides what anyone can
// really read or change. Removed on sign out.
const SAVED_KEY = "safesight-me";
const readSaved = (): MeRow | null => {
  try {
    const row = JSON.parse(localStorage.getItem(SAVED_KEY) || "null") as MeRow | null;
    return row && row.id && row.status === "active" && Array.isArray(row.allowed_location_ids) ? row : null;
  } catch { return null; }
};
const writeSaved = (row: MeRow | null) => {
  try {
    if (row?.status === "active") localStorage.setItem(SAVED_KEY, JSON.stringify(row));
    else localStorage.removeItem(SAVED_KEY);
  } catch { /* storage blocked */ }
};

const Ctx = createContext<MeContext | null>(null);

export const MeProvider = ({ children }: { children: ReactNode }) => {
  const { user, loading: authLoading } = useAuth();
  const userId = user?.id ?? null;
  // What we know, and about whom
  const [state, setState] = useState<{ forId: string | null; me: MeRow | null; failed: boolean }>(() => {
    const row = readSaved();
    return { forId: row?.id ?? null, me: row, failed: false };
  });
  const latest = useRef(0);
  const known = !!userId && state.forId === userId;
  const me = known ? state.me : null;
  // Refreshing must NOT set this: ProtectedRoute would swap the open page for a spinner, and the
  // page would start again from nothing every time the browser tab is opened again.
  const loading = !!userId && !known;

  const load = useCallback(async () => {
    const req = ++latest.current;
    if (!userId) { writeSaved(null); setState({ forId: null, me: null, failed: false }); return; }
    // The app_users row is made by a trigger when the account is created; retry briefly in case
    // the very first request races it.
    let row: MeRow | null = null;
    let failed = false;
    for (let i = 0; i < 3 && !row; i++) {
      if (i) await new Promise((r) => setTimeout(r, 600));
      try {
        const { data, error } = await supabase.rpc("me");
        failed = !!error;
        row = (data as MeRow | null) ?? null;
      } catch { failed = true; }
      if (req !== latest.current) return; // a newer check has started
    }
    if (row || !failed) writeSaved(row);
    setState((prev) => {
      const old = prev.forId === userId ? prev.me : null;
      // Couldn't reach the server: keep what we already know
      if (!row && failed) return old ? prev : { forId: userId, me: null, failed: true };
      // Nothing changed: keep the same object, so nothing on the page re-runs
      if (old && row && JSON.stringify(old) === JSON.stringify(row)) return prev;
      return { forId: userId, me: row, failed: false };
    });
    if (row?.status === "active") void supabase.rpc("touch_last_seen");
  }, [userId]);

  useEffect(() => { if (!authLoading) void load(); }, [authLoading, load]);

  // Pick up approvals / permission changes without a reload
  useEffect(() => {
    if (!userId) return;
    const ch = supabase
      .channel(`me-${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "app_users", filter: `id=eq.${userId}` }, () => { void load(); })
      .subscribe();
    const onFocus = () => { void load(); };
    window.addEventListener("focus", onFocus);
    return () => { void supabase.removeChannel(ch); window.removeEventListener("focus", onFocus); };
  }, [userId, load]);

  const value = useMemo<MeContext>(() => {
    const role = me?.role ?? null;
    const status = me?.status ?? null;
    const isActive = status === "active";
    const isOwner = isActive && role === "owner";
    const isAdmin = isActive && (role === "owner" || role === "admin");
    const allowed = isAdmin || !me?.allowed_location_ids?.length ? null : me.allowed_location_ids;
    return {
      loading: authLoading || loading,
      failed: known && state.failed,
      me,
      status,
      role,
      isActive,
      isOwner,
      isAdmin,
      has: (p) => resolvePermission(role, status, me?.permissions, p),
      allowedLocationIds: allowed,
      locationAllowed: (id) => !allowed || !id || allowed.includes(id),
      history: parseHistory(me?.history_access),
      historyFrom: me?.history_from ?? null,
      historyTo: me?.history_to ?? null,
      displayName: me?.full_name || user?.user_metadata?.full_name || me?.email?.split("@")[0] || "Account",
      refresh: load,
    };
  }, [me, loading, known, state.failed, authLoading, load, user]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useMe = (): MeContext => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMe must be used inside <MeProvider>");
  return v;
};