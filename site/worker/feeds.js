// RSS 2.0 feed and XML sitemap.
import { SITE_ORIGIN, SITE_NAME, xmlEscape, absoluteUrl, stripTags } from "./util.js";

export function rssDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return new Date().toUTCString();
  return d.toUTCString();
}

export function buildRss(posts = []) {
  const now = new Date();
  const lastBuild = posts.length ? new Date(Math.max(...posts.map((p) => new Date(p.modified || p.date).getTime() || 0))) : now;
  const items = posts
    .map((p) => {
      const link = `${SITE_ORIGIN}/${p.slug}/`;
      const guid = p.original_permalink || link;
      const cats = (Array.isArray(p.categories) ? p.categories : [])
        .map((c) => `<category>${xmlEscape(typeof c === "string" ? c : c.name)}</category>`)
        .join("\n      ");
      const desc = p.excerpt || stripTags(p.content_html || "").slice(0, 300);
      return `    <item>
      <title>${xmlEscape(p.title)}</title>
      <link>${xmlEscape(link)}</link>
      <guid isPermaLink="true">${xmlEscape(guid)}</guid>
      <pubDate>${xmlEscape(rssDate(p.date))}</pubDate>
      <dc:creator><![CDATA[${String(p.author?.name || SITE_NAME).replace(/]]>/g, "]]]]><![CDATA[>")}]]></dc:creator>
      <description>${xmlEscape(desc)}</description>
      ${cats}
    </item>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEscape(SITE_NAME)}</title>
    <link>${SITE_ORIGIN}/</link>
    <atom:link href="${SITE_ORIGIN}/feed/" rel="self" type="application/rss+xml"/>
    <description>${xmlEscape("Practical guides and notes on self-hosting WordPress with Docker, securing servers, and keeping sites fast.")}</description>
    <language>en-us</language>
    <lastBuildDate>${xmlEscape(rssDate(lastBuild))}</lastBuildDate>
    <generator>WPFY CMS</generator>
${items}
  </channel>
</rss>
`;
}

const DEFAULT_STATIC_PATHS = ["/", "/blog/", "/install/", "/about-us/", "/contact/"];

export function buildSitemap(posts = [], extraStaticPaths = null) {
  const staticPaths = Array.isArray(extraStaticPaths) && extraStaticPaths.length ? extraStaticPaths : DEFAULT_STATIC_PATHS;
  const urls = [];
  const seen = new Set();
  for (const p of staticPaths) {
    if (typeof p !== "string" || !p.startsWith("/") || p.startsWith("//") || seen.has(p)) continue;
    seen.add(p);
    urls.push(`  <url><loc>${xmlEscape(absoluteUrl(p))}</loc></url>`);
  }
  for (const post of posts) {
    const loc = `${SITE_ORIGIN}/${post.slug}/`;
    if (seen.has(loc)) continue;
    seen.add(loc);
    const lastmod = (post.modified || post.date || "").slice(0, 10);
    urls.push(`  <url><loc>${xmlEscape(loc)}</loc>${/^\d{4}-\d{2}-\d{2}$/.test(lastmod) ? `<lastmod>${lastmod}</lastmod>` : ""}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}
