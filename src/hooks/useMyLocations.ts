// 📁 safesight/src/hooks/useMyLocations.ts
// The locations this person may see (by id). Owner, admins and staff without a limit: all of them.
import { useMemo } from "react";
import { useCompany } from "@/hooks/useCompany";
import { useMe } from "@/hooks/useMe";

export function useMyLocations() {
  const { me, isAdmin } = useMe();
  const { locations } = useCompany();
  return useMemo(() => {
    const ids = me?.allowed_location_ids ?? [];
    const restricted = !isAdmin && ids.length > 0;
    const mine = restricted ? locations.filter((l) => ids.includes(l.id)) : locations;
    const open = mine.filter((l) => l.is_active);
    return {
      restricted,
      /** Closed locations included, so old entries can still be filtered */
      mine,
      /** Where a new entry can be added */
      open,
      nameOf: (id: string | null | undefined) => locations.find((l) => l.id === id)?.name ?? null,
    };
  }, [me?.allowed_location_ids, isAdmin, locations]);
}