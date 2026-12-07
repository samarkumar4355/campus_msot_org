"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";

import { CheckIcon } from "./icons";

import type { ComponentProps } from "react";

import { cn } from "@/lib/cn";

/**
 * Radix DropdownMenu with project styling. Keyboard: Enter/Space/ArrowDown open the menu, arrows
 * move, typeahead jumps, Escape closes and focus returns to the trigger.
 *
 *   <DropdownMenu>
 *     <DropdownMenuTrigger asChild><Button variant="secondary">Actions</Button></DropdownMenuTrigger>
 *     <DropdownMenuContent>
 *       <DropdownMenuItem onSelect={…}>Edit</DropdownMenuItem>
 *       <DropdownMenuSeparator />
 *       <DropdownMenuItem tone="danger" onSelect={…}>Deactivate</DropdownMenuItem>
 *     </DropdownMenuContent>
 *   </DropdownMenu>
 */
export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;

export function DropdownMenuContent({
  className,
  sideOffset = 4,
  align = "end",
  ...props
}: ComponentProps<typeof Menu.Content>) {
  return (
    <Menu.Portal>
      <Menu.Content
        sideOffset={sideOffset}
        align={align}
        className={cn(
          "z-50 min-w-44 rounded-control border border-border-subtle bg-surface-raised p-1 text-sm text-foreground shadow-overlay",
          className,
        )}
        {...props}
      />
    </Menu.Portal>
  );
}

export function DropdownMenuItem({
  className,
  tone = "default",
  ...props
}: ComponentProps<typeof Menu.Item> & { tone?: "default" | "danger" }) {
  return (
    <Menu.Item
      className={cn(
        "flex cursor-default items-center gap-2 rounded-[4px] px-2 py-1.5 outline-none select-none",
        "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        "data-[highlighted]:bg-surface-sunken data-[highlighted]:outline-2 data-[highlighted]:outline-focus-ring",
        tone === "danger" && "text-danger-fg",
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Menu.Label>) {
  return (
    <Menu.Label
      className={cn("px-2 py-1.5 text-xs font-medium text-text-muted", className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof Menu.Separator>) {
  return <Menu.Separator className={cn("my-1 h-px bg-border-subtle", className)} {...props} />;
}

/** A toggleable item (role="menuitemcheckbox"); the check icon plus aria-checked convey state. */
export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: ComponentProps<typeof Menu.CheckboxItem>) {
  return (
    <Menu.CheckboxItem
      className={cn(
        "flex cursor-default items-center gap-2 rounded-[4px] py-1.5 pr-2 pl-7 outline-none select-none relative",
        "data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
        "data-[highlighted]:bg-surface-sunken data-[highlighted]:outline-2 data-[highlighted]:outline-focus-ring",
        className,
      )}
      {...props}
    >
      <Menu.ItemIndicator className="absolute left-2 inline-flex">
        <CheckIcon />
      </Menu.ItemIndicator>
      {children}
    </Menu.CheckboxItem>
  );
}
