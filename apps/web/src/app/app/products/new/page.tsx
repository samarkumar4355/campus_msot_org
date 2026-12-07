import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getProjectPrefill } from "@campus-msot/core/products";

import type { Metadata } from "next";

import { ProductForm } from "@/components/products/product-forms";
import { PermissionDenied } from "@/components/ui/feedback";
import { Notice } from "@/components/ui/notice";
import { checkMemberZoneAccess } from "@/lib/zone-guards";

export const metadata: Metadata = { title: "Add product", robots: { index: false, follow: false } };

/** New product; `?fromProject=<id>` prefills it from one of the student's own projects. */
export default async function NewProductPage({
  searchParams,
}: {
  searchParams: Promise<{ fromProject?: string }>;
}) {
  const access = await checkMemberZoneAccess("/app/products/new");
  if (!access.allowed) return <PermissionDenied whoCanSee={access.whoCanSee} />;
  const fromProject = z.uuid().safeParse((await searchParams).fromProject);
  const prefill = fromProject.success
    ? await getProjectPrefill(
        await scopeFor(access.data.viewer, "profile", "write"),
        fromProject.data,
      ).catch((error: unknown) => {
        if (error instanceof NotFoundError) notFound();
        throw error;
      })
    : null;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Link className="text-accent-text underline" href="/app/products">
        Back to Products
      </Link>
      <header>
        <h1 className="text-2xl font-semibold">Add your product</h1>
        <p className="text-text-muted">
          It is visible to every signed-in member as soon as you publish. You can add a logo and
          screenshots on the next step.
        </p>
      </header>
      {prefill?.existingProductSlug ? (
        <Notice tone="info">
          This project is already a product.{" "}
          <Link className="underline" href={`/app/products/${prefill.existingProductSlug}`}>
            Open it
          </Link>
          .
        </Notice>
      ) : (
        <ProductForm
          zone="app"
          {...(prefill
            ? {
                sourceWorkItemId: prefill.workItemId,
                product: { ...prefill.fields, category: "", stage: "", members: "" },
              }
            : {})}
        />
      )}
    </div>
  );
}
