// Admin JSON API. Every handler runs only after authorizeAdmin() succeeds.
import { jsonResponse, rowToPost, safeJsonParse, isValidSlug, normalizeIsoDate, MAX_UPLOAD_BYTES } from "./util.js";
import { validatePostInput, validateMediaUpload, bytesToBase64 } from "./validate.js";
import { sanitizeHtml } from "./sanitize.js";
import { renderPost } from "./render.js";

const JSON_HEADERS = { "Cache-Control": "no-store" };

class ApiError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

function requireCsrf(request) {
  if (request.method === "GET" || request.method === "HEAD") return;
  if (request.headers.get("X-WPFY-Admin") !== "1") throw new ApiError(403, "Missing required admin request header.");
  const origin = request.headers.get("Origin");
  if (origin) {
    let expected;
    try {
      expected = new URL(request.url).origin;
    } catch {
      throw new ApiError(403, "Invalid request origin.");
    }
    if (origin !== expected) throw new ApiError(403, "Cross-origin requests are not allowed.");
  }
  const site = request.headers.get("Sec-Fetch-Site");
  if (site && site !== "same-origin" && site !== "none") throw new ApiError(403, "Cross-site requests are not allowed.");
}

async function readJson(request) {
  const ct = request.headers.get("Content-Type") || "";
  if (!ct.toLowerCase().includes("application/json")) throw new ApiError(415, "Expected application/json.");
  const text = await request.text();
  if (text.length > 3 * 1024 * 1024) throw new ApiError(413, "Request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "Invalid JSON body.");
  }
}

async function listAllPosts(db) {
  const res = await db
    .prepare("SELECT id, legacy_id, slug, title, excerpt, status, date, modified, author_name, author_id, author_slug, categories_json, tags_json, featured_image_json, seo_json, updated_at FROM posts ORDER BY date DESC, id DESC")
    .all();
  return (res.results || []).map((r) => ({
    id: r.id,
    legacy_id: r.legacy_id,
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt || "",
    status: r.status,
    date: r.date,
    modified: r.modified || r.date,
    author_name: r.author_name || "WPFY",
    categories: safeJsonParse(r.categories_json, []),
    tags: safeJsonParse(r.tags_json, []),
    featured_image: safeJsonParse(r.featured_image_json, null),
    seo: safeJsonParse(r.seo_json, {}),
    updated_at: r.updated_at,
  }));
}

function randomHex(bytes = 4) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function filenameBase(name) {
  return (
    String(name || "image")
      .toLowerCase()
      .replace(/\.[a-z0-9]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "image"
  );
}

function postInsertParams(v, now) {
  return [
    v.title,
    v.slug,
    v.excerpt,
    v.content_html,
    v.status,
    v.date,
    now,
    v.author_name,
    v.author_id,
    v.author_slug,
    JSON.stringify(v.categories),
    JSON.stringify(v.tags),
    v.featured_image ? JSON.stringify(v.featured_image) : null,
    JSON.stringify(v.seo),
    v.source_url || "",
    v.original_permalink || "",
    now,
    now,
  ];
}

export async function handleAdminApi(request, env, auth, deps = {}) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/api/admin";
  const method = request.method.toUpperCase();
  const db = env?.DB;
  try {
    if (!db) throw new ApiError(503, "Content database is not configured.");
    requireCsrf(request);
    if (method !== "GET" && method !== "HEAD" && method !== "POST" && method !== "PUT" && method !== "DELETE") {
      throw new ApiError(405, "Method not allowed.");
    }

    // GET /api/admin/me
    if (path === "/api/admin/me" && method === "GET") {
      return jsonResponse({ email: auth.email || "", name: auth.claims?.name || auth.email || "", admin: true }, 200, JSON_HEADERS);
    }

    // /api/admin/posts
    if (path === "/api/admin/posts") {
      if (method === "GET") return jsonResponse({ posts: await listAllPosts(db) }, 200, JSON_HEADERS);
      if (method === "POST") {
        const body = await readJson(request);
        const { errors, value } = validatePostInput(body, null);
        if (errors.length) throw new ApiError(400, errors[0], { errors });
        const dup = await db.prepare("SELECT id FROM posts WHERE slug = ?").bind(value.slug).first();
        if (dup) throw new ApiError(409, `The slug "${value.slug}" is already used by another post.`);
        const now = new Date().toISOString();
        const res = await db
          .prepare(
            "INSERT INTO posts (title, slug, excerpt, content_html, status, date, modified, author_name, author_id, author_slug, categories_json, tags_json, featured_image_json, seo_json, source_url, original_permalink, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
          )
          .bind(...postInsertParams(value, now))
          .run();
        const id = res?.meta?.last_row_id;
        const row = id ? await db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first() : null;
        return jsonResponse({ post: rowToPost(row) }, 201, JSON_HEADERS);
      }
      throw new ApiError(405, "Method not allowed.");
    }

    // /api/admin/posts/:id and /:id/preview
    let m = /^\/api\/admin\/posts\/(\d+)(\/preview)?$/.exec(path);
    if (m) {
      const id = Number(m[1]);
      const isPreview = Boolean(m[2]);
      const existing = await db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
      if (!existing) throw new ApiError(404, "Post not found.");
      if (isPreview) {
        if (method !== "POST" && method !== "GET") throw new ApiError(405, "Method not allowed.");
        return jsonResponse({ html: renderPost(rowToPost(existing), { preview: true }) }, 200, JSON_HEADERS);
      }
      if (method === "GET") return jsonResponse({ post: rowToPost(existing) }, 200, JSON_HEADERS);
      if (method === "PUT") {
        const body = await readJson(request);
        const { errors, value } = validatePostInput(body, existing);
        if (errors.length) throw new ApiError(400, errors[0], { errors });
        if (value.slug !== existing.slug) {
          const dup = await db.prepare("SELECT id FROM posts WHERE slug = ? AND id != ?").bind(value.slug, id).first();
          if (dup) throw new ApiError(409, `The slug "${value.slug}" is already used by another post.`);
        }
        const now = new Date().toISOString();
        value.source_url = existing.source_url || "";
        value.original_permalink = existing.original_permalink || "";
        await db
          .prepare(
            "UPDATE posts SET title = ?, slug = ?, excerpt = ?, content_html = ?, status = ?, date = ?, modified = ?, author_name = ?, author_id = ?, author_slug = ?, categories_json = ?, tags_json = ?, featured_image_json = ?, seo_json = ?, source_url = ?, original_permalink = ?, updated_at = ? WHERE id = ?"
          )
          .bind(
            value.title,
            value.slug,
            value.excerpt,
            value.content_html,
            value.status,
            value.date,
            now,
            value.author_name,
            value.author_id,
            value.author_slug,
            JSON.stringify(value.categories),
            JSON.stringify(value.tags),
            value.featured_image ? JSON.stringify(value.featured_image) : null,
            JSON.stringify(value.seo),
            value.source_url,
            value.original_permalink,
            now,
            id
          )
          .run();
        let redirectCreated = false;
        if (value.slug !== existing.slug && existing.status === "published" && body.create_redirect !== false) {
          await db
            .prepare("INSERT OR REPLACE INTO redirects (path, target, status, note) VALUES (?, ?, 301, ?)")
            .bind(`/${existing.slug}/`, `/${value.slug}/`, `slug change from post #${id}`)
            .run();
          redirectCreated = true;
        }
        const row = await db.prepare("SELECT * FROM posts WHERE id = ?").bind(id).first();
        return jsonResponse({ post: rowToPost(row), redirectCreated }, 200, JSON_HEADERS);
      }
      if (method === "DELETE") {
        await db.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
        return jsonResponse({ ok: true }, 200, JSON_HEADERS);
      }
      throw new ApiError(405, "Method not allowed.");
    }

    // POST /api/admin/preview — render unsaved editor content in a sandboxed iframe.
    if (path === "/api/admin/preview" && method === "POST") {
      const body = await readJson(request);
      const b = body && typeof body === "object" ? body : {};
      const rawContent = typeof b.content_html === "string" ? b.content_html.slice(0, 500 * 1024) : "";
      const slug = isValidSlug(String(b.slug || "").toLowerCase()) ? String(b.slug).toLowerCase() : "preview";
      const featured = b.featured_image && typeof b.featured_image === "object" && /^\/media\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(b.featured_image.local || "") ? b.featured_image : null;
      const pseudo = {
        slug,
        title: String(b.title || "Untitled draft").slice(0, 200),
        excerpt: String(b.excerpt || "").slice(0, 500),
        content_html: sanitizeHtml(rawContent),
        status: "draft",
        date: normalizeIsoDate(b.date, new Date().toISOString()),
        modified: new Date().toISOString(),
        author: { name: String(b.author_name || "WPFY").slice(0, 120) || "WPFY" },
        categories: Array.isArray(b.categories) ? b.categories.slice(0, 20).map((c) => ({ name: String(typeof c === "string" ? c : c?.name || "").slice(0, 60) })) : [],
        tags: Array.isArray(b.tags) ? b.tags.slice(0, 30).map((t) => String(t).slice(0, 50)) : [],
        featured_image: featured,
        seo: { title: String(b.seo?.title || "").slice(0, 200), description: String(b.seo?.description || "").slice(0, 320), og_image: "" },
      };
      return jsonResponse({ html: renderPost(pseudo, { preview: true }) }, 200, JSON_HEADERS);
    }

    // /api/admin/media
    if (path === "/api/admin/media") {
      if (method === "GET") {
        const res = await db
          .prepare("SELECT id, filename, original_name, content_type, size_bytes, alt_text, storage, created_at FROM media ORDER BY CASE storage WHEN 'static' THEN 1 ELSE 0 END, created_at DESC, filename ASC LIMIT 500")
          .all();
        return jsonResponse({ media: (res.results || []).map((r) => ({ ...r, url: `/media/${r.filename}` })) }, 200, JSON_HEADERS);
      }
      if (method === "POST") {
        const body = await readJson(request);
        const { error, value } = validateMediaUpload(body);
        if (error) throw new ApiError(400, error);
        const filename = `${filenameBase(value.originalName)}-${randomHex(4)}.${value.ext}`;
        const dataBase64 = bytesToBase64(value.bytes);
        const now = new Date().toISOString();
        const res = await db
          .prepare("INSERT INTO media (filename, original_name, content_type, size_bytes, data_base64, alt_text, storage, created_at) VALUES (?, ?, ?, ?, ?, ?, 'upload', ?)")
          .bind(filename, value.originalName, value.contentType, value.bytes.length, dataBase64, value.altText, now)
          .run();
        const row = await db.prepare("SELECT id, filename, original_name, content_type, size_bytes, alt_text, storage, created_at FROM media WHERE id = ?").bind(res?.meta?.last_row_id).first();
        return jsonResponse({ media: { ...row, url: `/media/${row.filename}` }, max_bytes: MAX_UPLOAD_BYTES }, 201, JSON_HEADERS);
      }
      throw new ApiError(405, "Method not allowed.");
    }

    // DELETE /api/admin/media/:id
    m = /^\/api\/admin\/media\/(\d+)$/.exec(path);
    if (m) {
      const id = Number(m[1]);
      if (method !== "DELETE") throw new ApiError(405, "Method not allowed.");
      const row = await db.prepare("SELECT id, filename, storage FROM media WHERE id = ?").bind(id).first();
      if (!row) throw new ApiError(404, "Media not found.");
      if (row.storage === "static") throw new ApiError(403, "This image is bundled with the site and cannot be deleted from the media library.");
      const like = `%/media/${row.filename}%`;
      const usage = await db
        .prepare("SELECT COUNT(*) AS n FROM posts WHERE content_html LIKE ? OR featured_image_json LIKE ? OR seo_json LIKE ?")
        .bind(like, like, like)
        .first();
      const inUse = Number(usage?.n || 0);
      if (inUse > 0 && url.searchParams.get("force") !== "1") {
        throw new ApiError(409, `This image is used in ${inUse} post${inUse === 1 ? "" : "s"}. Delete it anyway?`, { inUse });
      }
      await db.prepare("DELETE FROM media WHERE id = ?").bind(id).run();
      return jsonResponse({ ok: true }, 200, JSON_HEADERS);
    }

    // POST /api/admin/redirects — manual redirect entry (same-origin targets only).
    if (path === "/api/admin/redirects" && method === "POST") {
      const body = await readJson(request);
      let from = String(body.from || "").trim();
      let to = String(body.to || "").trim();
      const status = [301, 302, 410].includes(Number(body.status)) ? Number(body.status) : 301;
      const unsafePath = (p) => /[\\\s\u0000-\u001f\u007f]/.test(p) || p.startsWith("//");
      if (!from.startsWith("/") || unsafePath(from)) throw new ApiError(400, "Redirect source must start with a single /.");
      if (status !== 410 && (!to.startsWith("/") || unsafePath(to))) throw new ApiError(400, "Redirect target must be a path on this site (starting with a single /).");
      if (from === to) throw new ApiError(400, "Redirect source and target are the same.");
      await db.prepare("INSERT OR REPLACE INTO redirects (path, target, status, note) VALUES (?, ?, ?, ?)").bind(from, status === 410 ? "" : to, status, "admin").run();
      return jsonResponse({ ok: true }, 200, JSON_HEADERS);
    }

    throw new ApiError(404, "Not found.");
  } catch (err) {
    if (err instanceof ApiError) return jsonResponse({ error: err.message, ...err.extra }, err.status, JSON_HEADERS);
    console.error("admin api error:", err?.message || "unknown");
    return jsonResponse({ error: "Something went wrong. Please try again." }, 500, JSON_HEADERS);
  }
}
