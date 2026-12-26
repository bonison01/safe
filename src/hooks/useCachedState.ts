// 📁 safesight/src/hooks/useCachedState.ts
// useState for data loaded from the server, remembered while the app is open.
// Coming back to a page shows the last data straight away (no "Loading…") while the page
// fetches fresh data in the background.
//
//   const [rows, setRows, hasRows] = useCachedState<Row[]>("customers", []);
//   const showLoading = loading && !hasRows;
//
// • Put anything that changes the result in the key (dates, id…).
// • Kept in memory only, separately for each signed-in person, and cleared on sign out.
import { useCallback, useRef, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";

const MAX_ENTRIES = 40;
const store = new Map<string, unknown>();
const listeners = new Map<string, Set<() => void>>();

const notify = (key: string) => listeners.get(key)?.forEach((fn) => fn());

const write = (key: string, value: unknown) => {
  store.delete(key); // re-insert, so the oldest entries come first
  store.set(key, value);
  // Forget the oldest data that no open page is showing
  for (const k of store.keys()) {
    if (store.size <= MAX_ENTRIES) break;
    if (k !== key && !listeners.get(k)?.size) store.delete(k);
  }
  notify(key);
};

export const clearCachedState = () => {
  store.clear();
  listeners.forEach((_, key) => notify(key));
};

export function useCachedState<T>(key: string, initial: T): [T, (next: T | ((prev: T) => T)) => void, boolean] {
  const { user } = useAuth();
  const fullKey = `${user?.id ?? "-"}|${key}`;
  const empty = useRef(initial).current;

  const subscribe = useCallback((fn: () => void) => {
    const set = listeners.get(fullKey) ?? new Set<() => void>();
    set.add(fn);
    listeners.set(fullKey, set);
    return () => { set.delete(fn); if (!set.size) listeners.delete(fullKey); };
  }, [fullKey]);
  const read = () => (store.has(fullKey) ? (store.get(fullKey) as T) : empty);
  const value = useSyncExternalStore(subscribe, read);

  const setValue = useCallback((next: T | ((prev: T) => T)) => {
    const prev = store.has(fullKey) ? (store.get(fullKey) as T) : empty;
    write(fullKey, typeof next === "function" ? (next as (p: T) => T)(prev) : next);
  }, [fullKey, empty]);

  return [value, setValue, store.has(fullKey)];
}