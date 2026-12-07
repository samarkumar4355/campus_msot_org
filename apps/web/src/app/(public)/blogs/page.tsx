import Link from "next/link";

import { canCreateBlogPost, listBlogPosts } from "@campus-msot/core/blogs";

import type { Metadata } from "next";

import { BlogFeedClient } from "@/components/blogs/blog-feed-client";
import { getServerViewer } from "@/lib/zone-guards";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Blogs",
  description: "Articles, engineering notes, and stories from Mirai School of Technology.",
};

export default async function PublicBlogsPage() {
  const viewer = await getServerViewer();
  const posts = await listBlogPosts();
  const canCreate = canCreateBlogPost(viewer);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-8 py-6">
      <header className="space-y-2">
        <p className="text-sm font-medium tracking-wide text-accent-text uppercase">
          Mirai School of Technology
        </p>
        <h1 className="text-3xl font-semibold">Campus Blogs</h1>
        <p className="max-w-prose text-sm text-text-muted">
          Stories, technical write-ups, and learnings shared by verified students and mentors.{" "}
          <Link className="text-accent-text underline" href="/campus-blogs">
            View campus president blogs
          </Link>
          .
        </p>
      </header>

      <BlogFeedClient posts={posts} canCreate={canCreate} />
    </div>
  );
}
