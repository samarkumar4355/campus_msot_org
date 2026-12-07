import Link from "next/link";
import { notFound } from "next/navigation";

import { BLOG_SLUG_PATTERN, getPublicBlog } from "@campus-msot/core/community";

import type { Metadata } from "next";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const dynamic = "force-dynamic";

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });

interface Props {
  readonly params: Promise<{ slug: string }>;
}

async function load(slug: string) {
  return BLOG_SLUG_PATTERN.test(slug) ? getPublicBlog(slug) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = await load((await params).slug);
  return post
    ? { title: post.title, description: post.summary ?? `A post from ${post.campusName}.` }
    : { title: "Blog post not found" };
}

export default async function CampusBlogPostPage({ params }: Props) {
  await enforceSuperAdminMfaSetup();
  const post = await load((await params).slug);
  if (!post) notFound();
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6 py-6">
      <Link className="text-accent-text underline" href="/campus-blogs">
        All president posts
      </Link>
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold [overflow-wrap:anywhere]">{post.title}</h1>
        <p className="text-sm text-text-muted">
          {post.campusName} · {post.authorName} ·{" "}
          <time dateTime={post.publishedAt.toISOString()}>{DATE.format(post.publishedAt)}</time>
        </p>
      </header>
      <div className="flex flex-col gap-4">
        {post.bodyMd
          .split(/\n\s*\n/)
          .filter((paragraph) => paragraph.trim().length > 0)
          .map((paragraph, index) => (
            <p key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {paragraph.trim()}
            </p>
          ))}
      </div>
    </article>
  );
}
