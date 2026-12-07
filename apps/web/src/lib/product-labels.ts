import type { ProductCategory, ProductStage } from "@campus-msot/core/products";

// Display labels for product categories and stages (client-safe: no server imports).

export const CATEGORY_LABELS: Readonly<Record<ProductCategory, string>> = {
  edtech: "EdTech",
  devtools: "DevTools",
  ai_ml: "AI/ML",
  social: "Social",
  productivity: "Productivity",
  fintech: "FinTech",
  healthtech: "HealthTech",
  ecommerce: "E-commerce",
  gaming: "Gaming",
  other: "Other",
};

export const STAGE_LABELS: Readonly<Record<ProductStage, string>> = {
  idea: "Idea",
  building: "Building",
  beta: "Beta",
  launched: "Launched",
};

export const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABELS).map(([value, label]) => ({
  value,
  label,
}));
export const STAGE_OPTIONS = Object.entries(STAGE_LABELS).map(([value, label]) => ({
  value,
  label,
}));

export function isProductCategory(value: string | undefined): value is ProductCategory {
  return value !== undefined && Object.hasOwn(CATEGORY_LABELS, value);
}
export function isProductStage(value: string | undefined): value is ProductStage {
  return value !== undefined && Object.hasOwn(STAGE_LABELS, value);
}
