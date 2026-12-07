import Link from "next/link";

import type { ProductCard, ProductDetail } from "@campus-msot/core/products";

import { ProductImage } from "@/components/products/product-image";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import {
  CATEGORY_LABELS,
  CATEGORY_OPTIONS,
  STAGE_LABELS,
  STAGE_OPTIONS,
} from "@/lib/product-labels";

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
const pill = "rounded-full border border-border-subtle px-2 py-0.5 text-xs text-text-muted";

function Logo({ name, url, size }: { name: string; url?: string; size: "sm" | "lg" }) {
  const box = size === "lg" ? "size-20 text-2xl" : "size-12 text-lg";
  if (!url)
    return (
      <div
        aria-hidden="true"
        className={`${box} flex shrink-0 items-center justify-center rounded-card bg-surface-sunken font-semibold text-text-muted`}
      >
        {name.slice(0, 1).toUpperCase()}
      </div>
    );
  return (
    <ProductImage
      src={url}
      alt={`${name} logo`}
      className={`${box} rounded-card object-cover`}
      placeholderClassName={box}
    />
  );
}

export interface ProductFilterValues {
  readonly q?: string;
  readonly campus?: string;
  readonly category?: string;
  readonly stage?: string;
  readonly tag?: string;
  readonly sort?: string;
}

const SORT_OPTIONS = [
  { value: "newest", label: "Newest" },
  { value: "top", label: "Top voted" },
  { value: "reviewed", label: "Most reviewed" },
];

/** "▲ 12 · ★ 4.5 (8 reviews)" */
export function ProductStats({
  product,
}: {
  readonly product: Pick<ProductCard, "score" | "reviewCount" | "averageRating">;
}) {
  return (
    <p className="text-sm text-text-muted tabular-nums">
      <span aria-label={`Score ${product.score}`}>▲ {product.score}</span>
      {" · "}
      {product.reviewCount
        ? `★ ${product.averageRating ?? "-"} (${product.reviewCount} ${product.reviewCount === 1 ? "review" : "reviews"})`
        : "No reviews yet"}
    </p>
  );
}

/** Search and filters as a plain GET form, so results are shareable links. */
export function ProductFilterForm({
  action,
  values,
  campuses,
  extra,
}: {
  readonly action: string;
  readonly values: ProductFilterValues;
  readonly campuses: readonly { readonly id: string; readonly name: string }[];
  readonly extra?: React.ReactNode;
}) {
  const control =
    "rounded-control border border-border-subtle bg-card-bg px-3 py-2 text-sm text-foreground";
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" role="search">
      <label className="flex flex-col gap-1 text-sm">
        Search
        <input name="q" defaultValue={values.q} placeholder="Name or tagline" className={control} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Campus
        <select name="campus" defaultValue={values.campus ?? ""} className={control}>
          <option value="">All campuses</option>
          {campuses.map((campus) => (
            <option key={campus.id} value={campus.id}>
              {campus.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Category
        <select name="category" defaultValue={values.category ?? ""} className={control}>
          <option value="">All categories</option>
          {CATEGORY_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Stage
        <select name="stage" defaultValue={values.stage ?? ""} className={control}>
          <option value="">All stages</option>
          {STAGE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Tech tag
        <input name="tag" defaultValue={values.tag} placeholder="e.g. React" className={control} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Sort
        <select name="sort" defaultValue={values.sort ?? "newest"} className={control}>
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {extra}
      <button
        type="submit"
        className="rounded-control bg-primary-solid px-4 py-2 text-sm text-on-primary hover:bg-primary-solid-hover"
      >
        Apply
      </button>
    </form>
  );
}

export function ProductGrid({
  products,
  imageUrls,
  hrefFor,
}: {
  readonly products: readonly ProductCard[];
  readonly imageUrls: ReadonlyMap<string, string>;
  readonly hrefFor: (product: ProductCard) => string;
}) {
  if (products.length === 0) return <p className="text-text-muted">No products found.</p>;
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <li
          key={product.id}
          className="flex min-w-0 flex-col gap-3 rounded-card border border-border-subtle bg-card-bg p-4"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Logo
              name={product.name}
              url={product.logoPath ? imageUrls.get(product.logoPath) : undefined}
              size="sm"
            />
            <div className="min-w-0">
              <p className="font-semibold text-balance [overflow-wrap:anywhere]">
                <Link className="underline" href={hrefFor(product)}>
                  {product.name}
                </Link>
              </p>
              <p className="text-sm text-text-muted [overflow-wrap:anywhere]">{product.tagline}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={pill}>{CATEGORY_LABELS[product.category]}</span>
            <span className={pill}>{STAGE_LABELS[product.stage]}</span>
            {product.status === "hidden" ? <span className={pill}>Hidden</span> : null}
          </div>
          <ProductStats product={product} />
          <p className="mt-auto text-xs text-text-muted">
            {product.ownerName} · {product.campusName}
          </p>
        </li>
      ))}
    </ul>
  );
}

export function ProductDetailView({
  product,
  imageUrls,
  profileHref,
}: {
  readonly product: ProductDetail;
  readonly imageUrls: ReadonlyMap<string, string>;
  /** Link to a student's profile; omitted where the zone has no profile page. */
  readonly profileHref?: (slug: string) => string;
}) {
  const person = (name: string, slug: string | null) =>
    profileHref && slug ? (
      <Link className="underline" href={profileHref(slug)}>
        {name}
      </Link>
    ) : (
      name
    );
  const links = [
    { label: "Try it", href: product.liveUrl },
    { label: "Code", href: product.repoUrl },
    { label: "Demo video", href: product.demoUrl },
  ].filter((link): link is { label: string; href: string } => Boolean(link.href));
  return (
    <article className="flex min-w-0 flex-col gap-6">
      <header className="flex min-w-0 items-start gap-4">
        <Logo
          name={product.name}
          url={product.logoPath ? imageUrls.get(product.logoPath) : undefined}
          size="lg"
        />
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-balance [overflow-wrap:anywhere]">
            {product.name}
          </h1>
          <p className="text-text-muted [overflow-wrap:anywhere]">{product.tagline}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <span className={pill}>{CATEGORY_LABELS[product.category]}</span>
            <span className={pill}>{STAGE_LABELS[product.stage]}</span>
            {product.status === "hidden" ? <span className={pill}>Hidden</span> : null}
          </div>
        </div>
      </header>
      {links.length ? (
        <div className="flex flex-wrap gap-4">
          {links.map((link) => (
            <SafeExternalLink key={link.label} href={link.href}>
              {link.label}
            </SafeExternalLink>
          ))}
        </div>
      ) : null}
      {product.screenshots.length ? (
        <section aria-label="Screenshots" className="flex gap-3 overflow-x-auto pb-2">
          {product.screenshots.map((shot) => {
            const url = imageUrls.get(shot.path);
            return url ? (
              <ProductImage
                key={shot.id}
                src={url}
                alt={`${product.name} screenshot ${shot.position + 1}`}
                className="h-56 rounded-card border border-border-subtle object-contain"
                placeholderClassName="h-56 w-80"
              />
            ) : null;
          })}
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">About</h2>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{product.description}</p>
      </section>
      {product.techTags.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-xl font-semibold">Built with</h2>
          <div className="flex flex-wrap gap-2">
            {product.techTags.map((tag) => (
              <span key={tag} className={pill}>
                {tag}
              </span>
            ))}
          </div>
        </section>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="text-xl font-semibold">Team</h2>
        <ul className="flex flex-col gap-1">
          <li>
            {person(product.ownerName, product.ownerSlug)} · Owner · {product.campusName}
          </li>
          {product.members.map((member) => (
            <li key={member.studentId}>
              {person(member.name, member.profileSlug)} · {member.role}
            </li>
          ))}
        </ul>
      </section>
      <p className="text-sm text-text-muted">Added {DATE.format(product.createdAt)}</p>
    </article>
  );
}
