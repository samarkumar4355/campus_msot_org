import { NextResponse } from "next/server";

import { MfaRequiredError } from "@campus-msot/core/auth";
import {
  ForbiddenError,
  getViewer,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  createBlogPost,
  deleteBlogPost,
  getBlogPostBySlug,
  listBlogPosts,
  updateBlogPost,
} from "@campus-msot/core/blogs";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorResponse(error: unknown): Response {
  if (error instanceof UnauthenticatedError) {
    return NextResponse.json({ error: error.message }, { status: 401 });
  }
  if (error instanceof MfaRequiredError) {
    return NextResponse.json(
      { error: "Multi-factor authentication setup is required." },
      { status: 403 },
    );
  }
  if (error instanceof ForbiddenError) {
    return NextResponse.json({ error: error.message, reason: error.reason }, { status: 403 });
  }
  if (error instanceof NotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof ValidationError) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  throw error;
}

async function resolveViewer(request: Request): Promise<Viewer> {
  return getViewer({ headers: request.headers });
}

export async function handleListBlogs(): Promise<Response> {
  try {
    const posts = await listBlogPosts();
    return NextResponse.json({ posts });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleCreateBlog(request: Request): Promise<Response> {
  try {
    const viewer = await resolveViewer(request);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }
    const post = await createBlogPost(viewer, body);
    return NextResponse.json({ post }, { status: 201 });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleGetBlogBySlug(slug: string): Promise<Response> {
  try {
    const trimmed = slug.trim();
    if (!trimmed) {
      return NextResponse.json({ error: "Blog slug is required." }, { status: 400 });
    }
    const post = await getBlogPostBySlug(trimmed);
    if (!post) {
      return NextResponse.json({ error: "Blog post not found." }, { status: 404 });
    }
    return NextResponse.json({ post });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleUpdateBlogById(request: Request, id: string): Promise<Response> {
  try {
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid blog post ID." }, { status: 400 });
    }
    const viewer = await resolveViewer(request);
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON request body." }, { status: 400 });
    }
    const post = await updateBlogPost(viewer, id, body);
    return NextResponse.json({ post });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function handleDeleteBlogById(request: Request, id: string): Promise<Response> {
  try {
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: "Invalid blog post ID." }, { status: 400 });
    }
    const viewer = await resolveViewer(request);
    const deleted = await deleteBlogPost(viewer, id);
    return NextResponse.json({ deleted });
  } catch (error) {
    return errorResponse(error);
  }
}
