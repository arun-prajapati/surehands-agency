#!/usr/bin/env node
/**
 * Generates one real, crawlable HTML page per published blog post.
 *
 *   node scripts/generate-blog-pages.mjs              (fetches the live blog API)
 *   node scripts/generate-blog-pages.mjs --from-file posts.json   (offline / testing)
 *
 * Why: blog-details.html?slug=... is a JavaScript shell. Google sees the same generic title
 * and no article text for every post. These pages contain the title, description, canonical,
 * H1, article text and BlogPosting schema in the HTML itself.
 *
 * Output (all written by this script, safe to re-run):
 *   blogs/<slug>.html    one page per published post (stale ones are removed)
 *   blogs/index.json     the slugs that have a page (js/blogs.js reads it)
 *   sitemap.xml          the /blogs/ entries are replaced, every other entry is kept;
 *                        the homepage and /blog.html entries get <lastmod> = newest post
 *   blog.html, index.html  a plain list of post links between <!-- POSTS:START --> and
 *                        <!-- POSTS:END --> inside #blog-listing-grid / #blog-grid, so the
 *                        links are in the HTML (js/blogs.js swaps it for the cards)
 *
 * Run it after a post is published or edited in the CMS, then commit blogs/ and sitemap.xml and deploy.
 *
 * Needs Node 18+. No npm packages.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ---- per-site settings (the only part that differs between the three repos) ----
const CONFIG = {
  SITE_URL: "https://surehandagency.com",
  BRAND: "SureHands Agency",
  API_URL:
    "https://lemeowapis.meowadvancedintelligence.com/api/sites/surehandagency-1785928272/blogs?nopaginate=1",
  LOGO_URL: "https://surehandagency.com/images/icon-192.png",
  DEFAULT_OG_IMAGE: "https://surehandagency.com/images/team.jpg",
};
// -------------------------------------------------------------------------------

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_TITLE = 60;
const MAX_DESC = 155;
const HOME_LIST_LIMIT = 3;
const LIST_LIMIT = 50;
const OUT_DIR = path.join(ROOT, "blogs");
const TEMPLATE = path.join(ROOT, "blog-details.html");
const SITEMAP = path.join(ROOT, "sitemap.xml");

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function plainText(html) {
  return decodeEntities(
    String(html ?? "")
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

// Article HTML comes from the admin editor. Keep markup/classes/styles, drop anything that can run
// code. (Regex based because there is no DOM here; the content is written by our own admins.)
function sanitize(html) {
  let out = String(html ?? "");
  out = out.replace(/<(script|style|iframe|object|embed|form|textarea|select|button|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "");
  out = out.replace(/<\/?(script|style|iframe|object|embed|form|textarea|select|button|noscript|template|input|link|meta|base|frame|frameset)\b[^>]*>/gi, "");
  out = out.replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(
    /\s+(href|src|xlink:href|action|formaction|srcdoc)\s*=\s*("\s*(?:javascript|vbscript|data:(?!image\/))[^"]*"|'\s*(?:javascript|vbscript|data:(?!image\/))[^']*'|srcdoc[^\s>]*)/gi,
    "",
  );
  out = out.replace(/\s+srcdoc\s*=\s*("[^"]*"|'[^']*')/gi, "");
  // one <h1> per page (the article title)
  out = out.replace(/<h1(\b[^>]*)>/gi, "<h2$1>").replace(/<\/h1\s*>/gi, "</h2>");
  // external links opened in a new tab
  out = out.replace(/<a\b([^>]*\btarget\s*=\s*["']_blank["'][^>]*)>/gi, (m, attrs) =>
    /\brel\s*=/.test(attrs) ? m : `<a${attrs} rel="noopener noreferrer">`,
  );
  return out;
}

// Shorten at a word boundary so search results don't cut words in half.
function clip(text, max) {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[,:;.\-–]+$/, "")}…`;
}

// "Post title - Brand" when it fits in 60 characters, otherwise the post title alone.
function seoTitle(title) {
  const full = `${title} - ${CONFIG.BRAND}`;
  return full.length <= MAX_TITLE ? full : clip(title, MAX_TITLE);
}

const isPublished = (b) => b.status === "published" || b.pivot?.status === "published";
const publishedDate = (b) => b.published_at || b.pivot?.published_at || b.created_at;
const coverOf = (b) => b.cover_photo_url || b.cover_photo || b.featured_image || "";
// API timestamps without a timezone are UTC (Laravel), so the output never depends on the machine running this.
const isoDate = (v) => {
  let t = String(v ?? "").trim().replace(" ", "T");
  if (t && !/(Z|[+-]\d\d:?\d\d)$/i.test(t)) t += "Z";
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};
const prettyDate = (v) => {
  if (!v) return "";
  const d = new Date(isoDate(v) || "");
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-SG", { year: "numeric", month: "short", day: "numeric", timeZone: "Asia/Singapore" });
};
const validSlug = (s) => /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(String(s ?? ""));
const absUrl = (u) => (!u ? "" : /^https?:\/\//i.test(u) ? u : `${CONFIG.SITE_URL}${u.startsWith("/") ? "" : "/"}${u}`);

// Replace (or insert before </head>) one <meta> tag.
function setMeta(html, attr, key, value) {
  const tag = `<meta ${attr}="${key}" content="${esc(value)}" />`;
  const re = new RegExp(`<meta\\s+${attr}="${key.replace(/[:.]/g, "\\$&")}"[^>]*>`, "i");
  return re.test(html) ? html.replace(re, () => tag) : html.replace("</head>", () => `    ${tag}\n  </head>`);
}

function render(template, blog) {
  const title = plainText(blog.title);
  const summary = clip(plainText(blog.excerpt || blog.description || blog.content), MAX_DESC);
  const url = `${CONFIG.SITE_URL}/blogs/${blog.slug}.html`;
  const pageTitle = seoTitle(title);
  const cover = absUrl(coverOf(blog));
  const image = cover || CONFIG.DEFAULT_OG_IMAGE;
  const author = blog.author || CONFIG.BRAND;
  const tags = Array.isArray(blog.tags) ? blog.tags : [];

  let html = template;
  // relative links in the template (styles/, js/, images/, index.html#...) must resolve from the site root
  html = html.replace(/<head>/i, () => `<head>\n    <base href="/" />`);
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${esc(pageTitle)}</title>`);
  html = setMeta(html, "name", "description", summary);
  html = setMeta(html, "property", "og:title", pageTitle);
  html = setMeta(html, "property", "og:description", summary);
  html = setMeta(html, "property", "og:type", "article");
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "property", "og:image:alt", title);
  html = setMeta(html, "name", "twitter:title", pageTitle);
  html = setMeta(html, "name", "twitter:description", summary);
  html = setMeta(html, "name", "twitter:image", image);
  html = html.replace(/\s*<meta\s+property="og:image:(width|height)"[^>]*>/gi, cover ? "" : "$&");
  // Visitors on this page never need the "Article not found" message, and links point at / not index.html.
  html = removeElementById(html, "blog-not-found");
  html = html.replace(/href="index\.html#/g, 'href="/#').replace(/href="index\.html"/g, 'href="/"');

  const published = isoDate(publishedDate(blog));
  const modified = isoDate(blog.updated_at || publishedDate(blog));
  const posting = {
    "@type": "BlogPosting",
    "@id": `${url}#article`,
    headline: clip(title, 110),
    description: summary || undefined,
    image: [image],
    datePublished: published,
    dateModified: modified,
    inLanguage: "en-SG",
    author: { "@type": "Organization", name: CONFIG.BRAND, url: `${CONFIG.SITE_URL}/` },
    publisher: { "@type": "Organization", name: CONFIG.BRAND, logo: { "@type": "ImageObject", url: CONFIG.LOGO_URL } },
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    url,
  };
  const breadcrumbs = {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${CONFIG.SITE_URL}/` },
      { "@type": "ListItem", position: 2, name: "Blog", item: `${CONFIG.SITE_URL}/blog.html` },
      { "@type": "ListItem", position: 3, name: title, item: url },
    ],
  };
  const schema = { "@context": "https://schema.org", "@graph": [posting, breadcrumbs] };
  const head =
    `    <link rel="canonical" href="${esc(url)}" />\n` +
    (published ? `    <meta property="article:published_time" content="${published}" />\n` : "") +
    (modified ? `    <meta property="article:modified_time" content="${modified}" />\n` : "") +
    `    <style>#blog-detail-skeleton{display:none}</style>\n` +
    `    <script type="application/ld+json">${JSON.stringify(schema).replace(/</g, "\\u003c")}</script>\n`;
  html = html.replace(/\s*<link\s+rel="canonical"[^>]*>/i, "");
  html = html.replace("</head>", () => `${head}  </head>`);

  const date = prettyDate(publishedDate(blog));
  const body = `
      <a href="blog.html" class="blog-detail__back">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5M13 6l-6 6 6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>
        Back to all articles
      </a>
      <div class="blog-detail__meta">
        <span>${esc(date)}</span>
        <span class="blog-detail__meta-dot"></span>
        <span>By ${esc(author)}</span>
      </div>
      <h1 class="blog-detail__title">${esc(title)}</h1>
      ${tags.length ? `<div class="blog-detail__tags">${tags.map((t) => `<span class="blog-detail__tag">${esc(t)}</span>`).join("")}</div>` : ""}
      ${cover ? `<div class="blog-detail__cover"><img src="${esc(cover)}" alt="${esc(title)}" /></div>` : ""}
      <div class="blog-detail__content bn-default-styles bn-root">${sanitize(blog.content)}</div>
    `;
  const containerRe = /<(div|article)(\s+id="blog-detail-content")([^>]*)>\s*<\/\1>/i;
  if (!containerRe.test(html)) throw new Error('blog-details.html has no empty #blog-detail-content element');
  html = html.replace(containerRe, (_, tag, id, rest) => `<${tag}${id} data-prerendered="1"${rest}>${body}</${tag}>`);
  return html;
}

// Remove one element (and everything inside it) by id, counting nested tags of the same name.
function removeElementById(html, id) {
  const open = new RegExp(`<([a-z][a-z0-9]*)\\b[^>]*\\bid="${id}"[^>]*>`, "i").exec(html);
  if (!open) return html;
  const tag = open[1].toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = open.index + open[0].length;
  let depth = 1;
  let m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) {
      const lineStart = html.lastIndexOf("\n", open.index);
      const start = /^\s*$/.test(html.slice(lineStart + 1, open.index)) ? lineStart : open.index;
      return html.slice(0, start) + html.slice(m.index + m[0].length);
    }
  }
  return html;
}

function renderPostList(posts, limit) {
  const items = posts
    .slice(0, limit)
    .map((b) => {
      const iso = isoDate(publishedDate(b));
      const date = prettyDate(publishedDate(b));
      return `<li><a href="/blogs/${b.slug}.html">${esc(plainText(b.title))}</a>${iso ? ` <time datetime="${iso}">${esc(date)}</time>` : ""}</li>`;
    })
    .join("\n");
  return `<ul class="blog-static-list">\n${items}\n</ul>`;
}

// Put the list right inside the grid that js/blogs.js fills, between markers (added on the first run).
function injectPostList(file, gridId, listHtml) {
  const full = path.join(ROOT, file);
  if (!fs.existsSync(full)) return;
  let html = fs.readFileSync(full, "utf8");
  const block = `<!-- POSTS:START -->\n${listHtml}\n<!-- POSTS:END -->`;
  if (/<!-- POSTS:START -->[\s\S]*?<!-- POSTS:END -->/.test(html)) {
    html = html.replace(/<!-- POSTS:START -->[\s\S]*?<!-- POSTS:END -->/, () => block);
  } else {
    const grid = new RegExp(`<div\\b[^>]*\\bid="${gridId}"[^>]*>`).exec(html);
    if (!grid) {
      console.warn(`${file}: no #${gridId}, post list not added`);
      return;
    }
    const at = grid.index + grid[0].length;
    html = `${html.slice(0, at)}\n${block}\n${html.slice(at)}`;
  }
  // A blog section that starts hidden would hide the links from search engines too.
  html = html.replace(/(<section\b[^>]*\bid="blog"[^>]*?)\s+hidden(?=[\s>])/, "$1");
  writeIfChanged(full, html);
  console.log(`${file}: post list updated`);
}

function writeIfChanged(file, content) {
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === content) return;
  fs.writeFileSync(`${file}.tmp`, content);
  fs.renameSync(`${file}.tmp`, file);
}

function updateSitemap(posts) {
  let xml = fs.readFileSync(SITEMAP, "utf8");
  xml = xml.replace(/\s*<url>\s*<loc>[^<]*\/blogs\/[^<]*<\/loc>[\s\S]*?<\/url>/g, "");
  const entries = posts
    .map((b) => {
      const mod = (isoDate(b.updated_at || publishedDate(b)) || "").slice(0, 10);
      return `  <url>\n    <loc>${CONFIG.SITE_URL}/blogs/${b.slug}.html</loc>${mod ? `\n    <lastmod>${mod}</lastmod>` : ""}\n  </url>`;
    })
    .join("\n");
  xml = xml.replace("</urlset>", () => `${entries}${entries ? "\n" : ""}</urlset>`);
  // The homepage and the blog list change whenever a post does.
  const newest = posts
    .map((b) => isoDate(b.updated_at || publishedDate(b)) || "")
    .sort()
    .pop()
    ?.slice(0, 10);
  if (newest) {
    for (const loc of [`${CONFIG.SITE_URL}/`, `${CONFIG.SITE_URL}/blog.html`]) {
      const re = new RegExp(`<url>\\s*<loc>${loc.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}</loc>[\\s\\S]*?</url>`);
      xml = xml.replace(re, () => `<url>\n    <loc>${loc}</loc>\n    <lastmod>${newest}</lastmod>\n  </url>`);
    }
  }
  xml = xml.replace(/\n{3,}/g, "\n\n");
  const tmp = `${SITEMAP}.tmp`;
  fs.writeFileSync(tmp, xml);
  fs.renameSync(tmp, SITEMAP); // swap in one step so a crawler never reads a half-written file
}

async function loadPosts() {
  const i = process.argv.indexOf("--from-file");
  let data;
  if (i > -1) {
    data = JSON.parse(fs.readFileSync(process.argv[i + 1], "utf8"));
  } else {
    const res = await fetch(CONFIG.API_URL);
    if (!res.ok) throw new Error(`Blog API returned ${res.status}`);
    data = await res.json();
  }
  const list = data?.data ?? data;
  return Array.isArray(list) ? list : [list];
}

const posts = (await loadPosts())
  .filter((b) => b && isPublished(b) && validSlug(b.slug) && plainText(b.title))
  .sort((a, b) => new Date(isoDate(publishedDate(b)) || 0) - new Date(isoDate(publishedDate(a)) || 0));

if (posts.length === 0) {
  // Never wipe the pages if the API returned nothing (outage, wrong slug).
  console.error("No published posts returned. Nothing changed.");
  process.exit(1);
}

const template = fs.readFileSync(TEMPLATE, "utf8").replace(/\r\n/g, "\n"); // always write LF, even when the template was checked out with CRLF
fs.mkdirSync(OUT_DIR, { recursive: true });
const keep = new Set();
for (const blog of posts) {
  const file = path.join(OUT_DIR, `${blog.slug}.html`);
  const html = render(template, blog);
  keep.add(`${blog.slug}.html`);
  if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === html) continue; // unchanged
  fs.writeFileSync(`${file}.tmp`, html);
  fs.renameSync(`${file}.tmp`, file);
  console.log(`wrote blogs/${blog.slug}.html`);
}
for (const f of fs.readdirSync(OUT_DIR)) {
  if (f.endsWith(".html") && !keep.has(f)) {
    fs.unlinkSync(path.join(OUT_DIR, f));
    console.log(`removed blogs/${f} (no longer published)`);
  }
}
// Which posts have a generated page: js/blogs.js links to /blogs/<slug>.html only for these.
writeIfChanged(path.join(OUT_DIR, "index.json"), `${JSON.stringify([...keep].map((f) => f.replace(/\.html$/, "")))}\n`);
updateSitemap(posts);
console.log(`sitemap.xml updated with ${posts.length} post URL(s)`);
injectPostList("blog.html", "blog-listing-grid", renderPostList(posts, LIST_LIMIT));
injectPostList("index.html", "blog-grid", renderPostList(posts, HOME_LIST_LIMIT));
