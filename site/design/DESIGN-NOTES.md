# WPFY site — design notes & blog class contract

Owner: design/site sub-agent. Scope: `site/public/index.html`, `site/public/404.html`, `site/public/assets/css/site.css`, `site/public/assets/js/site.js`, `site/public/assets/img/**`, this file.

## 1. Direction

Light, bright hosting-site energy (blue → violet → coral accents, friendly infrastructure illustration, icon feature cards, command deck, two-option comparison cards, CTA band, FAQ) translated into WPFY's own product truth: an open-source WordPress control panel + CLI for Ubuntu VPS, one Docker Compose stack per site, panel on your server, optional Cloudflare dashboard in **Preview**.

- No copied Hostogo assets, CSS, fonts, or markup. Hostogo was only inspected for section rhythm.
- No invented stats, logos, prices, testimonials, reviews, or fake blog posts.
- Real panel screenshots were copied from the WPFY panel screenshot set into `assets/img/panel/`; nothing hotlinks external or private paths.
- Honest framing throughout: beta/RC, "not for untrusted tenants", no independent audit, no migration of host-installed WordPress, Cloudflare dashboard = Preview / existing-dashboard enrollment, agent on `main` (not in the v1.0.0 installer), WordPress traffic always runs on the user's VPS.

## 2. Color tokens (`:root` in `site.css`)

| Token | Value | Use |
| --- | --- | --- |
| `--ink` | `#0e1424` | Headings, primary text |
| `--ink-2` | `#26304d` | Body copy on white |
| `--muted` | `#56627d` | Secondary copy (≥ 5.5:1 on white/canvas) |
| `--canvas` | `#f6f8fd` | Soft section bands |
| `--surface` | `#ffffff` | Cards, white sections |
| `--surface-soft` | `#eef2fb` | Chips, icon wells, code inline |
| `--line` / `--line-strong` | `#dfe5f2` / `#c8d2e8` | Borders, dividers |
| `--blue` / `--blue-600` / `--blue-50` | `#1863dc` / `#1252ba` / `#eaf1ff` | Primary actions, links, focus ring |
| `--violet` / `--violet-700` / `--violet-50` | `#6d4aff` / `#5b21b6` / `#f1edff` | Secondary accent, tags, quotes |
| `--coral` / `--coral-600` / `--coral-50` | `#ff7759` / `#d9482a` / `#fff1ec` | Warm accent, beta/preview badges |
| `--navy` / `--navy-2` | `#0b1430` / `#121d42` | Dark sections, deck, footer |
| `--on-dark` / `--on-dark-muted` | `#f4f6ff` / `#a9b6d9` | Text on dark |
| `--green`, `--amber` (+ `-50`) | `#0e8a5f`, `#9a5b06` | Check icons, success/warn callouts |

Fonts: **Space Grotesk** (display) + **Inter** (body) from Google Fonts with system fallbacks; code uses a system monospace stack (`--font-mono`). No icon fonts, no CSS/JS frameworks.

Focus ring: 3px `--blue` with 3px offset; switches to `#ffd166` on dark surfaces (`.section--dark`, `.cta-band`, `.site-footer`, `.deck`). Motion is disabled under `prefers-reduced-motion: reduce` (reveals, floats, hovers, smooth scroll).

## 3. Shared page skeleton (homepage + blog + 404)

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>…</title>
  <meta name="description" content="…">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&amp;family=Space+Grotesk:wght@500;600;700&amp;display=swap">
  <link rel="stylesheet" href="/assets/css/site.css">
  <script>document.documentElement.classList.add('js');</script>
</head>
<body>
  <a class="skip-link" href="#main">Skip to content</a>
  <!-- optional .announce -->
  <header class="site-header" data-header> … </header>
  <main id="main"> … </main>
  <footer class="site-footer"> … </footer>
  <script src="/assets/js/site.js" defer></script>
</body>
</html>
```

Always use root-relative `/assets/...` paths. The `js` class is optional on blog pages: without it, FAQ answers and reveal elements stay visible (no-JS fallback).

### Header contract (required attributes for `site.js`)

Copy the `<header>` block from `site/public/index.html` verbatim. The JS hooks are:

- `[data-header]` → toggles `.is-scrolled` on scroll.
- `[data-nav-toggle]` with `aria-controls="site-nav"` and `aria-expanded` → toggles `.is-open` on `#site-nav` and `.nav-open` on `<body>`.
- `#site-nav` must be the `<nav>` inside `.site-header__inner`.

Structure: `.site-header > .container.site-header__inner > .brand + nav#site-nav.site-nav (ul.nav-list > li > a.nav-link, div.nav-cta > a.btn) + div.site-header__cta + button.nav-toggle`. The mobile menu shows at ≤ 1060px; `.nav-cta` is the mobile CTA pair, `.site-header__cta` the desktop pair. On blog pages, mark the Blog link `aria-current="page"` where appropriate.

Header CTAs (must stay): primary **Install with Cloudflare** → `/install/`; secondary **View on GitHub** → `https://github.com/wpfyorg/wpfy`.

### Announcement bar

`.announce > .container.announce__inner > .announce__badge + text + a`. Optional on blog pages. Text: "WPFY is beta / RC software — test on a fresh VPS before production."

### Footer contract

`.site-footer > .container > .footer-grid > .footer-brand (img `/assets/img/wpfy-logo-dark.svg`, .footer-tagline, .footer-status > .pill) + 4 × nav.footer-col (h2.footer-title + ul.footer-links > li > a)`, then `.footer-bottom` with `[data-year]` span. Footer column titles are `<h2>` inside `<nav aria-label="…">`; they are styled small and do not compete with page headings. Keep the legal links to existing `/legal/<slug>/` pages only: `privacy`, `terms`, `cookies`, `refund`, `disclaimer`, `dmca`, `community`, `affiliate-disclosure` (also existing: `services-terms`, `comparison-methodology`).

### Verified external URLs (do not add docs deep links)

`https://docs.wpfy.org` (root only — deep paths without `.html` return 404), `https://github.com/wpfyorg/wpfy`, `/releases`, `/releases/tag/v1.0.0`, `/blob/main/CONTRIBUTING.md`, `/blob/main/SECURITY.md`, `/blob/main/LICENSE`, `/issues`, `https://forum.wpfy.org`. Internal: `/`, `/install/`, `/blog/`, `/<slug>/`, `/legal/<slug>/`, `/about-us/`, `/contact/`.

## 4. Homepage sections built (`index.html`)

1. Announcement bar (beta/RC) + sticky header with logo, 6 nav links, "View on GitHub" + "Install with Cloudflare".
2. Hero: H1 "WordPress infrastructure, on your own VPS.", honest subcopy, CTA pair, 3 fact chips, custom inline-SVG-free illustration `assets/img/hero-infrastructure.svg` (Cloudflare edge in preview → outbound HTTPS poll → Ubuntu VPS → Docker Compose site cards) with the real `wpfy-sites.png` panel screenshot layered in a white frame plus two floating HTML chips.
3. Stack strip: Ubuntu 24.04 · Docker Engine & Compose · Traefik · Nginx · MariaDB · Redis · Let's Encrypt · WP-CLI.
4. `#product` — 9 feature cards (sites, PHP per site, HTTPS, Redis/FastCGI cache, WP-CLI, backups, accounts/TOTP/SFTP, firewall/fail2ban, diagnostics/logs).
5. `#commands` — "From bare Ubuntu to a live WordPress site" with a dark command deck showing the real v1.0.0 install, `wpfy stack …`, `wpfy site create …` commands.
6. `#panel-options` — comparison cards: "Built-in local panel" (Single VPS) vs "Cloudflare dashboard" (Preview, Workers + D1, outbound polling, existing-dashboard invitation).
7. `#architecture` — CSS/HTML architecture diagram (Visitors → Traefik rail → 3 site stacks with web container + private network → optional preview dashboard) + 4 numbered points.
8. `#panel` — 6 real screenshots in `.gallery-grid` with captions and the demo/degraded disclaimer; each opens full size in a new tab.
9. CTA band: "Bring your own server. Keep your WordPress." + `/install/` + docs + fine print that the Cloudflare dashboard is optional/Preview and WordPress traffic goes to the VPS.
10. `#boundaries` — dark section, 6 honest-limitation cards + link to v1.0.0 release notes.
11. `#faq` — 8-question accordion + forum help card.
12. `#blog` — teaser card linking `/blog/` (no fabricated post titles).
13. Footer: brand, Product, Resources, Project, Legal columns, copyright + beta note.

## 5. Blog page contract (Worker-rendered `/blog/` and `/<slug>/`)

### 5.1 Listing page (`/blog/`)

```html
<main id="main">
  <section class="page-hero">
    <div class="container">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li aria-current="page">Blog</li>
        </ol>
      </nav>
      <span class="eyebrow">Blog</span>
      <h1 class="page-title">Notes from the stack</h1>
      <p class="page-lede">Release notes, architecture write-ups, and honest notes on running WordPress on your own VPS.</p>
    </div>
  </section>

  <section class="section section--tight">
    <div class="container">
      <!-- optional filter tags: <ul class="tag-list"><li><a class="tag" href="…">Releases</a></li></ul> -->

      <div class="blog-grid">            <!-- or <div class="blog-list"> for a single-column / horizontal list -->
        <article class="post-card">
          <a class="post-card__media" href="/slug/" tabindex="-1" aria-hidden="true">
            <img src="/assets/img/blog/cover.webp" width="1200" height="675" loading="lazy" decoding="async" alt="">
          </a>
          <div class="post-card__body">
            <div class="post-meta">
              <a class="tag" href="/blog/?tag=releases">Releases</a>
              <time datetime="2026-12-01">1 December 2026</time>
              <span class="post-meta__dot">6 min read</span>
            </div>
            <h2 class="post-card__title"><a href="/slug/">Post title</a></h2>
            <p class="post-card__excerpt">One or two sentences of plain summary.</p>
            <a class="post-card__link" href="/slug/">Read article</a>
          </div>
        </article>
      </div>

      <nav class="pagination" aria-label="Pagination">
        <a class="page-link is-disabled" href="#" aria-disabled="true" rel="prev">← Newer</a>
        <a class="page-link is-active" href="/blog/" aria-current="page">1</a>
        <a class="page-link" href="/blog/page/2/">2</a>
        <span class="page-ellipsis" aria-hidden="true">…</span>
        <a class="page-link" href="/blog/page/2/" rel="next">Older →</a>
      </nav>
    </div>
  </section>
</main>
```

Notes:

- `.post-card__link::after` already appends `→`; do not add an arrow inside the element.
- No cover image? Use `<div class="post-card__media post-card__media--fallback" aria-hidden="true">wpfy_</div>` instead of the `<a><img></a>`.
- `.post-meta` is a flex row; children can be `<span>`, `<time>`, `<a>`, or `.tag`. Use `.post-meta__dot` on the read-time span to get a small separator dot.
- `.blog-grid` = responsive auto-fill cards (3 up on desktop). `.blog-list` = stacked cards; at ≥ 760px each card becomes horizontal (320px media + body).
- `.pagination` children use `.page-link`; states `.is-active` (or `aria-current="page"`), `.is-disabled` (or `aria-disabled="true"`). `.page-ellipsis` for gaps.
- Empty / no-results / error state:

```html
<div class="empty-state">
  <span class="empty-state__icon" aria-hidden="true">…svg…</span>
  <h2>No posts yet</h2>
  <p>Nothing has been published here so far. Check back soon, or start with the install guide.</p>
  <a class="btn btn--primary" href="/install/">Read the install guide</a>
</div>
```

- Tags: `.tag` (violet default), `.tag--blue`, `.tag--coral`, `.tag--neutral`. Wrap multiple in `.tag-list`. Use `<a class="tag">` for filters, `<span class="tag">` for static labels.

### 5.2 Article page (`/<slug>/`)

```html
<main id="main">
  <article class="post">
    <header class="post-hero">
      <div class="container container--narrow">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><a href="/">Home</a></li>
            <li><a href="/blog/">Blog</a></li>
            <li aria-current="page">Post title</li>
          </ol>
        </nav>
        <div class="post-meta">
          <span class="tag">Releases</span>
          <time datetime="2026-12-01">1 December 2026</time>
          <span class="post-meta__dot">6 min read</span>
        </div>
        <h1 class="post-title">Post title</h1>
        <p class="post-lede">Optional standfirst / summary.</p>
      </div>
    </header>

    <div class="post-layout">
      <div class="container container--narrow">
        <figure class="post-cover">
          <img src="/assets/img/blog/cover.webp" width="1200" height="675" alt="Describe the cover image">
          <figcaption>Optional caption.</figcaption>
        </figure>

        <div class="post-body">
          <p>Lead paragraph…</p>
          <h2>Section heading</h2>
          <p>Body copy with <a href="/install/">a link</a> and <code>inline code</code>.</p>
          <ul><li>List item</li></ul>
          <blockquote><p>Quoted line.</p></blockquote>
          <pre><code>wpfy site status example.com</code></pre>
          <figure>
            <img src="/assets/img/panel/wpfy-sites.png" width="1200" height="850" loading="lazy" decoding="async" alt="…">
            <figcaption>Caption.</figcaption>
          </figure>
          <table>
            <thead><tr><th>Task</th><th>Command</th></tr></thead>
            <tbody><tr><td>List sites</td><td><code>wpfy site list</code></td></tr></tbody>
          </table>
          <div class="callout callout--warn">
            <span class="callout__title">Before you start</span>
            <p>WPFY is beta / RC software.</p>
          </div>
        </div>

        <div class="post-footer">
          <a class="btn btn--ghost" href="/blog/">← All posts</a>
          <!-- optional: <a class="btn btn--primary" href="/install/">Install with Cloudflare</a> -->
        </div>
      </div>
    </div>
  </article>
</main>
```

Notes:

- `.post-body` and `.prose` share identical rich-text rules — use either class on CMS-rendered HTML. Supported elements: `h2`, `h3`, `h4`, `p`, `ul`, `ol`, nested lists, `blockquote` (+ `cite`), `pre > code`, inline `code`, `kbd`, `img`, `figure` + `figcaption`, `table` (`thead`/`tbody`/`th`/`td`), `hr`, `strong`, `em`, `a`. Headings get `scroll-margin-top` for anchor links under the sticky header.
- `.post-body` direct children get automatic vertical rhythm (`> * + * { margin-top: 1.25em }`). Don't wrap content in extra unstyled divs unless needed; `.table-wrap` is supported for horizontally scrollable tables.
- Code blocks (`pre`) scroll horizontally inside themselves; inline `code` wraps anywhere. Tables scroll horizontally at ≤ 640px.
- Callouts: `.callout` (blue/info, default), `.callout--warn`, `.callout--violet`, `.callout--success`; optional `.callout__title` first child.
- `.post-cover` sits below `.post-hero` inside `.container--narrow` and provides the rounded image + caption styling. Article body container: `.container.container--narrow` (800px) for comfortable line length.
- Listing/post hero band: `.page-hero` / `.post-hero` provide the soft gradient and bottom border; `.breadcrumb` is a `<nav>` with an `<ol>`.
- Reading width helpers: `.container--narrow` (800px), `.container--prose` (780px).

### 5.3 Complete class index

- Layout: `.container`, `.container--narrow`, `.container--prose`, `.section`, `.section--tight`, `.section--soft`, `.section--white`, `.section--dark`, `.section-head`, `.section-head--left`, `.section-title`, `.section-lede`, `.eyebrow` (+ `--violet`, `--coral`, `--on-dark`, `--plain`), `.hl`.
- Buttons/links: `.btn` (+ `--primary`, `--ghost`, `--dark`, `--light`, `--on-dark`, `--sm`, `--lg`, `--block`), `.text-link`, `.pill` (+ `--beta`, `--plain`).
- Blog listing: `.page-hero`, `.page-title`, `.page-lede`, `.breadcrumb`, `.tag-list`, `.tag` (+ `--blue`, `--coral`, `--neutral`), `.blog-grid`, `.blog-list`, `.post-card`, `.post-card__media` (+ `--fallback`), `.post-card__body`, `.post-card__title`, `.post-card__excerpt`, `.post-card__link`, `.post-meta`, `.post-meta__dot`, `.pagination`, `.page-link` (+ `.is-active`, `.is-disabled`), `.page-ellipsis`, `.empty-state`, `.empty-state__icon`.
- Article: `.post`, `.post-hero`, `.post-title`, `.post-lede`, `.post-cover`, `.post-layout`, `.post-body`, `.prose`, `.post-footer`, `.callout` (+ `--warn`, `--violet`, `--success`), `.callout__title`, `.table-wrap`.
- Homepage-only: `.hero*`, `.stack-strip*`, `.features-grid`, `.feature-card`, `.feature-icon*`, `.showcase*`, `.deck*`, `.code-block`, `.plans`, `.plan-card*`, `.plan-list`, `.arch-*`, `.gallery-*`, `.cta-band*`, `.boundaries`, `.boundary-*`, `.faq*`, `.blog-teaser__*`, `.footer-*`.
- 404: `.error-page`, `.error-code`, `.error-page__actions`.

## 6. JS behavior (`assets/js/site.js`)

Vanilla, no dependencies, no trackers, no forms. Features: current year (`[data-year]`), header `.is-scrolled` after 8px scroll, mobile nav toggle (updates `aria-expanded` / `aria-label`, locks body scroll, closes on link click, Escape returns focus, resets at ≥ 1061px), FAQ accordion (one open per `.faq-list`, mirrors `aria-expanded` and `.is-open`; panels stay visible without JS), and `[data-reveal]` IntersectionObserver reveals (skipped under reduced motion or without IO). All features no-op when their markup is absent, so blog pages can reuse the same script.

## 7. Assets

| File | Purpose |
| --- | --- |
| `assets/img/wpfy-logo.svg` | Real WPFY wordmark, light-background variant (tight viewBox) |
| `assets/img/wpfy-logo-dark.svg` | Real wordmark, dark-background variant (footer) |
| `assets/img/wpfy-logo.png` | Original brand-main PNG (384×179) |
| `assets/img/favicon.svg` | Gradient rounded-square icon with the wordmark |
| `assets/img/og.png` | 1200×630 social preview (real screenshot + brand gradient) |
| `assets/img/hero-infrastructure.svg` | Original hero illustration (760×640), no copied artwork |
| `assets/img/panel/wpfy-{sites,create,backup,users,events,login}.png` | Real local panel screenshots (1200×850, copied as-is from the supplied WPFY screenshot set) |

Logo variants were derived from the supplied WPFY brand SVGs with a tight viewBox; no colors or glyphs were redrawn.

## 8. Validation & known limitations

- No horizontal overflow at 390, 768, 1440 (checked via headless Chrome `scrollWidth === innerWidth`).
- FAQ and mobile nav interactions exercised in headless Chrome; no-JS fallback keeps FAQ answers and reveals visible, with a `<noscript>` style that exposes nav links.
- Internal links point to routes that are being built by other agents (`/install/`, `/blog/`, `/legal/<slug>/`); they will 404 on a bare static preview of `site/public` until the Worker/routes exist.
- Docs deep links are intentionally not used (docs.wpfy.org deep paths without `.html` 404); only the docs root is linked.
- Panel screenshots are the provided 1200×850 PNGs (45–70 KB each); no further compression was applied because the sources were already small.
- Reveal animation uses a tiny inline head script to add `.js`; if that script is blocked, content still renders visible.
- Screenshots in the gallery open as raw images in a new tab; there is no JS lightbox.
