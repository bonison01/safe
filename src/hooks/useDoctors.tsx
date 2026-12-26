// 📁 safesight/src/hooks/useDoctors.ts
import { useQuery } from "@tanstack/react-query";
import { useMe } from "@/hooks/useMe";
import { loadDoctors, loadMyDoctor } from "@/lib/doctorData";

export const DOCTORS_KEY = ["doctors"] as const;

/** Every reference doctor (people with "Invoices" or "Appointments") */
export function useDoctors() {
  const { me, has } = useMe();
  return useQuery({ queryKey: [...DOCTORS_KEY, me?.id], enabled: has("invoices") || has("appointments"), staleTime: 60_000, queryFn: loadDoctors });
}

/** The doctor the signed-in person is, if their login is linked to one in Company settings → Doctors */
export function useMyDoctor() {
  const { me, isActive, role } = useMe();
  const q = useQuery({
    queryKey: ["my-doctor", me?.id], enabled: isActive && !!me, staleTime: 5 * 60_000,
    queryFn: () => loadMyDoctor(me!.id),
  });
  const doctor = q.data ?? null;
  // Their login has no staff permission at all: the app is just their dashboard
  const onlyDoctor = !!doctor && role === "custom" && !Object.values(me?.permissions ?? {}).some(Boolean);
  return { doctor, onlyDoctor, loading: q.isLoading };
}