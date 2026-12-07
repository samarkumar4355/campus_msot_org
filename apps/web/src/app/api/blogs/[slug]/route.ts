import {
  handleDeleteBlogById,
  handleGetBlogBySlug,
  handleUpdateBlogById,
} from "@/lib/api-blogs";

interface RouteContext {
  readonly params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;
  return handleGetBlogBySlug(slug);
}

export async function PATCH(request: Request, context: RouteContext) {
  const { slug: id } = await context.params;
  return handleUpdateBlogById(request, id);
}

export async function DELETE(request: Request, context: RouteContext) {
  const { slug: id } = await context.params;
  return handleDeleteBlogById(request, id);
}
