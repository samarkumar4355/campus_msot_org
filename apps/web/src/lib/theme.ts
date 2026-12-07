/**
 * Theme preference (plan.md §15.1): "system" by default, persisted in localStorage, applied as the
 * `dark` class plus `color-scheme` on <html>. The inline THEME_SCRIPT applies it before first paint
 * (Next 16 guide "Preventing flash before hydration"); ThemeSync and ThemeToggle keep it current.
 *
 * CSP note for Phase 5: THEME_SCRIPT is an inline script, so the Content-Security-Policy needs its
 * hash or a nonce.
 */

export const THEME_STORAGE_KEY = "theme";
export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];
export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function isThemePreference(value: unknown): value is ThemePreference {
  return typeof value === "string" && (THEME_PREFERENCES as readonly string[]).includes(value);
}

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === "system") return systemPrefersDark ? "dark" : "light";
  return preference;
}

/**
 * Runs synchronously in <head> before the body is parsed. Self-contained ES5 with no imports, so the
 * bundler cannot rewrite it. Storage can throw (blocked cookies, private mode): then "system" applies.
 */
export const THEME_SCRIPT = `(function(){var p="system";try{var s=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(s==="light"||s==="dark")p=s}catch(e){}var d=p==="dark"||(p==="system"&&window.matchMedia(${JSON.stringify(
  DARK_QUERY,
)}).matches);var r=document.documentElement;r.classList.toggle("dark",d);r.style.colorScheme=d?"dark":"light"})()`;

// ---------- Browser-only helpers (used by client components) ----------

const listeners = new Set<() => void>();

export function readThemePreference(): ThemePreference {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

export function systemPrefersDark(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const theme = resolveTheme(preference, systemPrefersDark());
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  return theme;
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Storage unavailable: the choice still applies to this page view.
  }
  applyThemePreference(preference);
  notifyThemeListeners();
}

export function notifyThemeListeners(): void {
  for (const listener of listeners) listener();
}

/** useSyncExternalStore subscription: local changes, other tabs (storage event) and OS changes. */
export function subscribeToThemePreference(listener: () => void): () => void {
  listeners.add(listener);
  const media = window.matchMedia(DARK_QUERY);
  window.addEventListener("storage", listener);
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    media.removeEventListener("change", listener);
  };
}

export { DARK_QUERY };
