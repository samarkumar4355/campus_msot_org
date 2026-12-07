"use client";

import { useLayoutEffect } from "react";

import { applyThemePreference, readThemePreference, subscribeToThemePreference } from "@/lib/theme";

/**
 * Mounted once in the root layout. Re-applies the preference after hydration (React can drop the
 * class the inline script set when it remounts <html> in development) and keeps it in sync when the
 * OS setting changes or another tab changes the preference. Renders nothing.
 */
export function ThemeSync() {
  useLayoutEffect(() => {
    const apply = () => {
      applyThemePreference(readThemePreference());
    };
    apply();
    return subscribeToThemePreference(apply);
  }, []);
  return null;
}
