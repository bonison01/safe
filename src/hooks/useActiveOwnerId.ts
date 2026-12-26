// 📁 safesight/src/hooks/useActiveOwnerId.ts
// TEMPORARY — only for pages not yet moved to the single-company schema.
// There is no "owner id" any more: every table belongs to Safesight. Delete this file once
// no page imports it (grep useActiveOwnerId).
import { useAuth } from "@/hooks/useAuth";

/** @deprecated single-company app: drop owner_id filters instead */
export const useActiveOwnerId = (): string | null => useAuth().user?.id ?? null;
