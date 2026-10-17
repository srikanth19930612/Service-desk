// Redirect targets that come from the browser (e.g. ?next= after sign-in) must stay on this site.

/**
 * Returns the path, query and hash of `target` when it resolves to this site, otherwise null.
 * Resolving against a fixed base catches the tricks a prefix check misses: "//evil.example",
 * "/\evil.example", tabs or newlines inside the scheme, and encoded variants.
 */
export function safeLocalPath(target: string | null | undefined): string | null {
  if (!target || target.length > 2000 || !target.startsWith("/")) return null;
  const base = "http://local.invalid";
  let url: URL;
  try {
    url = new URL(target, base);
  } catch {
    return null;
  }
  if (url.origin !== base) return null;
  // Backslashes are read as slashes by browsers; refuse them even in the path.
  let decoded: string;
  try {
    decoded = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (decoded.includes("\\") || /\p{Cc}/u.test(decoded)) return null;
  const path = `${url.pathname}${url.search}${url.hash}`;
  return path.startsWith("//") ? null : path;
}
