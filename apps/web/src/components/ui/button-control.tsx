"use client";

import { buttonClasses, type ButtonVariant, type ButtonSize } from "./button-styles";
import { SpinnerIcon } from "./icons";

import type { ButtonHTMLAttributes, Ref } from "react";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and blocks clicks. The label stays visible and announced. */
  loading?: boolean;
  /** Optional text announced while loading, e.g. "Saving…". Defaults to the children. */
  loadingText?: string;
}

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  loadingText,
  disabled,
  type = "button",
  className,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      // A loading button stays focusable (aria-disabled) so focus is not lost mid-submit.
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      className={buttonClasses(variant, size, className)}
      onClick={(event) => {
        if (loading) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
      {...props}
    >
      {loading ? <SpinnerIcon /> : null}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}
