// Allowlist HTML sanitizer for post bodies. Pure, no DOM dependency.
// Strips scripts/styles/iframes/forms, event handlers and unsafe URLs.

const ALLOWED = {
  p: [], br: [], hr: [], h2: [], h3: [], h4: [], h5: [], h6: [],
  strong: [], b: [], em: [], i: [], u: [], s: [], del: [], ins: [], sub: [], sup: [],
  blockquote: [], ul: [], ol: ["start"], li: [],
  a: ["href", "title"],
  img: ["src", "alt", "width", "height", "loading"],
  figure: [], figcaption: [],
  code: [], pre: [],
  table: [], thead: [], tbody: [], tfoot: [], tr: [], caption: [],
  th: ["colspan", "rowspan"], td: ["colspan", "rowspan"],
  dl: [], dt: [], dd: [],
  div: [], span: [],
};
const VOID = new Set(["br", "hr", "img"]);
// Tags whose entire content is removed.
const DROP_CONTENT = ["script", "style", "iframe", "object", "embed", "svg", "math", "template", "noscript", "form", "select", "textarea", "title", "head", "button", "canvas", "audio", "video", "applet", "frame", "frameset"];

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", colon: ":", tab: "\t", newline: "\n" };

export function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);?/gi, (m, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch { return ""; }
      }
      return "";
    }
    const v = NAMED_ENTITIES[body.toLowerCase()];
    return v === undefined ? m : v;
  });
}

export function escapeHtml(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(v) {
  return escapeHtml(v).replace(/\u0000/g, "");
}

export function isSafeHref(raw) {
  const v = decodeEntities(String(raw ?? "")).replace(/[\u0000-\u0020\u007f]+/g, "").trim();
  if (!v) return null;
  if (v.startsWith("#")) return "#" + v.slice(1);
  if (v.startsWith("/") && !v.startsWith("//") && !v.includes("\\")) return v;
  if (/^(https?:|mailto:|tel:)/i.test(v)) return v;
  return null;
}

export function isSafeMediaSrc(raw) {
  const v = decodeEntities(String(raw ?? "")).trim();
  return /^\/media\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(v) && !v.includes("..") ? v : null;
}

function parseAttrs(src) {
  const attrs = [];
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(src))) {
    const name = m[1].toLowerCase();
    let value = m[2] ?? m[3] ?? m[4] ?? "";
    attrs.push([name, value]);
  }
  return attrs;
}

function buildOpenTag(name, attrSrc) {
  const allowed = ALLOWED[name];
  const out = [];
  const seen = new Set();
  for (const [an, rawVal] of parseAttrs(attrSrc)) {
    if (!allowed.includes(an) || seen.has(an)) continue;
    let val = decodeEntities(rawVal).trim();
    if (an === "href") {
      const safe = isSafeHref(val);
      if (!safe) continue;
      val = safe;
    } else if (an === "src") {
      const safe = isSafeMediaSrc(val);
      if (!safe) continue;
      val = safe;
    } else if (an === "width" || an === "height" || an === "colspan" || an === "rowspan" || an === "start") {
      if (!/^\d{1,5}$/.test(val)) continue;
    } else if (an === "loading") {
      if (val !== "lazy" && val !== "eager") continue;
    }
    seen.add(an);
    out.push(`${an}="${escapeAttr(val)}"`);
  }
  if (name === "img") {
    if (!seen.has("src")) return "";
    if (!seen.has("loading")) out.push('loading="lazy"');
    if (!seen.has("alt")) out.push('alt=""');
  }
  if (name === "a" && seen.has("href")) {
    const href = decodeEntities(parseAttrs(attrSrc).find(([k]) => k === "href")?.[1] ?? "");
    if (/^https?:/i.test(href.trim())) out.push('rel="noopener noreferrer"');
  }
  return `<${name}${out.length ? " " + out.join(" ") : ""}>`;
}

function stripDangerousBlocks(html) {
  let out = html.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
  for (const tag of DROP_CONTENT) {
    if (VOID.has(tag) || tag === "embed") {
      out = out.replace(new RegExp(`<${tag}\\b[^>]*>`, "gi"), "");
    } else {
      out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), "");
      // Unterminated dangerous block: drop from the opening tag to the end.
      out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, "gi"), "");
    }
  }
  return out;
}

export function sanitizeHtml(input) {
  if (typeof input !== "string" || !input) return "";
  let html = stripDangerousBlocks(input);
  let out = "";
  let i = 0;
  const len = html.length;
  while (i < len) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      out += escapeText(html.slice(i));
      break;
    }
    if (lt > i) out += escapeText(html.slice(i, lt));
    // A '<' that cannot start a tag (e.g. "5 < 6") is plain text.
    let k = lt + 1;
    if (html[k] === "/") k++;
    if (!/[a-zA-Z]/.test(html[k] || "")) {
      out += "&lt;";
      i = lt + 1;
      continue;
    }
    // Find the closing '>' respecting quoted attribute values.
    let j = lt + 1;
    let quote = null;
    let closed = false;
    while (j < len) {
      const ch = html[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        closed = true;
        break;
      }
      j++;
    }
    if (!closed) {
      out += escapeText(html.slice(lt));
      break;
    }
    const inner = html.slice(lt + 1, j);
    const m = /^(\/)?\s*([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*)$/.exec(inner);
    if (!m) {
      out += escapeText(html.slice(lt, j + 1));
      i = j + 1;
      continue;
    }
    const closing = Boolean(m[1]);
    const name = m[2].toLowerCase();
    let rest = m[3] || "";
    const selfClosing = /\/\s*$/.test(rest);
    if (selfClosing) rest = rest.replace(/\/\s*$/, "");
    i = j + 1;
    if (!(name in ALLOWED)) continue; // drop unknown/dangerous tag, keep inner text
    if (closing) {
      if (!VOID.has(name)) out += `</${name}>`;
    } else if (VOID.has(name)) {
      out += buildOpenTag(name, rest);
    } else {
      out += buildOpenTag(name, rest);
      if (selfClosing) out += `</${name}>`;
    }
  }
  return out;
}

function escapeText(text) {
  // Keep existing character entities (&#8217;, &amp;, &nbsp;) intact; escape raw angle brackets.
  return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Plain-text summary from sanitized HTML (for meta descriptions / excerpts).
export function htmlToText(html) {
  return decodeEntities(String(html || "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}
