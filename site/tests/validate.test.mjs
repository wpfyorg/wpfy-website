import test from "node:test";
import assert from "node:assert/strict";
import { isValidSlug, slugify, normalizeIsoDate, formatDate, jsonForScript } from "../worker/util.js";
import { validatePostInput, validateMediaUpload, bytesToBase64 } from "../worker/validate.js";
import { MAX_UPLOAD_BYTES } from "../worker/util.js";

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);

test("slug validation", () => {
  assert.equal(isValidSlug("how-to-add-swap-space"), true);
  assert.equal(isValidSlug("a"), true);
  assert.equal(isValidSlug("Bad Slug"), false);
  assert.equal(isValidSlug("bad_slug"), false);
  assert.equal(isValidSlug("bad--slug"), false);
  assert.equal(isValidSlug("-leading"), false);
  assert.equal(isValidSlug("trailing-"), false);
  assert.equal(isValidSlug("a".repeat(121)), false);
  assert.equal(isValidSlug("blog"), false);
  assert.equal(isValidSlug("admin"), false);
  assert.equal(isValidSlug("install"), false);
  assert.equal(isValidSlug("legal"), false);
  assert.equal(slugify("How To Add Swap Space on Ubuntu 18.04!"), "how-to-add-swap-space-on-ubuntu-18-04");
});

test("date normalization and UTC formatting", () => {
  assert.equal(normalizeIsoDate("2023-02-17T02:19:33"), "2023-02-17T02:19:33.000Z");
  assert.equal(normalizeIsoDate("2023-02-17T02:19:33+00:00"), "2023-02-17T02:19:33.000Z");
  assert.equal(normalizeIsoDate("2023-02-17"), "2023-02-17T00:00:00.000Z");
  assert.equal(normalizeIsoDate("not-a-date"), null);
  assert.equal(formatDate("2023-02-17T02:19:33+00:00"), "February 17, 2023");
  assert.equal(formatDate("2023-02-17T23:59:00Z"), "February 17, 2023");
});

test("validatePostInput accepts a complete payload and sanitizes content", () => {
  const { errors, value } = validatePostInput({
    title: "My Post",
    slug: "my-post",
    excerpt: "Short",
    content_html: '<p>Hello</p><script>alert(1)</script>',
    status: "published",
    date: "2024-05-01T10:00",
    author_name: "WPFY",
    categories: "Guides, Docker, guides",
    tags: ["a", "b"],
    featured_image: { local: "/media/pic.jpg", alt: "Pic" },
    seo: { title: "SEO", description: "Desc", og_image: "/media/pic.jpg" },
  });
  assert.deepEqual(errors, []);
  assert.equal(value.content_html, "<p>Hello</p>");
  assert.equal(value.slug, "my-post");
  assert.equal(value.status, "published");
  assert.equal(value.date, "2024-05-01T10:00:00.000Z");
  assert.deepEqual(value.categories, [{ name: "Guides", slug: "guides" }, { name: "Docker", slug: "docker" }]);
  assert.deepEqual(value.tags, ["a", "b"]);
  assert.equal(value.seo.canonical, "https://wpfy.org/my-post/");
});

test("validatePostInput rejects missing/invalid fields and reserved slugs", () => {
  assert.ok(validatePostInput({}).errors.length > 0);
  assert.ok(validatePostInput({ title: "", slug: "ok" }).errors.some((e) => /Title/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "Bad Slug" }).errors.some((e) => /Slug/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "admin" }).errors.some((e) => /Slug/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "ok", excerpt: "x".repeat(501) }).errors.some((e) => /Excerpt/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "ok", status: "weird" }).errors.some((e) => /Status/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "ok", date: "nope" }).errors.some((e) => /date/i.test(e)));
  assert.ok(validatePostInput({ title: "X".repeat(201), slug: "ok" }).errors.some((e) => /Title/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "ok", content_html: "x".repeat(500 * 1024 + 1) }).errors.some((e) => /large/.test(e)));
  assert.ok(validatePostInput({ title: "X", slug: "ok", featured_image: { local: "https://evil.com/x.jpg" } }).errors.length > 0);
});

test("validatePostInput defaults: slug from title, draft status, excerpt from content", () => {
  const { errors, value } = validatePostInput({ title: "Hello World!", content_html: "<p>Some body text here.</p>" });
  assert.deepEqual(errors, []);
  assert.equal(value.slug, "hello-world");
  assert.equal(value.status, "draft");
  assert.equal(value.excerpt, "Some body text here.");
  assert.equal(value.author_name, "WPFY");
});

test("validatePostInput keeps stored metadata on partial updates", () => {
  const existing = {
    slug: "old",
    categories_json: JSON.stringify([{ name: "Tutorial", slug: "tutorial" }]),
    tags_json: JSON.stringify(["docker"]),
    featured_image_json: JSON.stringify({ local: "/media/x.jpg", alt: "X" }),
    seo_json: JSON.stringify({ title: "SEO", description: "Desc", og_image: "https://wpfy.org/media/x.jpg" }),
  };
  const { errors, value } = validatePostInput({ title: "New", slug: "old", content_html: "<p>Hi</p>", status: "published" }, existing);
  assert.deepEqual(errors, []);
  assert.equal(value.categories[0].name, "Tutorial");
  assert.deepEqual(value.tags, ["docker"]);
  assert.equal(value.featured_image.local, "/media/x.jpg");
  assert.equal(value.seo.title, "SEO");
  assert.equal(value.seo.og_image, "/media/x.jpg");
});

test("media upload validation accepts a PNG and rejects bad types/sizes/magic", () => {
  const good = validateMediaUpload({ filename: "shot.png", content_type: "image/png", data_base64: bytesToBase64(PNG_BYTES), alt_text: "Shot" });
  assert.equal(good.error, undefined);
  assert.equal(good.value.contentType, "image/png");
  assert.equal(good.value.ext, "png");
  assert.equal(good.value.bytes.length, PNG_BYTES.length);

  assert.match(validateMediaUpload({ filename: "x.svg", content_type: "image/svg+xml", data_base64: "PHN2Zz4=" }).error, /Unsupported/);
  assert.match(validateMediaUpload({ filename: "x.png", content_type: "image/png", data_base64: bytesToBase64(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])) }).error, /do not match/);
  assert.match(validateMediaUpload({ filename: "x.png", content_type: "image/png", data_base64: "!!!notbase64" }).error, /base64|missing/i);
  const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
  big.set(PNG_BYTES);
  assert.match(validateMediaUpload({ filename: "big.png", content_type: "image/png", data_base64: bytesToBase64(big) }).error, /1 MB/);
});

test("JSON-LD script embedding escapes closing tags", () => {
  const s = jsonForScript({ title: "</script><script>alert(1)</script>" });
  assert.doesNotMatch(s, /<\/script>/);
  assert.match(s, /\\u003c\/script\\u003e/);
});
