import { randomBytes } from "node:crypto";

import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import { getDb, schema, type Executor } from "@campus-msot/db";

import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
  type Viewer,
} from "../authz";

export interface BlogAuthor {
  readonly id: string;
  readonly name: string;
  readonly avatar: string | null;
  readonly isVerified: boolean;
}

export interface BlogPostSummary {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly excerpt: string;
  readonly tags: readonly string[];
  readonly coverImage: string | null;
  readonly authorId: string;
  readonly author: BlogAuthor;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface BlogPostDetail extends BlogPostSummary {
  readonly content: string;
}

const tagSchema = z
  .string()
  .trim()
  .min(1, "Tag cannot be empty.")
  .max(40, "Tag must be 40 characters or fewer.");

const coverImageSchema = z
  .string()
  .trim()
  .url("Cover image must be a valid URL.")
  .refine(
    (value) => value.startsWith("https://") || value.startsWith("http://"),
    "Cover image URL must use http or https.",
  )
  .max(2048, "Cover image URL is too long.");

export const createBlogPostSchema = z.object({
  title: z.string().trim().min(1, "Title is required.").max(200, "Title max 200 characters."),
  excerpt: z
    .string()
    .trim()
    .min(1, "Excerpt is required.")
    .max(500, "Excerpt max 500 characters."),
  content: z.string().trim().min(1, "Content is required.").max(100_000, "Content is too long."),
  tags: z.array(tagSchema).max(10, "At most 10 tags are allowed.").default([]),
  coverImage: coverImageSchema.nullable().optional(),
});

export const updateBlogPostSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title is required.")
      .max(200, "Title max 200 characters.")
      .optional(),
    excerpt: z
      .string()
      .trim()
      .min(1, "Excerpt is required.")
      .max(500, "Excerpt max 500 characters.")
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, "Content is required.")
      .max(100_000, "Content is too long.")
      .optional(),
    tags: z.array(tagSchema).max(10, "At most 10 tags are allowed.").optional(),
    coverImage: coverImageSchema.nullable().optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.excerpt !== undefined ||
      value.content !== undefined ||
      value.tags !== undefined ||
      value.coverImage !== undefined,
    "At least one field must be provided to update.",
  );

export type CreateBlogPostInput = z.infer<typeof createBlogPostSchema>;
export type UpdateBlogPostInput = z.infer<typeof updateBlogPostSchema>;

export function isBlogAdmin(viewer: Viewer | null | undefined): boolean {
  if (!viewer || !viewer.authenticated) return false;
  return viewer.grants.some((g) => g.role === "super_admin" || g.role === "campus_admin");
}

export function canCreateBlogPost(viewer: Viewer | null | undefined): boolean {
  if (!viewer || !viewer.authenticated) return false;
  if (!viewer.emailVerified) return false;
  if (viewer.student && viewer.student.status !== "active") return false;
  return true;
}

export function canEditBlogPost(
  viewer: Viewer | null | undefined,
  authorId: string,
): boolean {
  return Boolean(viewer?.authenticated && viewer.userId === authorId);
}

export function canDeleteBlogPost(viewer: Viewer | null | undefined): boolean {
  return isBlogAdmin(viewer);
}

export function slugifyBlogTitle(title: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150)
    .replace(/-+$/g, "");
  return base.length >= 2 ? base : "blog-post";
}

async function generateUniqueSlug(db: Executor, title: string): Promise<string> {
  const base = slugifyBlogTitle(title);
  const [existingBase] = await db
    .select({ id: schema.blogPost.id })
    .from(schema.blogPost)
    .where(eq(schema.blogPost.slug, base))
    .limit(1);

  if (!existingBase) return base;

  for (let attempt = 2; attempt <= 20; attempt += 1) {
    const candidate = `${base.slice(0, 165)}-${attempt}`;
    const [found] = await db
      .select({ id: schema.blogPost.id })
      .from(schema.blogPost)
      .where(eq(schema.blogPost.slug, candidate))
      .limit(1);
    if (!found) return candidate;
  }

  return `${base.slice(0, 160)}-${randomBytes(4).toString("hex")}`;
}

function normalizeTags(tags: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const trimmed = tag.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export async function listBlogPosts(db: Executor = getDb()): Promise<BlogPostSummary[]> {
  const rows = await db
    .select({
      id: schema.blogPost.id,
      title: schema.blogPost.title,
      slug: schema.blogPost.slug,
      excerpt: schema.blogPost.excerpt,
      tags: schema.blogPost.tags,
      coverImage: schema.blogPost.coverImage,
      authorId: schema.blogPost.authorId,
      createdAt: schema.blogPost.createdAt,
      updatedAt: schema.blogPost.updatedAt,
      authorName: schema.user.name,
      authorAvatar: schema.user.image,
      authorIsVerified: schema.user.emailVerified,
    })
    .from(schema.blogPost)
    .innerJoin(schema.user, eq(schema.blogPost.authorId, schema.user.id))
    .orderBy(desc(schema.blogPost.createdAt));

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    tags: row.tags,
    coverImage: row.coverImage,
    authorId: row.authorId,
    author: {
      id: row.authorId,
      name: row.authorName,
      avatar: row.authorAvatar,
      isVerified: row.authorIsVerified,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

export async function getBlogPostBySlug(
  slug: string,
  db: Executor = getDb(),
): Promise<BlogPostDetail | null> {
  const [row] = await db
    .select({
      id: schema.blogPost.id,
      title: schema.blogPost.title,
      slug: schema.blogPost.slug,
      excerpt: schema.blogPost.excerpt,
      content: schema.blogPost.content,
      tags: schema.blogPost.tags,
      coverImage: schema.blogPost.coverImage,
      authorId: schema.blogPost.authorId,
      createdAt: schema.blogPost.createdAt,
      updatedAt: schema.blogPost.updatedAt,
      authorName: schema.user.name,
      authorAvatar: schema.user.image,
      authorIsVerified: schema.user.emailVerified,
    })
    .from(schema.blogPost)
    .innerJoin(schema.user, eq(schema.blogPost.authorId, schema.user.id))
    .where(eq(schema.blogPost.slug, slug))
    .limit(1);

  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: row.content,
    tags: row.tags,
    coverImage: row.coverImage,
    authorId: row.authorId,
    author: {
      id: row.authorId,
      name: row.authorName,
      avatar: row.authorAvatar,
      isVerified: row.authorIsVerified,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getBlogPostById(
  id: string,
  db: Executor = getDb(),
): Promise<BlogPostDetail | null> {
  const [row] = await db
    .select({
      id: schema.blogPost.id,
      title: schema.blogPost.title,
      slug: schema.blogPost.slug,
      excerpt: schema.blogPost.excerpt,
      content: schema.blogPost.content,
      tags: schema.blogPost.tags,
      coverImage: schema.blogPost.coverImage,
      authorId: schema.blogPost.authorId,
      createdAt: schema.blogPost.createdAt,
      updatedAt: schema.blogPost.updatedAt,
      authorName: schema.user.name,
      authorAvatar: schema.user.image,
      authorIsVerified: schema.user.emailVerified,
    })
    .from(schema.blogPost)
    .innerJoin(schema.user, eq(schema.blogPost.authorId, schema.user.id))
    .where(eq(schema.blogPost.id, id))
    .limit(1);

  if (!row) return null;

  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: row.content,
    tags: row.tags,
    coverImage: row.coverImage,
    authorId: row.authorId,
    author: {
      id: row.authorId,
      name: row.authorName,
      avatar: row.authorAvatar,
      isVerified: row.authorIsVerified,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function createBlogPost(
  viewer: Viewer,
  rawInput: unknown,
  db: Executor = getDb(),
): Promise<BlogPostDetail> {
  if (!viewer.authenticated) {
    throw new UnauthenticatedError("Authentication is required to create a blog post.");
  }
  if (!viewer.emailVerified) {
    throw new ForbiddenError("Only verified users can publish blog posts.", "email_unverified");
  }
  if (viewer.student && viewer.student.status !== "active") {
    throw new ForbiddenError("Active student status is required to publish blog posts.", "student_inactive");
  }

  const parsed = createBlogPostSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid blog post input.");
  }

  const slug = await generateUniqueSlug(db, parsed.data.title);
  const tags = normalizeTags(parsed.data.tags);

  const [inserted] = await db
    .insert(schema.blogPost)
    .values({
      title: parsed.data.title,
      slug,
      excerpt: parsed.data.excerpt,
      content: parsed.data.content,
      tags,
      coverImage: parsed.data.coverImage ?? null,
      authorId: viewer.userId,
    })
    .returning();

  if (!inserted) {
    throw new Error("Failed to insert blog post.");
  }

  return {
    id: inserted.id,
    title: inserted.title,
    slug: inserted.slug,
    excerpt: inserted.excerpt,
    content: inserted.content,
    tags: inserted.tags,
    coverImage: inserted.coverImage,
    authorId: inserted.authorId,
    author: {
      id: viewer.userId,
      name: viewer.name,
      avatar: null,
      isVerified: viewer.emailVerified,
    },
    createdAt: inserted.createdAt,
    updatedAt: inserted.updatedAt,
  };
}

export async function updateBlogPost(
  viewer: Viewer,
  id: string,
  rawInput: unknown,
  db: Executor = getDb(),
): Promise<BlogPostDetail> {
  if (!viewer.authenticated) {
    throw new UnauthenticatedError("Authentication is required to edit a blog post.");
  }

  const [existing] = await db
    .select({
      id: schema.blogPost.id,
      authorId: schema.blogPost.authorId,
    })
    .from(schema.blogPost)
    .where(eq(schema.blogPost.id, id))
    .limit(1);

  if (!existing) {
    throw new NotFoundError("Blog post not found.");
  }

  if (existing.authorId !== viewer.userId) {
    throw new ForbiddenError(
      "Only the original author can edit this blog post.",
      "ownership_mismatch",
    );
  }

  const parsed = updateBlogPostSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? "Invalid blog post update.");
  }

  const patch: Partial<typeof schema.blogPost.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (parsed.data.title !== undefined) patch.title = parsed.data.title;
  if (parsed.data.excerpt !== undefined) patch.excerpt = parsed.data.excerpt;
  if (parsed.data.content !== undefined) patch.content = parsed.data.content;
  if (parsed.data.tags !== undefined) patch.tags = normalizeTags(parsed.data.tags);
  if (parsed.data.coverImage !== undefined) patch.coverImage = parsed.data.coverImage;

  const [updated] = await db
    .update(schema.blogPost)
    .set(patch)
    .where(eq(schema.blogPost.id, id))
    .returning();

  if (!updated) {
    throw new NotFoundError("Blog post not found.");
  }

  const detail = await getBlogPostById(updated.id, db);
  if (!detail) {
    throw new NotFoundError("Blog post not found.");
  }
  return detail;
}

export async function deleteBlogPost(
  viewer: Viewer,
  id: string,
  db: Executor = getDb(),
): Promise<{ readonly id: string }> {
  if (!viewer.authenticated) {
    throw new UnauthenticatedError("Authentication is required to delete a blog post.");
  }
  if (!isBlogAdmin(viewer)) {
    throw new ForbiddenError("Only administrators can delete blog posts.", "role_forbidden");
  }

  const [deleted] = await db
    .delete(schema.blogPost)
    .where(eq(schema.blogPost.id, id))
    .returning({ id: schema.blogPost.id });

  if (!deleted) {
    throw new NotFoundError("Blog post not found.");
  }

  return deleted;
}
