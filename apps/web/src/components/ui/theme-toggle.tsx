"use client";

import { useSyncExternalStore } from "react";

import { cn } from "@/lib/cn";
import {
  THEME_PREFERENCES,
  readThemePreference,
  setThemePreference,
  subscribeToThemePreference,
  type ThemePreference,
} from "@/lib/theme";

const LABELS: Record<ThemePreference, string> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

/** The server cannot know the stored preference; nothing is pressed until hydration. */
const getServerSnapshot = () => null;

/**
 * Theme switcher: three toggle buttons (System, Light, Dark) in a labelled group. The pressed state
 * is exposed with `aria-pressed`, so it never relies on colour alone.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const preference = useSyncExternalStore(
    subscribeToThemePreference,
    readThemePreference,
    getServerSnapshot,
  );

  return (
    <div
      role="group"
      aria-label="Colour theme"
      className={cn(
        "inline-flex rounded-control border border-border-strong bg-surface p-0.5 text-sm",
        className,
      )}
    >
      {THEME_PREFERENCES.map((option) => {
        const pressed = preference === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={pressed}
            onClick={() => {
              setThemePreference(option);
            }}
            className={cn(
              "rounded-[4px] px-2.5 py-1 font-medium text-text-muted hover:text-foreground",
              pressed && "bg-primary-solid text-on-primary hover:text-on-primary",
            )}
          >
            {LABELS[option]}
          </button>
        );
      })}
    </div>
  );
}
