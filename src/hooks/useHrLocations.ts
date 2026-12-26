// 📁 safesight/src/hooks/useHrLocations.ts
// HR × store locations: the company's locations (Company settings → Locations),
// which of them the signed-in person may work with, and the job rule (same as public.hr_loc_ok()).
import { useCallback, useMemo } from "react";
import { useCompany } from "@/hooks/useCompany";
import { useLocationAccess } from "@/hooks/useLocationAccess";
import { hrLocationOk } from "@/lib/jobPoster";

export function useHrLocations() {
  const { allowed, loading: accessLoading } = useLocationAccess();
  const { activeLocations, loading: locLoading } = useCompany();
  const all = useMemo(() => activeLocations.map((l) => l.name), [activeLocations]);

  /** Locations this person can post jobs at (limited people: only theirs) */
  const mine = useMemo(() => (allowed ? (all.length ? all.filter((l) => allowed.includes(l)) : allowed) : all), [all, allowed]);
  /** Can they see (write = false) or change (write = true) a job at this location? */
  const canJob = useCallback((loc: string | null | undefined, write: boolean) => hrLocationOk(loc, allowed, write), [allowed]);

  return { all, mine, allowed, restricted: !!allowed, canJob, loading: locLoading || accessLoading };
}
