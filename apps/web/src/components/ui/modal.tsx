"use client";

import * as Dialog from "@radix-ui/react-dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";

import { XIcon } from "./icons";

import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

/**
 * Modal and Drawer are Radix Dialogs: focus moves inside on open, is trapped while open, Escape
 * closes, and focus returns to the trigger on close (plan.md §15.3).
 */
interface DialogBaseProps {
  /** Controlled open state; omit for uncontrolled use with `trigger`. */
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** A single focusable element (rendered with asChild), e.g. <Button>Open</Button>. */
  trigger?: ReactNode;
  /** Required: every dialog has an accessible name. Use `hideTitle` to keep it screen-reader only. */
  title: ReactNode;
  hideTitle?: boolean;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

function Header({
  title,
  hideTitle,
  description,
}: Pick<DialogBaseProps, "title" | "hideTitle" | "description">) {
  const heading = (
    <Dialog.Title className="pr-8 text-xl font-semibold text-foreground">{title}</Dialog.Title>
  );
  return (
    <div className="flex flex-col gap-1">
      {hideTitle ? <VisuallyHidden.Root>{heading}</VisuallyHidden.Root> : heading}
      {description ? (
        <Dialog.Description className="text-sm text-text-muted">{description}</Dialog.Description>
      ) : null}
    </div>
  );
}

function CloseButton({ className }: { readonly className?: string }) {
  return (
    <Dialog.Close
      aria-label="Close"
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-surface-sunken hover:text-foreground",
        className ?? "absolute top-3 right-3",
      )}
    >
      <XIcon />
    </Dialog.Close>
  );
}

const overlayClasses = "fixed inset-0 z-40 bg-overlay";

const MODAL_SIZES = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl" } as const;

export interface ModalProps extends DialogBaseProps {
  size?: keyof typeof MODAL_SIZES;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function Modal({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  hideTitle,
  description,
  children,
  footer,
  size = "md",
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
}: ModalProps) {
  return (
    <Dialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClasses} />
        <Dialog.Content
          onOpenAutoFocus={onOpenAutoFocus}
          onCloseAutoFocus={onCloseAutoFocus}
          {...(description ? {} : { "aria-describedby": undefined })}
          className={cn(
            "fixed top-[50dvh] left-[50vw] z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-hidden",
            "rounded-card border border-border-subtle bg-surface-raised p-5 text-foreground shadow-overlay",
            MODAL_SIZES[size],
            className,
          )}
        >
          <div className="flex shrink-0 items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <Header title={title} hideTitle={hideTitle} description={description} />
            </div>
            <CloseButton className="static" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer ? (
            <div className="flex shrink-0 flex-wrap justify-end gap-2">{footer}</div>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const DRAWER_SIDES = {
  right: "inset-y-0 right-0 h-dvh w-[min(24rem,100vw)] border-l",
  left: "inset-y-0 left-0 h-dvh w-[min(20rem,100vw)] border-r",
  bottom: "inset-x-0 bottom-0 max-h-[85dvh] w-full rounded-t-card border-t",
} as const;

export interface DrawerProps extends DialogBaseProps {
  /** `bottom` is the mobile bottom sheet (plan.md §15.2); `left` suits navigation. */
  side?: keyof typeof DRAWER_SIDES;
}

export function Drawer({
  open,
  defaultOpen,
  onOpenChange,
  trigger,
  title,
  hideTitle,
  description,
  children,
  footer,
  side = "right",
  className,
}: DrawerProps) {
  return (
    <Dialog.Root open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
      {trigger ? <Dialog.Trigger asChild>{trigger}</Dialog.Trigger> : null}
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClasses} />
        <Dialog.Content
          {...(description ? {} : { "aria-describedby": undefined })}
          data-side={side}
          className={cn(
            "fixed z-50 flex flex-col gap-4 overflow-y-auto border-border-subtle bg-surface-raised p-5 text-foreground shadow-overlay",
            DRAWER_SIDES[side],
            className,
          )}
        >
          <Header title={title} hideTitle={hideTitle} description={description} />
          <div className="flex-1">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-2">{footer}</div> : null}
          <CloseButton />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Closes the surrounding Modal or Drawer; wrap a Button with it (asChild). */
export const DialogClose = Dialog.Close;
