// 📁 safesight/src/lib/cookieStorage.ts
// Keeps the Supabase login in cookies, so people stay signed in after closing the browser.
//   • One cookie holds about 4 KB, so a login is split over several: <key>.0, <key>.1, …
//   • Sent over https only (when the site is on https), and never to other websites (SameSite=Lax).
//   • Logins saved in localStorage by older versions are moved over, so nobody is signed out.
//   • If the browser blocks cookies, localStorage is used instead.
const CHUNK = 3000;
const MAX_CHUNKS = 10;
const MAX_AGE = 400 * 24 * 60 * 60; // the longest browsers allow; renewed at every login refresh

const attrs = (maxAge: number) =>
  `; path=/; max-age=${maxAge}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;

const encode = (s: string) => {
  let bin = "";
  new TextEncoder().encode(s).forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const decode = (s: string) =>
  new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));

const allCookies = () => {
  const m = new Map<string, string>();
  document.cookie.split("; ").forEach((c) => { const i = c.indexOf("="); if (i > 0) m.set(c.slice(0, i), c.slice(i + 1)); });
  return m;
};

const readCookie = (key: string): string | null => {
  const jar = allCookies();
  const count = Number(jar.get(`${key}.n`));
  if (!count) return null;
  let out = "";
  for (let i = 0; i < count; i++) {
    const part = jar.get(`${key}.${i}`);
    if (part === undefined) return null; // incomplete: treat as not signed in
    out += part;
  }
  try { return decode(out); } catch { return null; }
};

const dropCookie = (key: string, from = 0) => {
  const jar = allCookies();
  for (let i = from; i < MAX_CHUNKS; i++) if (jar.has(`${key}.${i}`)) document.cookie = `${key}.${i}=${attrs(0)}`;
  if (from === 0 && jar.has(`${key}.n`)) document.cookie = `${key}.n=${attrs(0)}`;
};

const local = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } },
  drop: (k: string) => { try { localStorage.removeItem(k); } catch { /* storage blocked */ } },
};

export const cookieStorage = {
  getItem(key: string): string | null {
    const saved = readCookie(key);
    if (saved !== null) return saved;
    const old = local.get(key);
    if (old !== null) cookieStorage.setItem(key, old); // saved by an older version: move it
    return old;
  },
  setItem(key: string, value: string) {
    const data = encode(value);
    const count = Math.ceil(data.length / CHUNK);
    if (count <= MAX_CHUNKS) {
      for (let i = 0; i < count; i++) document.cookie = `${key}.${i}=${data.slice(i * CHUNK, (i + 1) * CHUNK)}${attrs(MAX_AGE)}`;
      document.cookie = `${key}.n=${count}${attrs(MAX_AGE)}`;
      dropCookie(key, count); // left over from a longer login
      if (readCookie(key) === value) { local.drop(key); return; }
    }
    dropCookie(key);
    local.set(key, value);
  },
  removeItem(key: string) {
    dropCookie(key);
    local.drop(key);
  },
};

/** Sign out: forget every saved login (sb-<project>-auth-token…) on this device */
export const clearSavedLogin = () => {
  const keys = new Set<string>();
  allCookies().forEach((_, name) => { if (/^sb-.*-auth-token/.test(name)) keys.add(name.replace(/\.(\d+|n)$/, "")); });
  try { Object.keys(localStorage).forEach((k) => { if (/^sb-.*-auth-token/.test(k)) keys.add(k); }); } catch { /* storage blocked */ }
  keys.forEach((k) => cookieStorage.removeItem(k));
};