import { useId, type ReactNode } from "react";

import { AlertTriangleIcon } from "./icons";

import { cn } from "@/lib/cn";

/** Props a control needs so its label, hint and error are announced together (plan.md §15.3). */
export interface FieldControlProps {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
  required?: boolean;
}

export type FieldError = string | readonly string[] | undefined;

export function errorList(error: FieldError): string[] {
  if (error === undefined) return [];
  return (typeof error === "string" ? [error] : [...error]).filter((e) => e.trim() !== "");
}

/** Generates the ids and describedby wiring shared by every field. */
export function useFieldIds(opts: { id?: string; hint?: ReactNode; error?: FieldError }) {
  const generated = useId();
  const id = opts.id ?? `field-${generated}`;
  const hintId = opts.hint ? `${id}-hint` : undefined;
  const errors = errorList(opts.error);
  const errorId = errors.length > 0 ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return { id, hintId, errorId, errors, describedBy };
}

export function FieldLabel({
  htmlFor,
  required,
  children,
  className,
}: {
  htmlFor: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label htmlFor={htmlFor} className={cn("text-sm font-medium text-foreground", className)}>
      {children}
      {required ? <span className="ml-1 font-normal text-text-muted">(required)</span> : null}
    </label>
  );
}

export function FieldHint({ id, children }: { id: string | undefined; children: ReactNode }) {
  if (!id || !children) return null;
  return (
    <p id={id} className="text-sm text-text-muted">
      {children}
    </p>
  );
}

export function FieldErrors({ id, errors }: { id: string | undefined; errors: string[] }) {
  if (!id || errors.length === 0) return null;
  return (
    <div id={id} className="flex flex-col gap-0.5 text-sm text-danger-fg">
      {errors.map((message) => (
        <p key={message} className="flex items-start gap-1.5">
          <AlertTriangleIcon className="mt-0.5" />
          <span>
            <span className="sr-only">Error:</span> {message}
          </span>
        </p>
      ))}
    </div>
  );
}

export interface FormFieldProps {
  id?: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: FieldError;
  required?: boolean;
  className?: string;
  /** Renders the control; spread the given props onto it. */
  children: (control: FieldControlProps) => ReactNode;
}

/**
 * Label above, control, hint, then errors. Use it directly for custom controls; Input, Textarea and
 * Select are built on it.
 */
export function FormField({
  id,
  label,
  hint,
  error,
  required,
  className,
  children,
}: FormFieldProps) {
  const ids = useFieldIds({ id, hint, error });
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <FieldLabel htmlFor={ids.id} required={required}>
        {label}
      </FieldLabel>
      {children({
        id: ids.id,
        ...(ids.describedBy ? { "aria-describedby": ids.describedBy } : {}),
        ...(ids.errorId ? { "aria-invalid": true as const } : {}),
        ...(required ? { required: true } : {}),
      })}
      <FieldHint id={ids.hintId}>{hint}</FieldHint>
      <FieldErrors id={ids.errorId} errors={ids.errors} />
    </div>
  );
}

/** Shared look for text-like controls. Invalid state adds a danger border, never colour alone. */
export const controlClasses = cn(
  "w-full rounded-control border border-border-strong bg-surface px-3 py-2 text-base text-foreground sm:text-sm",
  "placeholder:text-text-muted disabled:cursor-not-allowed disabled:opacity-60",
  "aria-invalid:border-2 aria-invalid:border-danger-border",
);
