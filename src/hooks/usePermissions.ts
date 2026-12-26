// 📁 safesight/src/hooks/usePermissions.ts
// Kept so pages that still import usePermissions keep working. New code: use useMe() directly.
import { useMe } from "@/hooks/useMe";
export type { PermKey, Role } from "@/lib/permissions";
export { MANAGER_PERMS } from "@/lib/permissions";

export const usePermissions = () => {
  const m = useMe();
  return {
    loading: m.loading,
    role: m.role ?? "none",
    isOwner: m.isOwner,
    isAdmin: m.isAdmin,
    has: m.has,
    history: m.history,
    historyFrom: m.historyFrom,
    historyTo: m.historyTo,
  };
};
export const clearPermissionCache = () => {};
