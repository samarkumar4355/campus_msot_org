import { handleCreateBlog, handleListBlogs } from "@/lib/api-blogs";

export function GET() {
  return handleListBlogs();
}

export function POST(request: Request) {
  return handleCreateBlog(request);
}
