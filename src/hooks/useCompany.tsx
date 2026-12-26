// 📁 safesight/src/hooks/useCompany.tsx
// Safesight's own details (name, logo, invoice defaults…) and its locations.
// There is only one company, so there is nothing to choose or switch.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useAuth } from "@/hooks/useAuth";
import { useMe } from "@/hooks/useMe";

export type CompanySettings = Tables<"company_settings">;
export type Location = Tables<"locations">;

export const COMPANY_KEY = ["company_settings"] as const;
export const LOCATIONS_KEY = ["locations"] as const;

export function useCompany() {
  const { user } = useAuth();
  const { isActive } = useMe();
  const qc = useQueryClient();

  const settings = useQuery({
    queryKey: COMPANY_KEY,
    enabled: !!user,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<CompanySettings | null> => {
      const { data, error } = await supabase.from("company_settings").select("*").maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const locations = useQuery({
    queryKey: LOCATIONS_KEY,
    enabled: !!user && isActive,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<Location[]> => {
      const { data, error } = await supabase.from("locations").select("*").order("sort_order").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const all = locations.data ?? [];
  return {
    loading: settings.isLoading || locations.isLoading,
    /** Company details couldn't be loaded */
    failed: settings.isError,
    company: settings.data ?? null,
    name: settings.data?.name ?? "Safesight",
    logoUrl: settings.data?.logo_url ?? null,
    locations: all,
    activeLocations: all.filter((l) => l.is_active),
    defaultLocation: all.find((l) => l.is_default) ?? all[0] ?? null,
    refresh: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: COMPANY_KEY }), qc.invalidateQueries({ queryKey: LOCATIONS_KEY })]);
    },
  };
}