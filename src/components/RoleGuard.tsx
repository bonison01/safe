// 📁 safesight/src/components/RoleGuard.tsx
// Shows its children only when the signed-in person has the permission.
// (Page-level checks live in ProtectedRoute; use this for parts of a page.)
import type { ReactNode } from "react";
import { useMe } from "@/hooks/useMe";
import type { PermKey } from "@/lib/permissions";

interface RoleGuardProps {
  section: PermKey;
  children: ReactNode;
  fallback?: ReactNode;
}

const RoleGuard = ({ section, children, fallback = null }: RoleGuardProps) => {
  const { has, loading } = useMe();
  if (loading) return null;
  return <>{has(section) ? children : fallback}</>;
};

export default RoleGuard;
