// Server-side input validation for posts and media.
import { isValidSlug, slugify, normalizeIsoDate, MAX_UPLOAD_BYTES } from "./util.js";
import { sanitizeHtml, htmlToText } from "./sanitize.js";

export const LIMITS = {
  title: 200,
  slug: 120,
  excerpt: 500,
  content: 500 * 1024,
  author: 120,
  seoTitle: 200,
  metaDescription: 320,
  alt: 200,
  categories: 20,
  tags: 30,
};

function cleanStr(v, max) {
  return String(v ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}

export function parseList(v, maxItems, maxLen) {
  let arr;
  if (Array.isArray(v)) arr = v;
  else if (typeof v === "string") arr = v.split(",");
  else arr = [];
  const out = [];
  const seen = new Set();
  for (const item of arr) {
    const name = cleanStr(typeof item === "object" && item ? item.name : item, maxLen);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function normalizeCategories(v) {
  return parseList(v, LIMITS.categories, 60).map((name) => ({ name, slug: slugify(name) || "category" }));
}

export function normalizeTags(v) {
  return parseList(v, LIMITS.tags, 50);
}

export function validateMediaPath(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return /^\/media\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(s) && !s.includes("..") ? s : null;
}

function normalizeFeatured(v) {
  if (!v) return null;
  if (typeof v === "string") v = { local: v };
  if (typeof v !== "object") return null;
  const local = validateMediaPath(v.local || v.src || v.url || "");
  if (!local) return null;
  return {
    local,
    alt: cleanStr(v.alt, LIMITS.alt),
    width: Number.isFinite(Number(v.width)) && Number(v.width) > 0 ? Math.round(Number(v.width)) : null,
    height: Number.isFinite(Number(v.height)) && Number(v.height) > 0 ? Math.round(Number(v.height)) : null,
    original_url: v.original_url ? cleanStr(v.original_url, 500) : null,
  };
}

function normalizeSeo(v, slug) {
  const s = v && typeof v === "object" ? v : {};
  const rawOg = String(s.og_image || "").replace(/^https:\/\/wpfy\.org(?=\/media\/)/i, "");
  return {
    title: cleanStr(s.title, LIMITS.seoTitle),
    description: cleanStr(s.description, LIMITS.metaDescription),
    canonical: `https://wpfy.org/${slug}/`,
    og_image: validateMediaPath(rawOg) || "",
  };
}

function parseJsonField(v, fallback) {
  if (typeof v !== "string") return fallback;
  try {
    const out = JSON.parse(v);
    return out ?? fallback;
  } catch {
    return fallback;
  }
}

// Validate + normalize a post payload. existing is the current DB row (for updates) or null.
export function validatePostInput(body, existing = null) {
  const errors = [];
  if (!body || typeof body !== "object" || Array.isArray(body)) return { errors: ["Invalid request body."], value: null };

  const title = cleanStr(body.title, LIMITS.title + 1);
  if (!title) errors.push("Title is required.");
  else if (title.length > LIMITS.title) errors.push(`Title must be ${LIMITS.title} characters or fewer.`);

  let slug = String(body.slug ?? "").trim().toLowerCase();
  if (!slug && title) slug = slugify(title);
  if (!slug) errors.push("Slug is required.");
  else if (!isValidSlug(slug)) errors.push("Slug must use lowercase letters, numbers and single hyphens, and cannot be a reserved word.");

  const excerpt = cleanStr(body.excerpt, LIMITS.excerpt + 1);
  if (excerpt.length > LIMITS.excerpt) errors.push(`Excerpt must be ${LIMITS.excerpt} characters or fewer.`);

  if (typeof body.content_html === "string" && body.content_html.length > LIMITS.content) {
    errors.push("Content is too large (500 KB max).");
  }
  const rawContent = typeof body.content_html === "string" ? body.content_html : "";
  const contentHtml = sanitizeHtml(rawContent);

  const status = body.status === "published" ? "published" : body.status === "draft" || body.status === undefined || body.status === null || body.status === "" ? "draft" : null;
  if (!status) errors.push("Status must be draft or published.");

  const fallbackDate = existing?.date || new Date().toISOString();
  const date = normalizeIsoDate(body.date, null) || (body.date ? null : fallbackDate);
  if (!date) errors.push("Publish date is invalid.");

  const authorName = cleanStr(body.author_name ?? body.author?.name ?? existing?.author_name ?? "WPFY", LIMITS.author + 1) || "WPFY";
  if (authorName.length > LIMITS.author) errors.push(`Author must be ${LIMITS.author} characters or fewer.`);

  // DB rows store JSON text; API callers may pass parsed values. Support both.
  const existingCategories = existing ? (existing.categories ?? parseJsonField(existing.categories_json, [])) : [];
  const existingTags = existing ? (existing.tags ?? parseJsonField(existing.tags_json, [])) : [];
  const existingFeatured = existing ? (existing.featured_image !== undefined ? existing.featured_image : parseJsonField(existing.featured_image_json, null)) : null;
  const existingSeo = existing ? (existing.seo ?? parseJsonField(existing.seo_json, {})) : {};

  const categories = normalizeCategories(body.categories ?? existingCategories);
  const tags = normalizeTags(body.tags ?? existingTags);

  let featured = null;
  const rawFeatured = body.featured_image !== undefined ? body.featured_image : existingFeatured;
  if (rawFeatured) {
    featured = normalizeFeatured(rawFeatured);
    if (!featured && (typeof rawFeatured === "object" ? rawFeatured.local || rawFeatured.src : rawFeatured)) {
      errors.push("Featured image must be an image from the media library (/media/...).");
    }
  }

  const seo = normalizeSeo(body.seo ?? existingSeo, slug || "post");

  if (errors.length) return { errors, value: null };
  return {
    errors: [],
    value: {
      title,
      slug,
      excerpt: excerpt || htmlToText(contentHtml).slice(0, 200),
      content_html: contentHtml,
      status,
      date,
      author_name: authorName,
      author_id: existing?.author_id ?? null,
      author_slug: existing?.author_slug || slugify(authorName) || "wpfy",
      categories,
      tags,
      featured_image: featured,
      seo,
    },
  };
}

const IMAGE_TYPES = {
  "image/jpeg": { ext: "jpg", magic: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  "image/gif": { ext: "gif", magic: (b) => b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61 },
  "image/webp": { ext: "webp", magic: (b) => b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
  "image/avif": { ext: "avif", magic: (b) => b.length > 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 && ((b[8] === 0x61 && b[9] === 0x76 && b[10] === 0x69 && b[11] === 0x66) || (b[8] === 0x61 && b[9] === 0x76 && b[10] === 0x69 && b[11] === 0x73)) },
};

export function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/^data:[^,]*,/, "").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) return null;
  try {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export function validateMediaUpload(body) {
  if (!body || typeof body !== "object") return { error: "Invalid request body." };
  const contentType = String(body.content_type || body.contentType || "").trim().toLowerCase();
  const spec = IMAGE_TYPES[contentType];
  if (!spec) return { error: "Unsupported image type. Use JPEG, PNG, WebP, GIF or AVIF." };
  const b64 = typeof body.data_base64 === "string" ? body.data_base64.replace(/^data:[^,]*,/, "") : typeof body.dataBase64 === "string" ? body.dataBase64.replace(/^data:[^,]*,/, "") : "";
  if (!b64) return { error: "Image data is missing." };
  if (b64.length > Math.ceil(MAX_UPLOAD_BYTES * 1.4) + 1024) return { error: "Image is larger than the 1 MB upload limit." };
  const bytes = base64ToBytes(b64);
  if (!bytes) return { error: "Image data is not valid base64." };
  if (bytes.length === 0) return { error: "Image file is empty." };
  if (bytes.length > MAX_UPLOAD_BYTES) return { error: "Image is larger than the 1 MB upload limit." };
  if (!spec.magic(bytes)) return { error: "File contents do not match the declared image type." };
  const originalName = cleanStr(body.filename || body.original_name || "image", 120) || "image";
  const altText = cleanStr(body.alt_text ?? body.altText ?? "", LIMITS.alt);
  return { value: { contentType, ext: spec.ext, bytes, originalName, altText } };
}
