// Server-side HTML rendering for blog, posts, 404 and previews.
// Markup follows the design system in public/assets/css/site.css (section 19).
import { SITE_ORIGIN, SITE_NAME, escapeHtml, jsonForScript, formatDate, stripTags, absoluteUrl, truncate } from "./util.js";
import { sanitizeHtml } from "./sanitize.js";

// ---- Shared chrome (mirrors public/index.html) -----------------------------
const GITHUB_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor" aria-hidden="true"><path d="M12 .8a11.2 11.2 0 0 0-3.54 21.83c.56.1.77-.24.77-.54v-2.1c-3.12.68-3.78-1.32-3.78-1.32-.5-1.3-1.24-1.65-1.24-1.65-1.02-.7.08-.68.08-.68 1.12.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.27.94.1-.73.39-1.22.71-1.5-2.5-.29-5.12-1.25-5.12-5.55 0-1.23.44-2.23 1.16-3.02-.12-.28-.5-1.43.11-2.98 0 0 .94-.3 3.09 1.15a10.8 10.8 0 0 1 5.62 0c2.15-1.45 3.09-1.15 3.09-1.15.61 1.55.23 2.7.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.31-2.63 5.26-5.13 5.54.4.35.76 1.03.76 2.08v3.08c0 .3.2.65.78.54A11.2 11.2 0 0 0 12 .8Z"/></svg>';

export function renderHeader(active = "") {
  const blogCurrent = active === "blog" ? ' aria-current="page"' : "";
  const installCurrent = active === "install" ? ' aria-current="page"' : "";
  return `<a class="skip-link" href="#main">Skip to content</a>

  <div class="announce" role="note" aria-label="Release status">
    <div class="container announce__inner">
      <span class="announce__badge">Beta / RC</span>
      <span>WPFY is beta / RC software — test on a fresh Ubuntu 24.04 VPS before production.</span>
      <a href="https://github.com/wpfyorg/wpfy/releases" rel="noopener">Release notes</a>
    </div>
  </div>

  <header class="site-header" data-header>
    <div class="container site-header__inner">
      <a class="brand" href="/" aria-label="WPFY home">
        <img src="/assets/img/wpfy-logo.svg" alt="WPFY" width="72" height="32">
      </a>

      <nav class="site-nav" id="site-nav" aria-label="Primary">
        <ul class="nav-list">
          <li><a class="nav-link" href="/#product">Product</a></li>
          <li><a class="nav-link" href="/#architecture">Architecture</a></li>
          <li><a class="nav-link" href="/#commands">Commands</a></li>
          <li><a class="nav-link" href="/blog/"${blogCurrent}>Blog</a></li>
          <li><a class="nav-link" href="/install/"${installCurrent}>Install guide</a></li>
          <li><a class="nav-link" href="https://docs.wpfy.org" rel="noopener">Docs</a></li>
        </ul>
        <div class="nav-cta">
          <a class="btn btn--primary" href="https://deploy.workers.cloudflare.com/?url=https://github.com/wpfyorg/wpfy/tree/main/cloudflare" rel="noopener">Install with Cloudflare</a>
          <a class="btn btn--ghost" href="https://github.com/wpfyorg/wpfy" rel="noopener">View on GitHub</a>
        </div>
      </nav>

      <div class="site-header__cta">
        <a class="btn btn--ghost btn--sm" href="https://github.com/wpfyorg/wpfy" rel="noopener">
          ${GITHUB_ICON}
          View on GitHub
        </a>
        <a class="btn btn--primary btn--sm" href="https://deploy.workers.cloudflare.com/?url=https://github.com/wpfyorg/wpfy/tree/main/cloudflare" rel="noopener">Install with Cloudflare</a>
      </div>

      <button class="nav-toggle" type="button" data-nav-toggle aria-expanded="false" aria-controls="site-nav" aria-label="Open menu">
        <span class="nav-toggle__bars" aria-hidden="true"></span>
      </button>
    </div>
  </header>`;
}

export function renderFooter() {
  return `<footer class="site-footer">
    <div class="container">
      <div class="footer-grid">
        <div class="footer-brand">
          <a class="brand" href="/" aria-label="WPFY home">
            <img src="/assets/img/wpfy-logo-dark.svg" alt="WPFY" width="76" height="34" loading="lazy">
          </a>
          <p class="footer-tagline">Open-source WordPress control panel and CLI. Panel on Cloudflare Workers + D1; WordPress on your Ubuntu VPS.</p>
          <div class="footer-status">
            <span class="pill pill--beta">Beta / RC</span>
            <span class="pill pill--plain">AGPL-3.0-only</span>
          </div>
        </div>

        <nav class="footer-col" aria-label="Product">
          <h2 class="footer-title">Product</h2>
          <ul class="footer-links">
            <li><a href="/#product">Features</a></li>
            <li><a href="/#architecture">Architecture</a></li>
            <li><a href="/#commands">Commands</a></li>
            <li><a href="/#panel">Panel gallery</a></li>
            <li><a href="/#boundaries">Boundaries</a></li>
          </ul>
        </nav>

        <nav class="footer-col" aria-label="Resources">
          <h2 class="footer-title">Resources</h2>
          <ul class="footer-links">
            <li><a href="/install/">Install guide</a></li>
            <li><a href="https://docs.wpfy.org" rel="noopener">Documentation</a></li>
            <li><a href="/blog/">Blog</a></li>
            <li><a href="/feed/">RSS feed</a></li>
            <li><a href="https://github.com/wpfyorg/wpfy/releases" rel="noopener">Releases</a></li>
            <li><a href="https://forum.wpfy.org" rel="noopener">Forum</a></li>
          </ul>
        </nav>

        <nav class="footer-col" aria-label="Project">
          <h2 class="footer-title">Project</h2>
          <ul class="footer-links">
            <li><a href="https://github.com/wpfyorg/wpfy" rel="noopener">GitHub</a></li>
            <li><a href="https://github.com/wpfyorg/wpfy/blob/main/CONTRIBUTING.md" rel="noopener">Contributing</a></li>
            <li><a href="https://github.com/wpfyorg/wpfy/blob/main/SECURITY.md" rel="noopener">Security policy</a></li>
            <li><a href="https://github.com/wpfyorg/wpfy/blob/main/LICENSE" rel="noopener">License (AGPL-3.0)</a></li>
            <li><a href="https://github.com/wpfyorg/wpfy/issues" rel="noopener">Report a bug</a></li>
          </ul>
        </nav>

        <nav class="footer-col" aria-label="Legal">
          <h2 class="footer-title">Legal</h2>
          <ul class="footer-links">
            <li><a href="/legal/privacy/">Privacy policy</a></li>
            <li><a href="/legal/terms/">Terms of service</a></li>
            <li><a href="/legal/cookies/">Cookie policy</a></li>
            <li><a href="/legal/refund/">Refund policy</a></li>
            <li><a href="/legal/disclaimer/">Disclaimer</a></li>
            <li><a href="/legal/dmca/">DMCA</a></li>
            <li><a href="/legal/community/">Community guidelines</a></li>
            <li><a href="/legal/affiliate-disclosure/">Affiliate disclosure</a></li>
          </ul>
        </nav>
      </div>

      <div class="footer-bottom">
        <p>© <span data-year>2026</span> WPFY. Open source under AGPL-3.0-only.</p>
        <p>WPFY is beta / RC software, provided as is and without warranty. <a href="/#boundaries">Read the boundaries</a>.</p>
      </div>
    </div>
  </footer>`;
}

export function renderLayout({ title, description, canonical, ogImage, ogType = "website", bodyClass = "", jsonLd = [], content = "", noindex = false, publishedTime, modifiedTime, author, activeNav = "" }) {
  const fullTitle = title.includes(SITE_NAME) ? title : `${title} — ${SITE_NAME}`;
  const desc = truncate(description || "", 300);
  const ld = jsonLd
    .filter(Boolean)
    .map((obj) => `<script type="application/ld+json">${jsonForScript(obj)}</script>`)
    .join("\n  ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(fullTitle)}</title>
  <meta name="description" content="${escapeHtml(desc)}">
  ${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">` : ""}
  ${noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:type" content="${escapeHtml(ogType)}">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(desc)}">
  ${canonical ? `<meta property="og:url" content="${escapeHtml(canonical)}">` : ""}
  ${ogImage ? `<meta property="og:image" content="${escapeHtml(absoluteUrl(ogImage))}">` : ""}
  ${publishedTime ? `<meta property="article:published_time" content="${escapeHtml(publishedTime)}">` : ""}
  ${modifiedTime ? `<meta property="article:modified_time" content="${escapeHtml(modifiedTime)}">` : ""}
  ${author ? `<meta name="author" content="${escapeHtml(author)}">` : ""}
  <meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">
  <meta name="twitter:title" content="${escapeHtml(title)}">
  <meta name="twitter:description" content="${escapeHtml(desc)}">
  ${ogImage ? `<meta name="twitter:image" content="${escapeHtml(absoluteUrl(ogImage))}">` : ""}
  <meta name="theme-color" content="#f6f8fd">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="alternate" type="application/rss+xml" title="WPFY Blog" href="${SITE_ORIGIN}/feed/">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap">
  <link rel="stylesheet" href="/assets/css/site.css">
  <link rel="stylesheet" href="/assets/css/blog.css">
  <script defer src="/assets/js/site.js"></script>
  ${ld}
</head>
<body class="${escapeHtml(bodyClass)}">
  ${renderHeader(activeNav)}
  <main id="main">
${content}
  </main>
  ${renderFooter()}
</body>
</html>`;
}

function readingTime(post) {
  const words = stripTags(post.content_html || post.excerpt || "").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

function categoryTags(post) {
  const cats = Array.isArray(post.categories) ? post.categories : [];
  return cats
    .map((c) => `<li><a class="tag tag--blue" href="/blog/">${escapeHtml(typeof c === "string" ? c : c.name)}</a></li>`)
    .join("");
}

function postCard(post) {
  const fi = post.featured_image;
  const media = fi && fi.local
    ? `<a class="post-card__media" href="/${escapeHtml(post.slug)}/" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(fi.local)}" alt="${escapeHtml(fi.alt || post.title)}" loading="lazy" decoding="async"${fi.width && fi.height ? ` width="${Number(fi.width)}" height="${Number(fi.height)}"` : ""}></a>`
    : `<a class="post-card__media post-card__media--fallback" href="/${escapeHtml(post.slug)}/" tabindex="-1" aria-hidden="true"><span>${escapeHtml(truncate(post.title, 28))}</span></a>`;
  return `<article class="post-card">
    ${media}
    <div class="post-card__body">
      ${post.categories && post.categories.length ? `<ul class="tag-list">${categoryTags(post)}</ul>` : ""}
      <h2 class="post-card__title"><a href="/${escapeHtml(post.slug)}/">${escapeHtml(post.title)}</a></h2>
      <p class="post-card__excerpt">${escapeHtml(truncate(post.excerpt || stripTags(post.content_html), 190))}</p>
      <div class="post-meta">
        <time datetime="${escapeHtml(post.date)}">${escapeHtml(formatDate(post.date))}</time>
        <span class="post-meta__dot" aria-hidden="true"></span>
        <span>${escapeHtml(post.author?.name || "WPFY")}</span>
        <span class="post-meta__dot" aria-hidden="true"></span>
        <span>${readingTime(post)} min read</span>
      </div>
      <a class="post-card__link" href="/${escapeHtml(post.slug)}/" aria-label="Read ${escapeHtml(post.title)}">Read article</a>
    </div>
  </article>`;
}

function pagination(page, totalPages) {
  if (totalPages <= 1) return "";
  const hrefFor = (n) => (n <= 1 ? "/blog/" : `/blog/page/${n}/`);
  const pages = new Set([1, totalPages, page - 1, page, page + 1]);
  const nums = Array.from(pages).filter((n) => n >= 1 && n <= totalPages).sort((a, b) => a - b);
  const items = [];
  items.push(
    page > 1
      ? `<a class="page-link" href="${hrefFor(page - 1)}" rel="prev" aria-label="Newer posts">← Newer</a>`
      : `<span class="page-link" aria-disabled="true" aria-label="Newer posts">← Newer</span>`
  );
  let prev = 0;
  for (const n of nums) {
    if (prev && n - prev > 1) items.push('<span class="page-ellipsis" aria-hidden="true">…</span>');
    items.push(n === page ? `<span class="page-link is-active" aria-current="page">${n}</span>` : `<a class="page-link" href="${hrefFor(n)}" aria-label="Page ${n}">${n}</a>`);
    prev = n;
  }
  items.push(
    page < totalPages
      ? `<a class="page-link" href="${hrefFor(page + 1)}" rel="next" aria-label="Older posts">Older →</a>`
      : `<span class="page-link" aria-disabled="true" aria-label="Older posts">Older →</span>`
  );
  return `<nav class="pagination" aria-label="Blog pagination">${items.join("")}</nav>`;
}

export function renderBlogList({ posts = [], page = 1, totalPages = 1, total = 0 }) {
  const canonical = page > 1 ? `${SITE_ORIGIN}/blog/page/${page}/` : `${SITE_ORIGIN}/blog/`;
  const title = page > 1 ? `Blog — Page ${page}` : "Blog — Notes on WordPress, Docker and hosting";
  const description = "Practical guides and notes from the WPFY team on running WordPress safely with Docker, securing servers, and keeping sites fast.";
  const [first, ...rest] = posts;
  const content = `
  <section class="page-hero">
    <div class="container">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <ol>
          <li><a href="/">Home</a></li>
          <li><span aria-current="page">Blog</span></li>
        </ol>
      </nav>
      <span class="eyebrow">WPFY Blog</span>
      <h1 class="page-title">Guides, notes &amp; release updates</h1>
      <p class="page-lede">Practical walkthroughs on self-hosting WordPress with Docker, hardening servers, and keeping your stack calm and fast.</p>
    </div>
  </section>
  <section class="section section--tight blog-section">
    <div class="container">
      ${
        posts.length === 0
          ? `<div class="empty-state">
        <span class="empty-state__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg></span>
        <h2>No posts yet</h2>
        <p>New articles will appear here as soon as they are published. In the meantime, explore the product or install guide.</p>
        <a class="btn btn--primary" href="https://deploy.workers.cloudflare.com/?url=https://github.com/wpfyorg/wpfy/tree/main/cloudflare" rel="noopener">Install with Cloudflare</a>
      </div>`
          : `${first ? `<div class="blog-list">${postCard(first)}</div>` : ""}
      ${rest.length ? `<div class="blog-grid" style="margin-top:26px">${rest.map((p) => postCard(p)).join("\n")}</div>` : ""}
      ${pagination(page, totalPages)}`
      }
    </div>
  </section>`;
  return renderLayout({
    title,
    description,
    canonical,
    ogImage: posts[0]?.featured_image?.local || "",
    bodyClass: "page-blog",
    content,
    activeNav: "blog",
    jsonLd: [
      {
        "@context": "https://schema.org",
        "@type": "Blog",
        name: "WPFY Blog",
        url: `${SITE_ORIGIN}/blog/`,
        description,
        publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_ORIGIN },
        blogPost: posts.slice(0, 10).map((p) => ({
          "@type": "BlogPosting",
          headline: p.title,
          url: `${SITE_ORIGIN}/${p.slug}/`,
          datePublished: p.date,
          dateModified: p.modified || p.date,
          author: { "@type": "Person", name: p.author?.name || SITE_NAME },
        })),
      },
      {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_ORIGIN}/blog/` },
        ],
      },
    ],
  });
}

export function postMetaDescription(post) {
  return truncate(post.seo?.description || post.excerpt || stripTags(post.content_html), 300);
}

export function renderPost(post, { preview = false } = {}) {
  const canonical = preview ? "" : `${SITE_ORIGIN}/${post.slug}/`;
  const seoTitle = post.seo?.title || post.title;
  const description = postMetaDescription(post);
  const ogImage = post.seo?.og_image || post.featured_image?.local || "";
  const authorName = post.author?.name || "WPFY";
  const tags = Array.isArray(post.tags) ? post.tags : [];
  const cats = Array.isArray(post.categories) ? post.categories : [];
  const safeContent = sanitizeHtml(post.content_html || "");
  const content = `
  <article class="post-article">
    <header class="post-hero">
      <div class="container container--narrow">
        <nav class="breadcrumb" aria-label="Breadcrumb">
          <ol>
            <li><a href="/">Home</a></li>
            <li><a href="/blog/">Blog</a></li>
            <li><span aria-current="page">${escapeHtml(post.title)}</span></li>
          </ol>
        </nav>
        ${cats.length ? `<ul class="tag-list post-hero__tags">${categoryTags(post)}</ul>` : ""}
        <h1 class="post-title">${escapeHtml(post.title)}</h1>
        ${post.excerpt ? `<p class="post-lede">${escapeHtml(post.excerpt)}</p>` : ""}
        <div class="post-meta post-hero__meta">
          <span class="post-author">By <strong>${escapeHtml(authorName)}</strong></span>
          <span class="post-meta__dot" aria-hidden="true"></span>
          <time datetime="${escapeHtml(post.date)}">${escapeHtml(formatDate(post.date))}</time>
          <span class="post-meta__dot" aria-hidden="true"></span>
          <span>${readingTime(post)} min read</span>
        </div>
      </div>
    </header>
    <div class="post-layout">
      ${
        post.featured_image?.local
          ? `<div class="container container--prose"><figure class="post-cover"><img src="${escapeHtml(post.featured_image.local)}" alt="${escapeHtml(post.featured_image.alt || post.title)}"${post.featured_image.width && post.featured_image.height ? ` width="${Number(post.featured_image.width)}" height="${Number(post.featured_image.height)}"` : ""} loading="eager" decoding="async"></figure></div>`
          : ""
      }
      <div class="container container--prose">
        <div class="post-body prose">
${safeContent || `<p class="empty-state">This post has no content yet.</p>`}
        </div>
        ${
          tags.length
            ? `<footer class="post-footer">
          <ul class="tag-list" aria-label="Tags">${tags.map((t) => `<li><span class="tag tag--neutral">${escapeHtml(t)}</span></li>`).join("")}</ul>
          <a class="btn btn--ghost btn--sm" href="/blog/">← All articles</a>
        </footer>`
            : `<footer class="post-footer"><span></span><a class="btn btn--ghost btn--sm" href="/blog/">← All articles</a></footer>`
        }
      </div>
    </div>
  </article>`;
  return renderLayout({
    title: seoTitle,
    description,
    canonical,
    ogImage,
    ogType: "article",
    bodyClass: "page-post",
    content,
    noindex: preview,
    publishedTime: post.date,
    modifiedTime: post.modified || post.date,
    author: authorName,
    activeNav: "blog",
    jsonLd: preview
      ? []
      : [
          {
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            mainEntityOfPage: { "@type": "WebPage", "@id": canonical },
            headline: post.title,
            description,
            image: ogImage ? [absoluteUrl(ogImage)] : undefined,
            datePublished: post.date,
            dateModified: post.modified || post.date,
            author: { "@type": "Person", name: authorName, url: `${SITE_ORIGIN}/` },
            publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_ORIGIN },
            articleSection: cats.map((c) => (typeof c === "string" ? c : c.name)),
            keywords: tags.join(", ") || undefined,
            url: canonical,
            inLanguage: "en-US",
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
              { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_ORIGIN}/blog/` },
              { "@type": "ListItem", position: 3, name: post.title, item: canonical },
            ],
          },
        ],
  });
}

export function renderNotFound() {
  const content = `
  <section class="error-page">
    <div class="container container--narrow">
      <span class="error-code" aria-hidden="true">404</span>
      <h1>We couldn't find that page</h1>
      <p>The link may be outdated or the page may have moved. Try the blog or head back to the homepage.</p>
      <div class="error-page__actions">
        <a class="btn btn--primary" href="/">Go to homepage</a>
        <a class="btn btn--ghost" href="/blog/">Browse the blog</a>
      </div>
    </div>
  </section>`;
  return renderLayout({ title: "Page not found", description: "The page you requested could not be found.", bodyClass: "page-404", content, noindex: true });
}
