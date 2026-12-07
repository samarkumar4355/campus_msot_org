"use client";

import * as ToastPrimitive from "@radix-ui/react-toast";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { XIcon } from "./icons";
import { STATUS_TONES, type StatusTone } from "./status-chip";

import { cn } from "@/lib/cn";

export type ToastTone = Extract<StatusTone, "success" | "warning" | "danger" | "info" | "neutral">;

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** ms; defaults to 6000. Errors default to staying until dismissed. */
  duration?: number;
}

interface ToastItem extends ToastInput {
  id: number;
  open: boolean;
}

const ToastContext = createContext<((toast: ToastInput) => void) | null>(null);

/** Returns `toast({ title, description, tone })`. Must be used inside <Toaster>. */
export function useToast(): (toast: ToastInput) => void {
  const push = useContext(ToastContext);
  if (!push) throw new Error("useToast must be used inside <Toaster>");
  return push;
}

/**
 * Provider plus viewport (Radix Toast). Toasts are announced politely (errors assertively), each
 * has an icon and text (not colour alone), a Close button, and the region is reachable with F8.
 */
export function Toaster({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const push = useCallback((input: ToastInput) => {
    setToasts((current) => [...current, { ...input, id: Date.now() + Math.random(), open: true }]);
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      <ToastPrimitive.Provider swipeDirection="right" label="Notifications">
        {children}
        {toasts.map((toast) => {
          const tone = toast.tone ?? "info";
          const { icon: Icon, classes } = STATUS_TONES[tone];
          const duration = toast.duration ?? (tone === "danger" ? Infinity : 6000);
          return (
            <ToastPrimitive.Root
              key={toast.id}
              open={toast.open}
              duration={duration}
              type={tone === "danger" ? "foreground" : "background"}
              onOpenChange={(open) => {
                setToasts((current) =>
                  open
                    ? current
                    : current.map((t) => (t.id === toast.id ? { ...t, open: false } : t)),
                );
                if (!open) {
                  window.setTimeout(() => {
                    setToasts((current) => current.filter((t) => t.id !== toast.id));
                  }, 200);
                }
              }}
              className={cn(
                "relative flex items-start gap-3 rounded-card border bg-surface-raised p-4 pr-10 shadow-overlay",
                classes.border,
              )}
            >
              <Icon className={cn("mt-0.5 size-5", classes.fg)} />
              <div className="flex flex-col gap-0.5">
                <ToastPrimitive.Title className="text-sm font-semibold text-foreground">
                  {toast.title}
                </ToastPrimitive.Title>
                {toast.description ? (
                  <ToastPrimitive.Description className="text-sm text-text-muted">
                    {toast.description}
                  </ToastPrimitive.Description>
                ) : null}
              </div>
              <ToastPrimitive.Close
                aria-label="Dismiss notification"
                className="absolute top-3 right-3 inline-flex size-7 items-center justify-center rounded-control text-text-muted hover:bg-surface-sunken hover:text-foreground"
              >
                <XIcon />
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport className="fixed right-0 bottom-0 z-[60] flex w-full max-w-sm flex-col gap-2 p-4 outline-none" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}
