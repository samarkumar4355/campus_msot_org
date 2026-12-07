import Link from "next/link";
import { notFound } from "next/navigation";

import {
  canDeleteBlogPost,
  canEditBlogPost,
  getBlogPostBySlug,
} from "@campus-msot/core/blogs";

import type { Metadata } from "next";

import { BlogDeleteButton } from "@/components/blogs/blog-delete-button";
import { buttonClasses } from "@/components/ui/button-styles";
import { StatusChip } from "@/components/ui/status-chip";
import { getServerViewer } from "@/lib/zone-guards";

export const dynamic = "force-dynamic";

interface Props {
  readonly params: Promise<{ slug: string }>;
}

function formatPublishDate(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(date);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = await getBlogPostBySlug(slug);
  if (!post) {
    return { title: "Blog post not found" };
  }
  return {
    title: post.title,
    description: post.excerpt,
  };
}

export default async function PublicBlogDetailPage({ params }: Props) {
  const viewer = await getServerViewer();
  const { slug } = await params;
  const post = await getBlogPostBySlug(slug);
  if (!post) {
    notFound();
  }

  const canEdit = canEditBlogPost(viewer, post.authorId);
  const canDelete = canDeleteBlogPost(viewer);

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/blogs" className="text-sm text-accent-text underline">
          ← Back to Blogs
        </Link>

        {canEdit || canDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            {canEdit ? (
              <Link
                href={`/blogs/${encodeURIComponent(post.slug)}/edit`}
                className={buttonClasses("secondary", "sm")}
              >
                Edit Post
              </Link>
            ) : null}
            {canDelete ? <BlogDeleteButton postId={post.id} /> : null}
          </div>
        ) : null}
      </div>

      <header className="space-y-4 border-b border-border-subtle pb-6">
        <div className="flex flex-wrap items-center gap-2 text-sm text-text-muted">
          <span className="font-medium text-foreground">{post.author.name}</span>
          {post.author.isVerified ? (
            <StatusChip tone="success" size="sm">
              Verified
            </StatusChip>
          ) : null}
          <span aria-hidden="true">·</span>
          <time dateTime={post.createdAt.toISOString()}>{formatPublishDate(post.createdAt)}</time>
        </div>

        <h1 className="text-3xl font-semibold tracking-tight">{post.title}</h1>
        <p className="text-base text-text-muted">{post.excerpt}</p>

        {post.tags.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <StatusChip key={tag} tone="neutral" size="sm">
                {tag}
              </StatusChip>
            ))}
          </div>
        ) : null}
      </header>

      {post.coverImage ? (
        <div className="overflow-hidden rounded-card border border-border-subtle bg-card-bg">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={post.coverImage}
            alt={post.title}
            className="max-h-96 w-full object-cover"
          />
        </div>
      ) : null}

      <div className="rounded-card border border-border-subtle bg-card-bg p-6">
        <div className="space-y-4 whitespace-pre-wrap text-base leading-relaxed text-foreground">
          {post.content}
        </div>
      </div>
    </article>
  );
}
