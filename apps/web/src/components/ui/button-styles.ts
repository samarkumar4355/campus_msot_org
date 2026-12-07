import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-primary-solid text-on-primary hover:bg-primary-solid-hover",
  secondary: "border border-border-strong bg-surface text-foreground hover:bg-surface-sunken",
  ghost: "text-foreground hover:bg-surface-sunken",
  danger: "bg-danger-solid text-on-danger hover:brightness-90",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-sm",
  md: "h-10 gap-2 px-4 text-sm",
};

/** Shared class string so links styled as buttons (e.g. EmptyState actions) match exactly. */
export function buttonClasses(
  variant: ButtonVariant = "primary",
  size: ButtonSize = "md",
  className?: string,
): string {
  return cn(
    "inline-flex items-center justify-center rounded-control font-medium whitespace-nowrap",
    "disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-progress",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}
