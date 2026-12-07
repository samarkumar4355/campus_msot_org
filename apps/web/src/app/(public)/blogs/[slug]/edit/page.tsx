import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { canEditBlogPost, getBlogPostBySlug } from "@campus-msot/core/blogs";

import type { Metadata } from "next";

import { BlogEditor } from "@/components/blogs/blog-editor";
import { getServerViewer } from "@/lib/zone-guards";

export const dynamic = "force-dynamic";

interface Props {
  readonly params: Promise<{ slug: string }>;
}

export const metadata: Metadata = {
  title: "Edit Blog",
  robots: { index: false, follow: false },
};

export default async function EditBlogPostPage({ params }: Props) {
  const viewer = await getServerViewer();
  const { slug } = await params;
  const post = await getBlogPostBySlug(slug);
  if (!post) {
    notFound();
  }

  if (!canEditBlogPost(viewer, post.authorId)) {
    redirect(`/blogs/${encodeURIComponent(post.slug)}`);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <div className="space-y-2">
        <Link
          href={`/blogs/${encodeURIComponent(post.slug)}`}
          className="text-sm text-accent-text underline"
        >
          ← Back to Post
        </Link>
        <h1 className="text-3xl font-semibold">Edit Blog Post</h1>
      </div>

      <BlogEditor mode="edit" post={post} />
    </div>
  );
}
