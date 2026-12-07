import {
  FieldErrors,
  FieldHint,
  FormField,
  controlClasses,
  useFieldIds,
  type FieldError,
} from "./form-field";
import { ChevronDownIcon } from "./icons";

import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

import { cn } from "@/lib/cn";

interface FieldBaseProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: FieldError;
  /** Class for the wrapper (label + control + messages). */
  className?: string;
}

export interface InputProps
  extends FieldBaseProps, Omit<InputHTMLAttributes<HTMLInputElement>, "className"> {
  inputClassName?: string;
}

export function Input({
  id,
  label,
  hint,
  error,
  required,
  className,
  inputClassName,
  ...props
}: InputProps) {
  return (
    <FormField
      id={id}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={className}
    >
      {(control) => (
        <input {...props} {...control} className={cn(controlClasses, inputClassName)} />
      )}
    </FormField>
  );
}

export interface TextareaProps
  extends FieldBaseProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> {
  textareaClassName?: string;
}

export function Textarea({
  id,
  label,
  hint,
  error,
  required,
  className,
  textareaClassName,
  rows = 4,
  ...props
}: TextareaProps) {
  return (
    <FormField
      id={id}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={className}
    >
      {(control) => (
        <textarea
          {...props}
          {...control}
          rows={rows}
          className={cn(controlClasses, textareaClassName)}
        />
      )}
    </FormField>
  );
}

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps
  extends FieldBaseProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, "className" | "children"> {
  options: readonly SelectOption[];
  /** Adds a first, empty option (e.g. "Choose a campus"). */
  placeholder?: string;
}

/** Native <select>: keyboard, screen-reader and mobile pickers work without extra code. */
export function Select({
  id,
  label,
  hint,
  error,
  required,
  className,
  options,
  placeholder,
  ...props
}: SelectProps) {
  return (
    <FormField
      id={id}
      label={label}
      hint={hint}
      error={error}
      required={required}
      className={className}
    >
      {(control) => (
        <div className="relative">
          <select {...props} {...control} className={cn(controlClasses, "appearance-none pr-9")}>
            {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
            {options.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-text-muted" />
        </div>
      )}
    </FormField>
  );
}

const choiceClasses = cn(
  "mt-0.5 size-4 shrink-0 accent-[var(--primary-solid)] disabled:cursor-not-allowed",
  "aria-invalid:outline-2 aria-invalid:outline-offset-1 aria-invalid:outline-danger-border",
);

export interface CheckboxProps
  extends FieldBaseProps, Omit<InputHTMLAttributes<HTMLInputElement>, "className" | "type"> {}

/** Control first, label beside it, hint and error below (both linked via aria-describedby). */
export function Checkbox({ id, label, hint, error, required, className, ...props }: CheckboxProps) {
  const ids = useFieldIds({ id, hint, error });
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <div className="flex items-start gap-2">
        <input
          {...props}
          type="checkbox"
          id={ids.id}
          required={required}
          aria-describedby={ids.describedBy}
          aria-invalid={ids.errorId ? true : undefined}
          className={choiceClasses}
        />
        <label htmlFor={ids.id} className="text-sm text-foreground">
          {label}
          {required ? <span className="ml-1 text-text-muted">(required)</span> : null}
        </label>
      </div>
      <div className="flex flex-col gap-1 pl-6">
        <FieldHint id={ids.hintId}>{hint}</FieldHint>
        <FieldErrors id={ids.errorId} errors={ids.errors} />
      </div>
    </div>
  );
}

export interface RadioOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps extends FieldBaseProps {
  id?: string;
  name: string;
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}

/**
 * Native radios in a fieldset with a visible legend. Arrow keys move the selection (browser
 * behaviour); the group's hint and error are linked to the fieldset and to every radio.
 */
export function RadioGroup({
  id,
  name,
  label,
  hint,
  error,
  required,
  disabled,
  options,
  value,
  defaultValue,
  onValueChange,
  className,
}: RadioGroupProps) {
  const ids = useFieldIds({ id, hint, error });
  return (
    <fieldset
      id={ids.id}
      aria-describedby={ids.describedBy}
      disabled={disabled}
      className={cn("flex flex-col gap-2", className)}
    >
      <legend className="mb-1 text-sm font-medium text-foreground">
        {label}
        {required ? <span className="ml-1 font-normal text-text-muted">(required)</span> : null}
      </legend>
      {options.map((option, index) => {
        const optionId = `${ids.id}-${index}`;
        const optionHintId = option.hint ? `${optionId}-hint` : undefined;
        const describedBy = [optionHintId, ids.describedBy].filter(Boolean).join(" ") || undefined;
        return (
          <div key={option.value} className="flex items-start gap-2">
            <input
              type="radio"
              id={optionId}
              name={name}
              value={option.value}
              required={required}
              disabled={option.disabled}
              {...(value !== undefined
                ? { checked: value === option.value, onChange: () => onValueChange?.(option.value) }
                : {
                    defaultChecked: defaultValue === option.value,
                    onChange: () => onValueChange?.(option.value),
                  })}
              aria-describedby={describedBy}
              className={choiceClasses}
            />
            <div className="flex flex-col">
              <label htmlFor={optionId} className="text-sm text-foreground">
                {option.label}
              </label>
              {optionHintId ? (
                <p id={optionHintId} className="text-sm text-text-muted">
                  {option.hint}
                </p>
              ) : null}
            </div>
          </div>
        );
      })}
      <FieldHint id={ids.hintId}>{hint}</FieldHint>
      <FieldErrors id={ids.errorId} errors={ids.errors} />
    </fieldset>
  );
}
