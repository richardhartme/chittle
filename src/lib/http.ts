/**
 * Verifies that a mutating JSON route handler was called with an `application/json` Content-Type,
 * returning HTTP 415 Unsupported Media Type otherwise. Provides defence-in-depth beyond SameSite=Lax cookies.
 */
export function requireJsonContentType(request: Request): Response | null {
  const contentType = request.headers.get("content-type") ?? "";
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return Response.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }
  return null;
}
