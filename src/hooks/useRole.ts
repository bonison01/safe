// 📁 safesight/src/hooks/useRole.ts
// Kept so older components keep compiling. New code: use useMe().has("…").
import { useMe } from "@/hooks/useMe";
import type { PermKey } from "@/lib/permissions";

export type CustomPermissions = Partial<Record<PermKey, boolean>>;

/** @deprecated use useMe() */
export const useRole = () => {
  const m = useMe();
  return {
    role: m.role,
    customPermissions: (m.me?.permissions ?? {}) as CustomPermissions,
    isAdmin: m.isAdmin,
    canDelete: m.isAdmin,
    can: (section: PermKey) => m.has(section),
    isLoading: m.loading,
  };
};
