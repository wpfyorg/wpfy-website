import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSeed, normalizeDate, sqlStr, normalizeCategories, normalizeTags } from "../scripts/seed.mjs";
import { makeDb, SITE_DIR } from "./helpers.mjs";

test("seed SQL applies cleanly to SQLite and populates the migrated content", () => {
  const db = makeDb({ withSeed: true });
  const posts = db.db.prepare("SELECT slug, status, date, legacy_id, author_name FROM posts ORDER BY date DESC").all();
  assert.equal(posts.length, 5);
  for (const p of posts) {
    assert.equal(p.status, "published");
    assert.ok(p.legacy_id > 0);
    assert.ok(!Number.isNaN(new Date(p.date).getTime()));
    assert.ok(p.author_name);
  }
  const redirects = db.db.prepare("SELECT path, target, status FROM redirects").all();
  assert.ok(redirects.length >= 5);
  const testing = redirects.find((r) => r.path === "/testing/");
  assert.equal(testing.target, "/");
  assert.equal(testing.status, 301);
  // No redirect may shadow one of the five post permalinks.
  const postPaths = new Set(posts.map((p) => `/${p.slug}/`));
  for (const r of redirects) assert.equal(postPaths.has(r.path), false, `redirect shadows post ${r.path}`);
  const media = db.db.prepare("SELECT COUNT(*) AS n FROM media WHERE storage = 'static'").get();
  assert.ok(media.n >= 20);
  const setting = db.db.prepare("SELECT value FROM settings WHERE key = 'sitemap_static'").get();
  assert.ok(JSON.parse(setting.value).includes("/blog/"));
});

test("buildSeed is tolerant of missing fields and odd shapes", () => {
  const sql = buildSeed({
    posts: [
      { title: "Only a title" },
      { slug: "Second Post", title: "Second", date: "2024-01-02", categories: "Guides, Docker", tags: "a,b", author: "Bob", featured_image: "/media/x.jpg" },
      { slug: "bad slug!!", title: "Sanitized slug", date: "not a date" },
      null,
      "garbage",
    ],
    redirects: { redirects: { "/old/": { to: "/new/", status: 301 }, "/gone/": { to: "/", status: 410 }, "/evil/": { to: "https://evil.com/", status: 301 }, "/js/": { to: "javascript:alert(1)", status: 301 } } },
    mediaFiles: [{ filename: "a.jpg", content_type: "image/jpeg", size_bytes: 10 }],
    pages: [{ slug: "about-us" }],
  });
  assert.match(sql, /'only-a-title'/);
  assert.match(sql, /'second-post'/);
  assert.match(sql, /'bad-slug'/);
  assert.match(sql, /'\/old\/', '\/new\/'/);
  assert.match(sql, /'\/gone\/', '', 410/);
  assert.doesNotMatch(sql, /evil\.com/);
  assert.doesNotMatch(sql, /javascript:/);
  assert.match(sql, /'a\.jpg'/);
  assert.doesNotMatch(sql, /garbage/);
  // And it executes.
  const db = makeDb({ withSeed: false });
  db.db.exec(sql);
  assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM posts").get().n, 3);
});

test("seed helpers: sqlStr, dates, categories, tags", () => {
  assert.equal(sqlStr("it's"), "'it''s'");
  assert.equal(sqlStr(null), "NULL");
  assert.equal(sqlStr("a\u0000b"), "'ab'");
  assert.equal(normalizeDate("2023-02-17T02:19:33"), "2023-02-17T02:19:33.000Z");
  assert.ok(!Number.isNaN(new Date(normalizeDate("garbage")).getTime()));
  assert.deepEqual(normalizeCategories([{ name: "Guides", slug: "guides" }, "Guides", "Docker"]), [{ name: "Guides", slug: "guides" }, { name: "Docker", slug: "docker" }]);
  assert.deepEqual(normalizeTags(["a", "A", "b", ""]), ["a", "b"]);
});

test("generated seed file is in sync with content (rerun `npm run seed` if this fails)", () => {
  const onDisk = readFileSync(join(SITE_DIR, "migrations/0002_seed.sql"), "utf8");
  const postsJson = JSON.parse(readFileSync(join(SITE_DIR, "content/posts.json"), "utf8"));
  for (const p of postsJson) assert.match(onDisk, new RegExp(`'${p.slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}'`), `seed missing post ${p.slug}`);
});
