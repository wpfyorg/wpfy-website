// Shared helpers: slugs, dates, escaping, row mapping, JSON responses.

export const SITE_ORIGIN = "https://wpfy.org";
export const SITE_NAME = "WPFY";
export const PAGE_SIZE = 10;
export const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MiB raw => ~1.37 MiB base64

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// Slugs that would collide with routes or existing static pages.
export const RESERVED_SLUGS = new Set([
  "admin", "api", "assets", "blog", "feed", "rss", "rss.xml", "sitemap.xml", "wp-sitemap.xml",
  "media", "install", "legal", "about-us", "contact", "robots.txt", "favicon.ico",
  "wp-admin", "wp-content", "wp-includes", "wp-json", "wp-login.php", "xmlrpc.php",
  "index.html", "404", "500", "preview", "search", "author", "category", "tag", "page",
]);

export function isValidSlug(slug) {
  return typeof slug === "string" && slug.length >= 1 && slug.length <= 120 && SLUG_RE.test(slug) && !RESERVED_SLUGS.has(slug);
}

export function slugify(input) {
  return String(input || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/g, "");
}

export function escapeHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Escape JSON for embedding inside a <script type="application/ld+json"> block.
export function jsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

// Accept ISO strings and datetime-local values; always store UTC ISO.
export function normalizeIsoDate(v, fallback = null) {
  if (v === null || v === undefined || v === "") return fallback;
  let s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) s += "T00:00:00Z";
  else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?$/.test(s)) s = s.replace(" ", "T") + "Z";
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return fallback;
  return d.toISOString();
}

export function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

export function formatDateShort(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(d);
}

export function toDatetimeLocal(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 16);
}

export function safeJsonParse(text, fallback) {
  try {
    const v = JSON.parse(text);
    return v === null || v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

export function rowToPost(row) {
  if (!row) return null;
  return {
    id: row.id,
    legacy_id: row.legacy_id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt || "",
    content_html: row.content_html || "",
    status: row.status,
    date: row.date,
    modified: row.modified || row.date,
    author: { id: row.author_id ?? null, name: row.author_name || "WPFY", slug: row.author_slug || "wpfy" },
    categories: safeJsonParse(row.categories_json, []),
    tags: safeJsonParse(row.tags_json, []),
    featured_image: safeJsonParse(row.featured_image_json, null),
    seo: safeJsonParse(row.seo_json, {}),
    source_url: row.source_url || "",
    original_permalink: row.original_permalink || "",
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extraHeaders },
  });
}

export function xmlEscape(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function stripTags(html) {
  return String(html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

export function truncate(s, n) {
  const str = String(s || "");
  if (str.length <= n) return str;
  return str.slice(0, Math.max(0, n - 1)).replace(/\s+\S*$/, "") + "…";
}

export function absoluteUrl(pathOrUrl) {
  if (!pathOrUrl) return "";
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return SITE_ORIGIN + (pathOrUrl.startsWith("/") ? pathOrUrl : "/" + pathOrUrl);
}
