# WPFY website + CMS

The WPFY site is a Cloudflare Worker with static assets and a D1 database. It serves the marketing pages, the migrated blog at its original permalinks, an RSS feed and sitemap, and a small browser CMS for the site owner.

- **Public site:** `https://wpfy.org/` (static pages from `public/`), blog at `/blog/`, posts at `/<slug>/`, feed at `/feed/`, sitemap at `/sitemap.xml`.
- **CMS:** `https://wpfy.org/admin/` — protected by Cloudflare Access; unavailable (404) everywhere else, including the `*.workers.dev` preview.
- **Deploy guide:** see [`DEPLOY.md`](./DEPLOY.md).

---

## For the site owner: using the CMS

### Signing in

1. Open `https://wpfy.org/admin/` in a modern browser.
2. Cloudflare Access asks you to verify your email (one-time code or your configured identity provider). There is no separate CMS password.
3. After verification you land on the **Posts** screen. Your email is shown in the top-right corner.

If you see **"Admin unavailable"**, the CMS is not enabled on that address — admin only works on the production domain (`wpfy.org`) once Cloudflare Access is configured. On the `*.workers.dev` preview, admin is always off by design.

### Writing a post

1. Click **+ New post**.
2. **Title** — the slug (URL) is suggested automatically. You can edit it; use lowercase letters, numbers and hyphens. Changing the slug of an already-published post offers a 301 redirect from the old URL automatically when you save.
3. **Excerpt** — one or two sentences shown on the blog list, RSS feed and search results. Optional (the start of the content is used if left empty).
4. **Content** — type directly in the editor and use the toolbar:
   - `H2` / `H3` for section headings, `¶` to go back to normal text
   - **B** bold, *I* italic
   - bulleted / numbered lists, quote, code block, horizontal divider
   - **Link** — enter `https://…`, `mailto:…` or a path like `/install/`
   - **Image** — choose from the Media library or upload a new image
   - **View HTML** — advanced: edit the raw HTML. Anything unsafe (scripts, event handlers, iframes, non-media image URLs) is removed when you save.
   - Pasting text inserts it as plain text so formatting from Word or web pages does not leak in.
5. **Details** (right column): publish date (UTC — keep the original date when editing imported posts), author, categories and tags (comma-separated).
6. **Featured image**: *Choose / upload*, or paste a `/media/…` URL. Add a short **alt text** describing the image for accessibility.
7. **Search & social (SEO)**: optional SEO title, meta description (aim for ≤ 160 characters; hard limit 320) and a social share image (defaults to the featured image).
8. **Save draft** keeps it private. **Publish** makes it live immediately. While editing a published post, the primary button becomes **Update published post** and **Unpublish** moves it back to drafts.
9. **Preview** opens a sandboxed preview of the current (even unsaved) content, marked `noindex`. **View live ↗** opens the public page.

### What happens when you publish

- The post appears on `/blog/` (newest first, 10 per page), at `https://wpfy.org/<slug>/`, in `/feed/` (RSS) and in `/sitemap.xml` — all generated automatically.
- Drafts never appear on any public route.
- Unpublishing removes it from the blog, feed, sitemap and its public URL (returns 404).
- Deleting is permanent and asks for confirmation; the public URL stops working. Create a redirect first if you need the old URL to keep working.

### Media library

- Open the **Media** tab. You can upload JPEG, PNG, WebP, GIF or AVIF images up to **1 MB** each. SVG uploads are not accepted for security.
- If an image is too large, resize it to about 1600 px wide and save as JPEG or WebP, then upload again.
- **Copy URL** copies the `/media/<filename>` path. **Bundled** images are the migrated WordPress images shipped with the site and cannot be deleted; **Uploaded** images can be deleted (you will be warned if a post still uses one).
- Uploaded media is stored in the D1 database; migrated media is served as static files from `/media/`.

### Common questions

| Symptom | Cause / fix |
| --- | --- |
| `/admin/` returns 404 on `wpfy.org` | Access is not configured in the deployed Worker (`ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` empty or placeholder), the JWT header is missing, or you are on `*.workers.dev` / a preview environment. See `DEPLOY.md` §6. |
| "Access denied" after signing in | Your email is not in the Access policy (or not in `ACCESS_ALLOWED_EMAILS` if that optional allowlist is set). Ask the owner to add it. |
| "Image is larger than the 1 MB upload limit" | Compress or resize the image, then upload again. |
| "The slug … is already used by another post" | Pick a different slug; each post needs a unique URL. |
| "Slug must use lowercase letters, numbers and single hyphens" | Remove spaces, underscores, slashes and double hyphens. Reserved words like `blog`, `admin`, `install`, `legal` cannot be used. |
| Preview looks unstyled | The preview iframe loads `/assets/css/site.css` from the live site; check you are on the production or preview domain, not `file://`. |
| Old URL after changing a slug | The CMS creates a 301 redirect automatically for published posts when the slug changes. |

---

## Architecture

```
site/
├─ admin/                 Admin SPA sources (vanilla HTML/CSS/JS, no dependencies)
├─ content/               Migrated content: posts.json, pages.json, redirects.json, media/, media-manifest.json
├─ migrations/
│  ├─ 0001_schema.sql     posts, media, redirects, settings
│  └─ 0002_seed.sql       Generated seed (INSERT OR IGNORE) from content/
├─ public/                Static assets: index.html, install/, legal/, about-us/, contact/, media/, assets/, _headers, robots.txt
├─ scripts/
│  ├─ seed.mjs            content/* -> migrations/0002_seed.sql + public/media/* + sitemap settings
│  └─ build-admin.mjs     admin/* -> worker/admin-ui.js
├─ tests/                 node:test suite (real SQLite-backed D1 adapter, WebCrypto JWT tests)
├─ worker/
│  ├─ index.mjs           Router: static assets, blog, posts, media, feed, sitemap, redirects, admin guard
│  ├─ auth.js    Cloudflare Access JWT verification (RS256 via WebCrypto, JWKS cache)
│  ├─ admin-api.js        /api/admin/* JSON API (CSRF header + Origin checks, validation, parameterized SQL)
│  ├─ admin-ui.js         Generated bundle of admin/* served only behind auth
│  ├─ render.js           SSR layout, header/footer mirrored from homepage, blog list, post, 404
│  ├─ feeds.js            RSS 2.0 + XML sitemap
│  ├─ sanitize.js         Allowlist HTML sanitizer
│  ├─ validate.js         Post/media input validation (limits, magic bytes, slug rules)
│  └─ util.js             Slugs, UTC dates, escaping, row mapping
├─ cloudflare.config.ts   cf CLI config (primary)
├─ wrangler.config.ts     cf/Wrangler build config (assets directory)
├─ wrangler.jsonc         Wrangler fallback config
└─ package.json           devDependencies: cf, wrangler; scripts: test, build, seed, deploy
```

### Routes

| Route | Behaviour |
| --- | --- |
| `/`, `/install/`, `/about-us/`, `/contact/`, `/legal/*`, assets | Static files via `ASSETS` binding (Worker runs first for everything and wraps headers). |
| `/blog/`, `/blog/page/:n/` | Published posts, newest first, 10/page, empty state, pagination. `/blog` → 301 `/blog/`. |
| `/<slug>/` | Published post by slug (draft → 404). `/<slug>` → 301 to trailing slash. Canonical, OG/Twitter, JSON-LD BlogPosting + BreadcrumbList. |
| `/feed/`, `/rss.xml` | RSS 2.0 (`application/rss+xml`), original dates, `dc:creator`, categories. `/feed` → 301 `/feed/`. |
| `/sitemap.xml` | Static pages (from `settings.sitemap_static`) + published posts with `lastmod`. `/wp-sitemap.xml` → 301. |
| `/media/<filename>` | Uploaded media from D1 (base64) first, else static `public/media/`. Filename validated; `inline`, ETag, `nosniff`. |
| `/wp-content/uploads/**/<file>` | 301 to `/media/<file>`. |
| `/?p=<legacy_id>` | 301 to the post's current permalink if published. |
| Other paths | Static asset if it exists, else published post slug, else `redirects` table (301/302/307/308/410; targets must be site-relative or `https://wpfy.org/...`), else branded 404. |
| `/admin`, `/admin/*`, `/api/admin/*` | **Only** after Access verification; otherwise 404. |

### Security model

- **Admin fail-closed.** `authorizeAdmin()` requires: `ENVIRONMENT !== "preview"`; hostname not ending in `.workers.dev`; non-placeholder `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`; a `Cf-Access-Jwt-Assertion` header; and a valid RS256 JWT signed by the team's Access JWKS with matching `iss`, `aud`, `exp`/`nbf` (5 s clock skew), and optional `ACCESS_ALLOWED_EMAILS` match. Any failure → plain `404 Not Found` for both UI and API, with no data leakage. There is no password, fallback token, or dev bypass.
- **Defense in depth:** Cloudflare Access sits in front of `/admin*` and `/api/admin*` on the production zone; the Worker independently verifies the JWT.
- **Admin CSRF:** mutations require `X-WPFY-Admin: 1`, `Content-Type: application/json`, and same-origin `Origin`/`Sec-Fetch-Site`. No CORS headers are emitted.
- **XSS:** all DB fields are HTML-escaped in SSR templates; JSON-LD is escaped for `<script>` contexts; post HTML is sanitized on save, on seed, and again on render (allowlist tags/attributes, `/media/...` images only, no event handlers/`javascript:`/iframes/scripts/forms/SVG). Uploaded files are checked by declared type, magic bytes, and 1 MiB size limit; SVG is rejected.
- **SQL injection:** every query uses D1 prepared statements with bound parameters.
- **Open redirects:** redirect targets must start with a single `/` (not `//`) or `https://wpfy.org/`; seed drops anything else.
- **Headers:** CSP (see `DEPLOY.md` §10; admin `script-src 'self'`, no inline scripts), `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, `Permissions-Policy`, COOP. Admin responses: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`.
- **Secrets:** none stored in the repo or required by the Worker. Do not add API tokens or `.dev.vars` to git (`.gitignore` covers `.dev.vars`, `.env`, `.cloudflare/`, `node_modules/`).

### Tests

```bash
cd site
npm test        # node --test tests/*.test.mjs
```

Covers the sanitizer, slug/date/input validation, media upload checks, Access guard fail-closed cases (unconfigured, preview, workers.dev, missing/invalid token) and real RS256 signature verification with an injected JWKS, blog/post/404 rendering, draft hiding, XSS escaping, RSS/sitemap structure, redirects (including open-redirect rejection and `?p=` legacy links), admin CRUD/CSRF/media flows, and seed SQL application against real SQLite.

### Backup

See `DEPLOY.md` §9. The source of truth for migrated posts is `content/` + `migrations/0002_seed.sql`; CMS edits and uploads live in D1 and should be exported periodically.
