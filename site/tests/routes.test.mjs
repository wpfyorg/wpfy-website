import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../worker/index.mjs";
import { makeDb, makeEnv, MOCK_AUTH_ENV, SITE_DIR } from "./helpers.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ORIGIN = "https://wpfy.org";

test("www redirects to the canonical host without losing links or queries", async () => {
  const response = await handleRequest(new Request("https://www.wpfy.org/blog/?page=2"), {});
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), ORIGIN + "/blog/?page=2");
});
const PNG_B64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]).toString("base64");

function get(path, env, opts = {}) {
  return handleRequest(new Request(ORIGIN + path, { method: opts.method || "GET", headers: opts.headers, body: opts.body }), env, opts.deps || {});
}

const adminDeps = { verify: async (token) => (token === "good-token" ? { ok: true, claims: { email: "owner@example.com", name: "Owner" }, email: "owner@example.com" } : { ok: false }) };
const adminHeaders = { "Cf-Access-Jwt-Assertion": "good-token" };

function adminEnv(db, extra = {}) {
  return makeEnv(db, { ...MOCK_AUTH_ENV, ...extra });
}

function adminJson(path, env, method, body, extraHeaders = {}, deps = adminDeps) {
  return handleRequest(
    new Request(ORIGIN + path, {
      method,
      headers: { ...adminHeaders, "X-WPFY-Admin": "1", "Content-Type": "application/json", Origin: ORIGIN, ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    env,
    deps
  );
}

test("static homepage and assets are served through the ASSETS binding with security headers", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/", env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /WPFY Home/);
  const css = await get("/assets/css/site.css", env);
  assert.equal(css.status, 200);
  assert.equal(css.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(css.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(css.headers.get("X-Frame-Options"), "DENY");
});

test("blog index lists published posts newest first with canonical and styles", async () => {
  const env = makeEnv(makeDb({ withFixtures: true }));
  const res = await get("/blog/", env);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<link rel="canonical" href="https:\/\/wpfy\.org\/blog\/">/);
  assert.match(html, /\/assets\/css\/site\.css/);
  assert.match(html, /\/assets\/css\/blog\.css/);
  assert.match(html, /\/assets\/js\/site\.js/);
  assert.match(html, /application\/rss\+xml/);
  const first = html.indexOf('<h2 class="post-card__title"><a href="/xss-title-post/">Hello &lt;script&gt;alert(2)&lt;/script&gt; &quot;World&quot; &amp; Co</a>');
  const second = html.indexOf('<h2 class="post-card__title"><a href="/how-to-add-swap-space-on-ubuntu-18-04/">How To Add Swap Space on Ubuntu 18.04 VPS</a>');
  assert.ok(first > 0, "fixture post rendered (escaped)");
  assert.ok(second > first, "newest post first");
  assert.doesNotMatch(html, /Draft excerpt/);
  assert.doesNotMatch(html, /<script>alert\(2\)<\/script>/);
  // Security headers
  assert.match(res.headers.get("Content-Security-Policy"), /script-src 'self'/);
  assert.match(res.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
});

test("blog pagination and empty state", async () => {
  const db = makeDb({ withSeed: false });
  const empty = await get("/blog/", makeEnv(db));
  assert.equal(empty.status, 200);
  assert.match(await empty.text(), /No posts yet/);

  const ins = db.db.prepare(
    "INSERT INTO posts (slug, title, excerpt, content_html, status, date, modified, author_name, created_at, updated_at) VALUES (?, ?, 'e', '<p>x</p>', 'published', ?, ?, 'WPFY', ?, ?)"
  );
  for (let i = 1; i <= 12; i++) {
    const d = `2024-01-${String(i).padStart(2, "0")}T00:00:00.000Z`;
    ins.run(`post-${i}`, `Post ${i}`, d, d, d, d);
  }
  const env = makeEnv(db);
  const p1 = await (await get("/blog/", env)).text();
  assert.match(p1, /Page 1 of 2|aria-current="page">1/);
  assert.match(p1, /\/blog\/page\/2\//);
  assert.match(p1, /Post 12/);
  const p2res = await get("/blog/page/2/", env);
  assert.equal(p2res.status, 200);
  const p2 = await p2res.text();
  assert.match(p2, /Post 2/);
  assert.doesNotMatch(p2, /Post 12/);
  assert.match(p2, /rel="canonical" href="https:\/\/wpfy\.org\/blog\/page\/2\/"/);
  assert.equal((await get("/blog/page/3/", env)).status, 404);
  assert.equal((await get("/blog/page/1/", env)).status, 301);
  const noSlash = await get("/blog", env);
  assert.equal(noSlash.status, 301);
  assert.equal(noSlash.headers.get("Location"), "/blog/");
});

test("post permalink renders full article, local media, canonical, OG, JSON-LD", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/how-to-add-swap-space-on-ubuntu-18-04/", env);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /<title>How To Add Swap Space on Ubuntu 18\.04 VPS — WPFY<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/wpfy\.org\/how-to-add-swap-space-on-ubuntu-18-04\/">/);
  assert.match(html, /<meta property="og:type" content="article">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/wpfy\.org\/media\/how-to-add-swap\.jpeg">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(html, /"@type":"BlogPosting"/);
  assert.match(html, /"datePublished":"2023-02-17T02:19:33\+00:00"|"datePublished":"2023-02-17T02:19:33\.000Z"/);
  assert.match(html, /February 17, 2023/);
  assert.match(html, /<div class="post-body prose">/);
  assert.match(html, /\/media\//);
  assert.match(html, /class="breadcrumb"/);
  // trailing slash canonicalization
  const noSlash = await get("/how-to-add-swap-space-on-ubuntu-18-04", env);
  assert.equal(noSlash.status, 301);
  assert.equal(noSlash.headers.get("Location"), "/how-to-add-swap-space-on-ubuntu-18-04/");
});

test("drafts are hidden from all public routes and XSS is escaped", async () => {
  const env = makeEnv(makeDb({ withFixtures: true }));
  for (const p of ["/draft-secret/", "/draft-secret", "/blog/", "/feed/", "/sitemap.xml"]) {
    const res = await get(p, env);
    const text = await res.text();
    assert.doesNotMatch(text, /Draft body|Draft excerpt|draft-secret/, `draft leaked via ${p}`);
  }
  const res = await get("/xss-title-post/", env);
  const html = await res.text();
  assert.doesNotMatch(html, /<script>alert\(2\)<\/script>/);
  assert.doesNotMatch(html, /<script>alert\(3\)<\/script>/);
  assert.doesNotMatch(html, /onerror=/);
  assert.match(html, /Hello &lt;script&gt;alert\(2\)&lt;\/script&gt; &quot;World&quot; &amp; Co/);
  assert.match(html, /Alice &lt;b&gt;/);
  assert.match(html, /<title>Custom SEO Title — WPFY<\/title>/);
  assert.match(html, /<meta name="description" content="Custom meta description">/);
  // JSON-LD must not be breakable out of.
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ld);
  assert.doesNotMatch(ld[1], /<\/script>/i);
  assert.doesNotMatch(html, /<img[^>]+onerror/);
});

test("unknown paths return branded 404 with noindex", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/definitely-not-a-page/", env);
  assert.equal(res.status, 404);
  const html = await res.text();
  assert.match(html, /error-code/);
  assert.match(html, /noindex/);
  assert.equal((await get("/nope/deeper/", env)).status, 404);
});

test("RSS feed is valid RSS 2.0 with RFC 822 dates and no drafts", async () => {
  const env = makeEnv(makeDb({ withFixtures: true }));
  const res = await get("/feed/", env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /application\/rss\+xml/);
  const xml = await res.text();
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<rss version="2\.0"/);
  assert.match(xml, /<title>WPFY<\/title>/);
  assert.match(xml, /<link>https:\/\/wpfy\.org\/<\/link>/);
  assert.match(xml, /<lastBuildDate>[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT<\/lastBuildDate>/);
  assert.match(xml, /<pubDate>Fri, 17 Feb 2023 02:19:33 GMT<\/pubDate>/);
  assert.match(xml, /<guid isPermaLink="true">https:\/\/wpfy\.org\/how-to-add-swap-space-on-ubuntu-18-04\/<\/guid>/);
  assert.match(xml, /<dc:creator><!\[CDATA\[Arnab Mohapatra\]\]><\/dc:creator>/);
  assert.match(xml, /<category>Guides<\/category>/);
  assert.equal((xml.match(/<item>/g) || []).length, 6);
  assert.doesNotMatch(xml, /Draft excerpt/);
  const redir = await get("/feed", env);
  assert.equal(redir.status, 301);
  assert.equal(redir.headers.get("Location"), "/feed/");
  assert.equal((await get("/rss.xml", env)).status, 200);
});

test("sitemap includes static pages and published posts, excludes drafts", async () => {
  const env = makeEnv(makeDb({ withFixtures: true }));
  const res = await get("/sitemap.xml", env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /application\/xml/);
  const xml = await res.text();
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<loc>https:\/\/wpfy\.org\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/wpfy\.org\/blog\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/wpfy\.org\/install\/<\/loc>/);
  assert.match(xml, /<loc>https:\/\/wpfy\.org\/how-to-add-swap-space-on-ubuntu-18-04\/<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.match(xml, /https:\/\/wpfy\.org\/xss-title-post\//);
  assert.doesNotMatch(xml, /draft-secret/);
  const wp = await get("/wp-sitemap.xml", env);
  assert.equal(wp.status, 301);
  assert.equal(wp.headers.get("Location"), "/sitemap.xml");
});

test("redirects: seeded redirects, 410, open-redirect rejection, legacy ?p= links", async () => {
  const db = makeDb();
  const env = makeEnv(db);
  for (const [from, to] of [["/testing/", "/"], ["/temp/", "/"], ["/features/", "/"], ["/products/", "/"], ["/coupons/", "/"], ["/category/theme/", "/blog/"], ["/author/arnab-mohapatra/", "/blog/"]]) {
    const res = await get(from, env);
    assert.equal(res.status, 301, from);
    assert.equal(res.headers.get("Location"), to, from);
  }
  // Post permalinks are never redirected.
  const post = await get("/how-to-add-swap-space-on-ubuntu-18-04/", env);
  assert.equal(post.status, 200);
  // Existing static pages are never redirected.
  assert.equal((await get("/install/", env)).status, 200);
  // Unsafe redirect targets are ignored.
  db.db.prepare("INSERT INTO redirects (path, target, status) VALUES ('/evil/', '//evil.com/x', 301), ('/evil2/', 'https://evil.com/', 301), ('/evil3/', '/\\evil.com', 301), ('/gone/', '', 410)").run();
  assert.equal((await get("/evil/", env)).status, 404);
  assert.equal((await get("/evil2/", env)).status, 404);
  assert.equal((await get("/evil3/", env)).status, 404);
  const gone = await get("/gone/", env);
  assert.equal(gone.status, 410);
  assert.match(await gone.text(), /removed/i);
  // Legacy WordPress upload URLs redirect to the flattened media path
  const uploads = await get("/wp-content/uploads/2023/02/how-to-add-swap.jpeg", env);
  assert.equal(uploads.status, 301);
  assert.equal(uploads.headers.get("Location"), "/media/how-to-add-swap.jpeg");
  const mixedCase = await get("/wp-content/uploads/2019/11/How-to-add-swap.jpeg", env);
  assert.equal(mixedCase.status, 301);
  assert.equal(mixedCase.headers.get("Location"), "/media/how-to-add-swap.jpeg");
  assert.equal((await get("/wp-content/uploads/../../secret", env)).status, 404);
  // Legacy WordPress query permalinks
  const legacy = await get("/?p=1611", env);
  assert.equal(legacy.status, 301);
  assert.equal(legacy.headers.get("Location"), "/how-to-add-swap-space-on-ubuntu-18-04/");
  assert.equal((await get("/?p=999999", env)).status, 200); // falls through to homepage
});

test("media: static files served from ASSETS, traversal rejected, nosniff + inline", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/media/static-pic.jpg", env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "image/jpeg");
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(res.headers.get("Content-Disposition"), /^inline/);
  assert.equal((await get("/media/%2e%2e%2fsecret.txt", env)).status, 404);
  assert.equal((await get("/media/missing.jpg", env)).status, 404);
  assert.equal((await get("/media/", env)).status, 404);
});

test("robots.txt falls back to a dynamic file pointing at the sitemap", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/robots.txt", env);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Sitemap: https:\/\/wpfy\.org\/sitemap\.xml/);
});

test("admin is fail-closed (404) when Access is unconfigured, on preview, or on workers.dev", async () => {
  const db = makeDb();
  // Unconfigured env (empty ACCESS_*)
  const unconfigured = makeEnv(db);
  for (const p of ["/admin", "/admin/", "/admin/app.js", "/admin/app.css", "/api/admin/me", "/api/admin/posts", "/api/admin/media", "/api/admin/anything"]) {
    const res = await get(p, unconfigured);
    assert.equal(res.status, 404, `unconfigured ${p}`);
    assert.equal(await res.text(), "Not Found");
  }
  // Valid config + valid token, but workers.dev host
  const wd = await handleRequest(new Request("https://wpfy-website.workers.dev/admin/", { headers: adminHeaders }), adminEnv(db), adminDeps);
  assert.equal(wd.status, 404);
  const wdApi = await handleRequest(new Request("https://wpfy-website.workers.dev/api/admin/me", { headers: adminHeaders }), adminEnv(db), adminDeps);
  assert.equal(wdApi.status, 404);
  // Preview environment
  const prev = await get("/admin/", adminEnv(db, { ENVIRONMENT: "preview" }), { headers: adminHeaders, deps: adminDeps });
  assert.equal(prev.status, 404);
  // Missing / invalid token
  assert.equal((await get("/admin/", adminEnv(db), { deps: adminDeps })).status, 404);
  assert.equal((await get("/api/admin/me", adminEnv(db), { headers: { "Cf-Access-Jwt-Assertion": "bad" }, deps: adminDeps })).status, 404);
  // Configured but no verifier injected (real JWKS path) with bogus token -> 404
  assert.equal((await get("/admin/", adminEnv(db), { headers: { "Cf-Access-Jwt-Assertion": "a.b.c" } })).status, 404);
  // No admin data leaks in 404s
  const leak = await (await get("/api/admin/posts", unconfigured)).text();
  assert.doesNotMatch(leak, /how-to-add-swap|owner@example/);
});

test("admin SPA and API work behind a verified Access identity", async () => {
  const db = makeDb();
  const env = adminEnv(db);
  const page = await get("/admin/", env, { headers: adminHeaders, deps: adminDeps });
  assert.equal(page.status, 200);
  assert.match(page.headers.get("Content-Security-Policy"), /script-src 'self'/);
  assert.equal(page.headers.get("Cache-Control"), "no-store");
  assert.equal(page.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.match(await page.text(), /\/admin\/app\.js/);
  const js = await get("/admin/app.js", env, { headers: adminHeaders, deps: adminDeps });
  assert.equal(js.status, 200);
  assert.match(js.headers.get("Content-Type"), /javascript/);
  assert.equal((await get("/admin", env, { headers: adminHeaders, deps: adminDeps })).status, 301);
  assert.equal((await get("/admin/unknown", env, { headers: adminHeaders, deps: adminDeps })).status, 404);

  const me = await get("/api/admin/me", env, { headers: adminHeaders, deps: adminDeps });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { email: "owner@example.com", name: "Owner", admin: true });

  const list = await (await get("/api/admin/posts", env, { headers: adminHeaders, deps: adminDeps })).json();
  assert.equal(list.posts.length, 5);
  assert.ok(list.posts[0].slug);

  // CSRF: missing custom header / cross-origin rejected
  const noHeader = await handleRequest(new Request(ORIGIN + "/api/admin/posts", { method: "POST", headers: { ...adminHeaders, "Content-Type": "application/json" }, body: "{}" }), env, adminDeps);
  assert.equal(noHeader.status, 403);
  const crossOrigin = await adminJson("/api/admin/posts", env, "POST", {}, { Origin: "https://evil.example" });
  assert.equal(crossOrigin.status, 403);
  const badCt = await handleRequest(new Request(ORIGIN + "/api/admin/posts", { method: "POST", headers: { ...adminHeaders, "X-WPFY-Admin": "1", "Content-Type": "text/plain" }, body: "{}" }), env, adminDeps);
  assert.equal(badCt.status, 415);

  // Validation errors
  const invalid = await adminJson("/api/admin/posts", env, "POST", { title: "", slug: "Bad Slug" });
  assert.equal(invalid.status, 400);
  assert.ok((await invalid.json()).error);
  const conflict = await adminJson("/api/admin/posts", env, "POST", { title: "Dup", slug: "how-to-add-swap-space-on-ubuntu-18-04", content_html: "<p>x</p>" });
  assert.equal(conflict.status, 409);

  // Create a draft with hostile content
  const created = await adminJson("/api/admin/posts", env, "POST", {
    title: "New <script>alert(1)</script> Post",
    slug: "new-post",
    excerpt: "Fresh",
    content_html: '<h2>Hi</h2><p onclick="x()">Body</p><script>steal()</script><img src="/media/static-pic.jpg">',
    status: "draft",
    date: "2025-06-01T12:00",
    categories: "Guides, News",
    tags: "a, b",
  });
  assert.equal(created.status, 201);
  const createdPost = (await created.json()).post;
  assert.equal(createdPost.status, "draft");
  assert.doesNotMatch(createdPost.content_html, /script|onclick/i);
  assert.equal(createdPost.date, "2025-06-01T12:00:00.000Z");
  const id = createdPost.id;
  // Draft is not public
  assert.equal((await get("/new-post/", env)).status, 404);
  assert.doesNotMatch(await (await get("/blog/", env)).text(), /New &lt;script/);

  // Preview endpoint renders unsaved HTML, sandbox-safe & noindex
  const preview = await adminJson("/api/admin/preview", env, "POST", { title: "Preview title", slug: "new-post", content_html: "<p>Preview body</p><script>x()</script>", status: "published" });
  assert.equal(preview.status, 200);
  const previewHtml = (await preview.json()).html;
  assert.match(previewHtml, /Preview body/);
  assert.match(previewHtml, /noindex, nofollow/);
  assert.doesNotMatch(previewHtml, /<script>x\(\)<\/script>/);

  // Publish via PUT, then public page appears
  const updated = await adminJson(`/api/admin/posts/${id}`, env, "PUT", {
    title: "New Post Live",
    slug: "new-post",
    excerpt: "Fresh",
    content_html: "<p>Published body</p>",
    status: "published",
    date: "2025-06-01T12:00",
    categories: ["Guides"],
    tags: ["a"],
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).redirectCreated, false);
  const live = await get("/new-post/", env);
  assert.equal(live.status, 200);
  assert.match(await live.text(), /Published body/);

  // Changing a published post's slug creates a 301 redirect from the old URL
  const moved = await adminJson(`/api/admin/posts/${id}`, env, "PUT", { title: "New Post Live", slug: "new-post-moved", content_html: "<p>Published body</p>", status: "published", date: "2025-06-01T12:00" });
  assert.equal(moved.status, 200);
  assert.equal((await moved.json()).redirectCreated, true);
  const old = await get("/new-post/", env);
  assert.equal(old.status, 301);
  assert.equal(old.headers.get("Location"), "/new-post-moved/");
  assert.equal((await get("/new-post-moved/", env)).status, 200);
  // Slug conflict on update
  const dup = await adminJson(`/api/admin/posts/${id}`, env, "PUT", { title: "X", slug: "new-post-moved", status: "published" });
  assert.equal(dup.status, 200); // same slug for same post is fine
  const conflict2 = await adminJson(`/api/admin/posts/${id}`, env, "PUT", { title: "X", slug: "how-to-add-swap-space-on-ubuntu-18-04", status: "published" });
  assert.equal(conflict2.status, 409);

  // Unpublish hides it again
  const unpub = await adminJson(`/api/admin/posts/${id}`, env, "PUT", { title: "New Post Live", slug: "new-post-moved", content_html: "<p>Published body</p>", status: "draft", date: "2025-06-01T12:00" });
  assert.equal(unpub.status, 200);
  assert.equal((await get("/new-post-moved/", env)).status, 404);

  // Delete
  const del = await adminJson(`/api/admin/posts/${id}`, env, "DELETE");
  assert.equal(del.status, 200);
  assert.equal((await adminJson(`/api/admin/posts/${id}`, env, "GET")).status, 404);
});

test("admin media library: upload, serve, list, delete with in-use guard, static protected", async () => {
  const db = makeDb();
  const env = adminEnv(db);

  // Upload valid PNG
  const up = await adminJson("/api/admin/media", env, "POST", { filename: "My Screenshot.png", content_type: "image/png", data_base64: PNG_B64, alt_text: "Screenshot" });
  assert.equal(up.status, 201);
  const media = (await up.json()).media;
  assert.match(media.filename, /^my-screenshot-[0-9a-f]{8}\.png$/);
  assert.equal(media.storage, "upload");
  // Reject SVG and mismatched magic
  assert.equal((await adminJson("/api/admin/media", env, "POST", { filename: "x.svg", content_type: "image/svg+xml", data_base64: "PHN2Zz4=" })).status, 400);
  assert.equal((await adminJson("/api/admin/media", env, "POST", { filename: "x.jpg", content_type: "image/jpeg", data_base64: PNG_B64 })).status, 400);

  // Public media route serves the uploaded bytes from D1
  const served = await get(`/media/${media.filename}`, env);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("Content-Type"), "image/png");
  assert.equal(served.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(served.headers.get("Content-Disposition"), /^inline/);
  assert.match(served.headers.get("Cache-Control"), /immutable/);
  assert.equal((await served.arrayBuffer()).byteLength, 12);

  // List includes uploads + bundled static media
  const list = await (await adminJson("/api/admin/media", env, "GET")).json();
  assert.ok(list.media.some((m) => m.filename === media.filename));
  assert.ok(list.media.some((m) => m.storage === "static"));
  const staticItem = list.media.find((m) => m.storage === "static");

  // Static media cannot be deleted
  assert.equal((await adminJson(`/api/admin/media/${staticItem.id}`, env, "DELETE")).status, 403);

  // In-use guard: create post referencing upload, delete -> 409, force -> ok
  const post = await adminJson("/api/admin/posts", env, "POST", { title: "Uses image", slug: "uses-image", content_html: `<p><img src="/media/${media.filename}" alt="x"></p>`, status: "draft" });
  assert.equal(post.status, 201);
  const blocked = await adminJson(`/api/admin/media/${media.id}`, env, "DELETE");
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).inUse, 1);
  const forced = await adminJson(`/api/admin/media/${media.id}?force=1`, env, "DELETE");
  assert.equal(forced.status, 200);
  assert.equal((await get(`/media/${media.filename}`, env)).status, 404);
});

test("non-GET public requests are rejected", async () => {
  const env = makeEnv(makeDb());
  const res = await get("/blog/", env, { method: "POST" });
  assert.equal(res.status, 405);
});

test("admin UI assets are embedded and in sync with admin/ sources", async () => {
  const mod = await import("../worker/admin-ui.js");
  for (const [file, key] of [["admin/index.html", "ADMIN_HTML"], ["admin/app.css", "ADMIN_CSS"], ["admin/app.js", "ADMIN_JS"]]) {
    const src = readFileSync(join(SITE_DIR, file), "utf8");
    assert.equal(mod[key], src, `${key} out of sync — run npm run build:admin`);
  }
});
