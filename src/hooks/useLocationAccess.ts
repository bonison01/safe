// 📁 safesight/src/hooks/useLocationAccess.ts
// Which store locations the signed-in person may work with (by location name).
// Owner, admins and staff without a limit → every location (allowed = null).
// The database enforces the same rule with public.location_ok() / my_location_names().
import { useCallback, useMemo } from "react";
import { useMe } from "@/hooks/useMe";
import { useCompany } from "@/hooks/useCompany";

export function useLocationAccess() {
  const { me, isAdmin, loading: meLoading } = useMe();
  const { locations, loading: locLoading } = useCompany();

  const allowed = useMemo<string[] | null>(() => {
    const ids = me?.allowed_location_ids ?? [];
    if (isAdmin || ids.length === 0) return null;
    return locations.filter((l) => ids.includes(l.id)).map((l) => l.name);
  }, [me?.allowed_location_ids, isAdmin, locations]);

  const restricted = !!allowed;
  const canAccess = useCallback((loc: string | null | undefined) => !allowed || (!!loc && allowed.includes(loc)), [allowed]);
  const filterLocations = useCallback((locs: string[]) => (allowed ? locs.filter((l) => allowed.includes(l)) : locs), [allowed]);

  return { allowed, restricted, loading: meLoading || locLoading, canAccess, filterLocations };
}
