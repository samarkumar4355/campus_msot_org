import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/**
 * Joins class names (clsx) and lets later Tailwind utilities override earlier conflicting ones
 * (tailwind-merge), so components can accept a `className` that wins over their defaults.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
