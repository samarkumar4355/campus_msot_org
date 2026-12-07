import Link from "next/link";
import { redirect } from "next/navigation";

import { canCreateBlogPost } from "@campus-msot/core/blogs";

import type { Metadata } from "next";

import { BlogEditor } from "@/components/blogs/blog-editor";
import { getServerViewer } from "@/lib/zone-guards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Write a Blog",
  robots: { index: false, follow: false },
};

export default async function NewBlogPostPage() {
  const viewer = await getServerViewer();
  if (!canCreateBlogPost(viewer)) {
    redirect("/blogs");
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <div className="space-y-2">
        <Link href="/blogs" className="text-sm text-accent-text underline">
          ← Back to Blogs
        </Link>
        <h1 className="text-3xl font-semibold">Write a Blog</h1>
        <p className="text-sm text-text-muted">
          Share an article, project walkthrough, or campus story with the community.
        </p>
      </div>

      <BlogEditor mode="create" />
    </div>
  );
}
