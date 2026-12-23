// Shared test helpers: real SQLite-backed D1 adapter, fake ASSETS binding, fixtures.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");

class Statement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.params = [];
  }
  bind(...params) {
    this.params = params;
    return this;
  }
  async all() {
    const rows = this.db.prepare(this.sql).all(...this.params);
    return { results: rows.map((r) => ({ ...r })), success: true };
  }
  async first() {
    const row = this.db.prepare(this.sql).get(...this.params);
    return row ? { ...row } : null;
  }
  async run() {
    const info = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { last_row_id: Number(info.lastInsertRowid), changes: Number(info.changes) } };
  }
}

export class D1Adapter {
  constructor(db) {
    this.db = db;
  }
  prepare(sql) {
    return new Statement(this.db, sql);
  }
}

export function makeDb({ withSeed = true, withFixtures = false } = {}) {
  const db = new DatabaseSync(":memory:");
  const schema = readFileSync(join(SITE_DIR, "migrations/0001_schema.sql"), "utf8");
  db.exec(schema);
  if (withSeed) {
    const seed = readFileSync(join(SITE_DIR, "migrations/0002_seed.sql"), "utf8");
    db.exec(seed);
  }
  if (withFixtures) {
    db.exec(`
      INSERT OR IGNORE INTO posts (legacy_id, slug, title, excerpt, content_html, status, date, modified, author_name, author_slug, categories_json, tags_json, featured_image_json, seo_json, created_at, updated_at)
      VALUES
      (9001, 'draft-secret', 'Draft <script>alert(1)</script>', 'Draft excerpt', '<p>Draft body</p>', 'draft', '2024-01-01T00:00:00.000Z', '2024-01-01T00:00:00.000Z', 'WPFY', 'wpfy', '[]', '[]', NULL, '{}', '2024-01-01T00:00:00.000Z', '2024-01-01T00:00:00.000Z'),
      (9002, 'xss-title-post', 'Hello <script>alert(2)</script> "World" & Co', 'Excerpt with <b>tags</b>', '<p>Safe body with <img src="/media/photo.jpg" alt="A photo" onerror="alert(3)"></p>', 'published', '2024-02-02T10:30:00.000Z', '2024-02-03T10:30:00.000Z', 'Alice <b>', 'alice', '[{"name":"Guides","slug":"guides"}]', '["docker","security"]', '{"local":"/media/photo.jpg","alt":"Cover","width":1200,"height":630,"original_url":null}', '{"title":"Custom SEO Title","description":"Custom meta description","canonical":"https://wpfy.org/xss-title-post/","og_image":""}', '2024-02-02T10:30:00.000Z', '2024-02-03T10:30:00.000Z');
    `);
  }
  return new D1Adapter(db);
}

export function makeAssets(extraFiles = {}) {
  const files = {
    "/": { type: "text/html", body: "<!doctype html><title>Home</title><h1>WPFY Home</h1>" },
    "/install/": { type: "text/html", body: "<!doctype html><title>Install</title>" },
    "/about-us/": { type: "text/html", body: "<!doctype html><title>About</title>" },
    "/assets/css/site.css": { type: "text/css", body: "body{}" },
    "/media/static-pic.jpg": { type: "image/jpeg", body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) },
    ...extraFiles,
  };
  return {
    async fetch(request) {
      const u = new URL(request.url);
      const f = files[u.pathname];
      if (!f) return new Response("Not Found", { status: 404 });
      return new Response(f.body, { status: 200, headers: { "Content-Type": f.type } });
    },
  };
}

export function makeEnv(db, overrides = {}) {
  return {
    DB: db,
    ASSETS: makeAssets(),
    ENVIRONMENT: "production",
    ACCESS_TEAM_DOMAIN: "",
    ACCESS_AUD: "",
    ACCESS_ALLOWED_EMAILS: "",
    ...overrides,
  };
}

export const MOCK_AUTH_ENV = {
  ACCESS_TEAM_DOMAIN: "wpfy-test.cloudflareaccess.com",
  ACCESS_AUD: "aud-tag-123",
  ACCESS_ALLOWED_EMAILS: "",
};

export function b64url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function makeSigningKey(kid = "test-kid") {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"]
  );
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const jwk = { kty: publicJwk.kty, n: publicJwk.n, e: publicJwk.e, kid, alg: "RS256", use: "sig" };
  async function sign(claims, headerOverrides = {}) {
    const header = { alg: "RS256", typ: "JWT", kid, ...headerOverrides };
    const h = b64url(new TextEncoder().encode(JSON.stringify(header)));
    const p = b64url(new TextEncoder().encode(JSON.stringify(claims)));
    const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(`${h}.${p}`));
    return `${h}.${p}.${b64url(new Uint8Array(sig))}`;
  }
  return { jwk, sign };
}
