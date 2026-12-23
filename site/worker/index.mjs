// WPFY public site + CMS Worker entrypoint (ES module, no runtime dependencies).
import { authorizeAdmin } from "./auth.js";
import { handleAdminApi } from "./admin-api.js";
import { ADMIN_HTML, ADMIN_CSS, ADMIN_JS } from "./admin-ui.js";
import { renderBlogList, renderPost, renderNotFound, postMetaDescription } from "./render.js";
import { buildRss, buildSitemap } from "./feeds.js";
import { PAGE_SIZE, SITE_ORIGIN, rowToPost, safeJsonParse, escapeHtml, jsonResponse } from "./util.js";
import { base64ToBytes } from "./validate.js";

const PUBLIC_CSP =
  "default-src 'self'; script-src 'self' 'sha256-/x7W7R75k8Roq0WaVRQX9blP4OufE5xbAdzklGxsgpw='; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
const ADMIN_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";

function secure(response, { admin = false, html = false } = {}) {
  const headers = new Headers(response.headers);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  if (admin) {
    headers.set("Cache-Control", "no-store");
    headers.set("X-Robots-Tag", "noindex, nofollow");
    headers.set("Content-Security-Policy", ADMIN_CSP);
  } else if (html) {
    headers.set("Content-Security-Policy", PUBLIC_CSP);
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function htmlResponse(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=0, must-revalidate", ...extra },
  });
}

function redirect(location, status = 301) {
  return new Response(null, { status, headers: { Location: location } });
}

function textResponse(body, status, contentType = "text/plain; charset=utf-8") {
  return new Response(body, { status, headers: { "Content-Type": contentType } });
}

function notFoundHtml() {
  return htmlResponse(renderNotFound(), 404);
}

function isSafeRedirectTarget(target) {
  if (typeof target !== "string" || !target) return false;
  // Reject backslashes/whitespace/control chars: browsers resolve `/\evil.com` off-site.
  if (/[\\\s\u0000-\u001f\u007f]/.test(target) || /^\/\//.test(target)) return false;
  try {
    return new URL(target, SITE_ORIGIN).origin === SITE_ORIGIN;
  } catch {
    return false;
  }
}

async function dbAll(env, sql, ...args) {
  if (!env || !env.DB) return [];
  try {
    const res = await env.DB.prepare(sql).bind(...args).all();
    return res && Array.isArray(res.results) ? res.results : [];
  } catch (err) {
    console.error("public db query failed:", err?.message || "unknown");
    return [];
  }
}

async function dbFirst(env, sql, ...args) {
  if (!env || !env.DB) return null;
  try {
    return (await env.DB.prepare(sql).bind(...args).first()) || null;
  } catch (err) {
    console.error("public db query failed:", err?.message || "unknown");
    return null;
  }
}

async function fetchAsset(request, env, pathOverride) {
  if (!env || !env.ASSETS) return null;
  try {
    const req = pathOverride ? new Request(new URL(pathOverride, request.url).toString(), { method: request.method, headers: request.headers }) : request;
    const res = await env.ASSETS.fetch(req);
    if (!res || res.status === 404) return null;
    return res;
  } catch (err) {
    console.error("asset fetch failed:", err?.message || "unknown");
    return null;
  }
}

async function publishedPosts(env, limit, offset) {
  const rows = await dbAll(
    env,
    "SELECT id, legacy_id, slug, title, excerpt, content_html, status, date, modified, author_name, author_id, author_slug, categories_json, tags_json, featured_image_json, seo_json FROM posts WHERE status = 'published' ORDER BY date DESC, id DESC LIMIT ? OFFSET ?",
    limit,
    offset
  );
  return rows.map(rowToPost);
}

async function publishedPostBySlug(env, slug) {
  const row = await dbFirst(env, "SELECT * FROM posts WHERE slug = ? AND status = 'published'", slug);
  return row ? rowToPost(row) : null;
}

async function allPublishedPosts(env) {
  const rows = await dbAll(
    env,
    "SELECT id, slug, title, excerpt, content_html, date, modified, author_name, author_id, author_slug, categories_json, tags_json, featured_image_json, seo_json, original_permalink FROM posts WHERE status = 'published' ORDER BY date DESC, id DESC LIMIT 5000"
  );
  return rows.map(rowToPost);
}

async function lookupRedirect(env, pathname, search) {
  const candidates = [];
  if (search) candidates.push(pathname + search);
  candidates.push(pathname);
  const bare = pathname.replace(/\/+$/, "") || "/";
  const withSlash = bare === "/" ? "/" : bare + "/";
  if (!candidates.includes(bare)) candidates.push(bare);
  if (!candidates.includes(withSlash)) candidates.push(withSlash);
  for (const c of candidates) {
    const row = await dbFirst(env, "SELECT path, target, status FROM redirects WHERE path = ?", c);
    if (row) return row;
  }
  return null;
}

async function handleAdmin(request, env, url, deps) {
  const auth = await authorizeAdmin(request, env, deps);
  const notFound = () => new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
  if (!auth.ok) return notFound();
  const p = url.pathname;
  if (p === "/api/admin" || p.startsWith("/api/admin/")) return handleAdminApi(request, env, auth, deps);
  if (p === "/admin") return redirect("/admin/", 301);
  if (p === "/admin/" || p === "/admin/index.html") {
    return new Response(ADMIN_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } });
  }
  if (p === "/admin/app.css") {
    return new Response(ADMIN_CSS, { headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-store" } });
  }
  if (p === "/admin/app.js") {
    return new Response(ADMIN_JS, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" } });
  }
  return notFound();
}

async function serveMedia(request, env, filename) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename) || filename.includes("..")) return null;
  const row = await dbFirst(env, "SELECT filename, content_type, size_bytes, data_base64 FROM media WHERE filename = ?", filename);
  if (row && row.data_base64) {
    const etag = `"${row.filename}"`;
    const headers = {
      "Content-Type": row.content_type || "application/octet-stream",
      "Content-Length": String(row.size_bytes || 0),
      "Content-Disposition": `inline; filename="${row.filename}"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    };
    if (request.headers.get("If-None-Match") === etag) return new Response(null, { status: 304, headers });
    const bytes = base64ToBytes(row.data_base64);
    if (!bytes) return null;
    return new Response(request.method === "HEAD" ? null : bytes, { headers });
  }
  // Static/migrated media served from the ASSETS binding.
  const asset = await fetchAsset(request, env, `/media/${filename}`);
  if (asset) {
    const headers = new Headers(asset.headers);
    if (!headers.has("Cache-Control")) headers.set("Cache-Control", "public, max-age=86400");
    if (!headers.has("Content-Disposition")) headers.set("Content-Disposition", `inline; filename="${filename}"`);
    headers.set("X-Content-Type-Options", "nosniff");
    return new Response(request.method === "HEAD" ? null : asset.body, { status: asset.status, headers });
  }
  return null;
}

async function handleRequest(request, env, deps = {}) {
  const url = new URL(request.url);
  if (url.hostname === "www.wpfy.org") return redirect(SITE_ORIGIN + url.pathname + url.search, 308);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const adminPath = pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/api/admin" || pathname.startsWith("/api/admin/");

  if (adminPath) return secure(await handleAdmin(request, env, url, deps), { admin: true });

  if (method !== "GET" && method !== "HEAD") {
    return secure(textResponse("Method Not Allowed", 405), { html: false });
  }

  // --- Feeds & sitemap ---
  if (pathname === "/feed" || pathname === "/rss") return redirect(pathname + "/", 301);
  if (pathname === "/feed/" || pathname === "/rss/" || pathname === "/rss.xml") {
    const posts = await allPublishedPosts(env);
    return secure(new Response(request.method === "HEAD" ? null : buildRss(posts), { headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "public, max-age=300" } }));
  }
  if (pathname === "/wp-sitemap.xml") return secure(redirect("/sitemap.xml", 301));
  if (pathname === "/sitemap.xml") {
    const posts = await allPublishedPosts(env);
    let extra = null;
    const setting = await dbFirst(env, "SELECT value FROM settings WHERE key = 'sitemap_static'");
    if (setting) extra = safeJsonParse(setting.value, null);
    const xml = buildSitemap(posts, Array.isArray(extra) ? extra : null);
    return secure(new Response(request.method === "HEAD" ? null : xml, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300" } }));
  }
  if (pathname === "/favicon.ico") return secure(redirect("/assets/img/favicon.svg", 301));
  if (pathname === "/robots.txt") {
    const asset = await fetchAsset(request, env);
    if (asset) return secure(asset);
    const body = `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
    return secure(textResponse(body, 200));
  }

  // --- Media ---
  if (pathname.startsWith("/media/")) {
    let filename;
    try {
      filename = decodeURIComponent(pathname.slice("/media/".length));
    } catch {
      return secure(textResponse("Not Found", 404));
    }
    const media = await serveMedia(request, env, filename);
    if (media) return secure(media);
    // Let static fallback handle directory or missing file as branded 404.
    return secure(notFoundHtml(), { html: true });
  }

  // --- Public JSON API is intentionally minimal ---
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return secure(jsonResponse({ error: "Not found" }, 404));
  }

  // --- Blog index & pagination ---
  if (pathname === "/blog") return secure(redirect("/blog/", 301));
  if (pathname === "/blog/" || /^\/blog\/page\/\d+\/?$/.test(pathname)) {
    let page = 1;
    const pm = /^\/blog\/page\/(\d+)\/?$/.exec(pathname);
    if (pm) {
      page = Number(pm[1]);
      if (!Number.isSafeInteger(page) || page < 1) return secure(notFoundHtml(), { html: true });
      if (page === 1) return secure(redirect("/blog/", 301));
    }
    const countRow = await dbFirst(env, "SELECT COUNT(*) AS n FROM posts WHERE status = 'published'");
    const total = Number(countRow?.n || 0);
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (page > totalPages) return secure(notFoundHtml(), { html: true });
    const posts = await publishedPosts(env, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    return secure(htmlResponse(request.method === "HEAD" ? null : renderBlogList({ posts, page, totalPages, total })), { html: true });
  }

  // --- Legacy WordPress query links: /?p=123 ---
  if (pathname === "/" && (url.searchParams.has("p") || url.searchParams.has("page_id"))) {
    const legacy = Number(url.searchParams.get("p") || url.searchParams.get("page_id"));
    if (Number.isSafeInteger(legacy) && legacy > 0) {
      const row = await dbFirst(env, "SELECT slug, status FROM posts WHERE legacy_id = ?", legacy);
      if (row && row.status === "published") return secure(redirect(`/${row.slug}/`, 301));
    }
  }

  // --- Legacy WordPress upload URLs -> flattened /media/<filename> ---
  if (pathname.startsWith("/wp-content/uploads/")) {
    let rest;
    try {
      rest = decodeURIComponent(pathname.slice("/wp-content/uploads/".length));
    } catch {
      rest = "";
    }
    const filename = rest.split("/").pop() || "";
    if (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(filename) && !filename.includes("..")) {
      // Old uploads use mixed-case basenames; map to the mirrored lowercase file.
      const media = await dbFirst(env, "SELECT filename FROM media WHERE filename = ? COLLATE NOCASE LIMIT 1", filename);
      return secure(redirect(`/media/${media?.filename || filename}`, 301));
    }
    return secure(notFoundHtml(), { html: true });
  }

  // --- Static assets win over posts/redirects (existing pages never get overridden) ---
  const asset = await fetchAsset(request, env);
  if (asset) return secure(asset);

  // --- Post permalinks: /<slug>/ (and /<slug> -> 301) ---
  const seg = /^\/([^/]+)(\/)?$/.exec(pathname);
  if (seg) {
    let slug;
    try {
      slug = decodeURIComponent(seg[1]);
    } catch {
      slug = "";
    }
    const hasSlash = Boolean(seg[2]);
    if (slug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      const post = await publishedPostBySlug(env, slug);
      if (post) {
        if (!hasSlash) return secure(redirect(`/${slug}/${url.search}`, 301));
        const html = renderPost(post);
        return secure(htmlResponse(request.method === "HEAD" ? null : html), { html: true });
      }
    }
  }

  // --- Redirects table ---
  const redir = await lookupRedirect(env, pathname, url.search);
  if (redir) {
    const status = [301, 302, 307, 308, 410].includes(Number(redir.status)) ? Number(redir.status) : 301;
    if (status === 410) {
      const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Page removed — WPFY</title><link rel="stylesheet" href="/assets/css/site.css"><link rel="stylesheet" href="/assets/css/blog.css"></head><body><main id="main"><section class="page-hero error-hero"><div class="wrap narrow"><p class="eyebrow">410</p><h1>This page has been removed</h1><p class="lead">The content that used to live here is no longer available.</p><div class="error-actions"><a class="btn btn-primary" href="/">Go to homepage</a><a class="btn btn-secondary" href="/blog/">Browse the blog</a></div></div></section></main></body></html>`;
      return secure(htmlResponse(request.method === "HEAD" ? null : body, 410), { html: true });
    }
    if (isSafeRedirectTarget(redir.target)) return secure(redirect(redir.target, status));
  }

  return secure(notFoundHtml(), { html: true });
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await handleRequest(request, env, {});
    } catch (err) {
      console.error("unhandled worker error:", err?.message || "unknown");
      const body = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><title>Something went wrong — WPFY</title><link rel="stylesheet" href="/assets/css/site.css"><link rel="stylesheet" href="/assets/css/blog.css"></head><body><main id="main"><section class="page-hero error-hero"><div class="wrap narrow"><p class="eyebrow">500</p><h1>Something went wrong</h1><p class="lead">Please try again in a moment.</p><div class="error-actions"><a class="btn btn-primary" href="/">Go to homepage</a></div></div></section></main></body></html>`;
      return secure(htmlResponse(body, 500), { html: true });
    }
  },
};

export { handleRequest };
