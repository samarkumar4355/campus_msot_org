import Link from "next/link";

import { listPublicBlogs } from "@campus-msot/core/community";

import type { Metadata } from "next";

import { enforceSuperAdminMfaSetup } from "@/lib/auth";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "President Blogs",
  description: "Posts from the Tech Club presidents of every Mirai campus.",
};

const DATE = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

export default async function CampusBlogsPage() {
  await enforceSuperAdminMfaSetup();
  const posts = await listPublicBlogs();
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 py-6">
      <header className="space-y-2">
        <p className="text-sm font-medium tracking-wide text-accent-text uppercase">
          Mirai School of Technology
        </p>
        <h1 className="text-3xl font-semibold">President Blogs</h1>
        <p className="max-w-prose text-sm text-text-muted">
          Written by the Tech Club president of each campus.{" "}
          <Link className="text-accent-text underline" href="/blogs">
            View community blogs
          </Link>
          .
        </p>
      </header>
      {posts.length ? (
        <ul className="flex flex-col gap-4">
          {posts.map((post) => (
            <li key={post.slug} className="rounded-card border border-border-subtle bg-card-bg p-5">
              <h2 className="text-xl font-semibold [overflow-wrap:anywhere]">
                <Link className="underline" href={`/campus-blogs/${post.slug}`}>
                  {post.title}
                </Link>
              </h2>
              <p className="text-sm text-text-muted">
                {post.campusName} · {post.authorName} ·{" "}
                <time dateTime={post.publishedAt.toISOString()}>
                  {DATE.format(post.publishedAt)}
                </time>
              </p>
              {post.summary ? (
                <p className="mt-2 [overflow-wrap:anywhere]">{post.summary}</p>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>No posts yet.</p>
      )}
    </div>
  );
}
