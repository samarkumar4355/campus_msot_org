import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { NotFoundError, scopeFor } from "@campus-msot/core/authz";
import { getCampusBlog } from "@campus-msot/core/community";

import { BlogForm, DeleteBlogForm } from "@/components/community/community-forms";
import { checkAdminZoneAccess } from "@/lib/zone-guards";

export const metadata = { title: "Edit post · Campus Admin" };

interface Props {
  readonly params: Promise<{ id: string }>;
}
export default async function EditBlogPage({ params }: Props) {
  const access = await checkAdminZoneAccess();
  if (!access.allowed) return null;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const post = await getCampusBlog(await scopeFor(access.data.viewer, "blogs", "read"), id).catch(
    (error: unknown) => {
      if (error instanceof NotFoundError) notFound();
      throw error;
    },
  );
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Link className="text-accent-text underline" href="/admin/blogs">
        Back to blogs
      </Link>
      <h1 className="text-2xl font-semibold">Edit post</h1>
      <p>
        <Link className="underline" href={`/campus-blogs/${post.slug}`}>
          View the public post
        </Link>
      </p>
      <BlogForm post={post} />
      <section className="rounded-card border border-danger-border p-4">
        <h2 className="mb-2 font-semibold">Delete</h2>
        <p className="mb-3 text-sm">The post is removed from /campus-blogs straight away.</p>
        <DeleteBlogForm id={post.id} />
      </section>
    </div>
  );
}
