import test from "node:test";
import assert from "node:assert/strict";
import { sanitizeHtml, isSafeHref, isSafeMediaSrc, decodeEntities } from "../worker/sanitize.js";

test("keeps allowlisted formatting and attributes", () => {
  const out = sanitizeHtml('<h2>Title</h2><p>Hello <strong>world</strong> and <em>friends</em>.</p><ul><li>One</li></ul><a href="https://example.com/x" title="Ex">Link</a>');
  assert.match(out, /<h2>Title<\/h2>/);
  assert.match(out, /<strong>world<\/strong>/);
  assert.match(out, /<ul><li>One<\/li><\/ul>/);
  assert.match(out, /<a href="https:\/\/example\.com\/x" title="Ex" rel="noopener noreferrer">Link<\/a>/);
});

test("strips script tags and their content", () => {
  const out = sanitizeHtml('<p>Hi</p><script>alert(1)</script><p>Bye</p>');
  assert.equal(out, "<p>Hi</p><p>Bye</p>");
  assert.doesNotMatch(out, /script|alert/i);
});

test("strips event handlers and javascript: urls", () => {
  const out = sanitizeHtml('<p onclick="alert(1)">x</p><img src="/media/a.jpg" onerror="alert(2)"><a href="javascript:alert(3)">bad</a><a href="JaVaScRiPt:alert(4)">bad2</a>');
  assert.doesNotMatch(out, /onclick|onerror|javascript:/i);
  assert.match(out, /<p>x<\/p>/);
  assert.match(out, /<img src="\/media\/a\.jpg" loading="lazy" alt="">/);
  assert.match(out, /<a>bad<\/a>/);
});

test("blocks obfuscated javascript urls via entities and control chars", () => {
  const out = sanitizeHtml('<a href="&#106;avascript:alert(1)">a</a><a href="java&#x09;script:alert(2)">b</a><a href="\u0001javascript:alert(3)">c</a>');
  assert.doesNotMatch(out, /javascript/i);
  assert.equal((out.match(/<a>/g) || []).length, 3);
});

test("img src only allows /media/ paths", () => {
  assert.equal(sanitizeHtml('<img src="https://evil.com/x.png">'), "");
  assert.equal(sanitizeHtml('<img src="//evil.com/x.png">'), "");
  assert.equal(sanitizeHtml('<img src="/media/../secret.jpg">'), "");
  assert.equal(sanitizeHtml('<img src="/media/a.jpg?x=1">'), "");
  assert.match(sanitizeHtml('<img src="/media/ok-name_1.webp" alt="Alt" width="100" height="50">'), /^<img src="\/media\/ok-name_1\.webp" alt="Alt" width="100" height="50" loading="lazy">$/);
});

test("drops iframe, object, embed, style, svg, form and their content", () => {
  const out = sanitizeHtml('<p>a</p><iframe src="https://evil.com"></iframe><style>body{display:none}</style><svg><script>alert(1)</script></svg><form><input></form><object data="x"></object><p>b</p>');
  assert.equal(out, "<p>a</p><p>b</p>");
});

test("drops unknown tags but keeps their text", () => {
  const out = sanitizeHtml('<p>Hello <blink>world</blink></p><custom-tag>text</custom-tag>');
  assert.equal(out, "<p>Hello world</p>text");
});

test("handles malformed markup without emitting raw tags", () => {
  const out = sanitizeHtml('<p>1 < 2 and 3 > 2</p><img src="/media/a.jpg" <script>alert(1)</script>');
  assert.doesNotMatch(out, /<script/i);
  assert.match(out, /&lt; 2/);
});

test("escapes stray angle brackets in text and keeps entities", () => {
  const out = sanitizeHtml("<p>It&#8217;s 5 < 6 &amp; fine</p>");
  assert.equal(out, "<p>It&#8217;s 5 &lt; 6 &amp; fine</p>");
});

test("link and media validators", () => {
  assert.equal(isSafeHref("https://wpfy.org/x"), "https://wpfy.org/x");
  assert.equal(isSafeHref("mailto:a@b.c"), "mailto:a@b.c");
  assert.equal(isSafeHref("/blog/"), "/blog/");
  assert.equal(isSafeHref("//evil.com"), null);
  assert.equal(isSafeHref("/\\evil.com"), null);
  assert.equal(isSafeHref("data:text/html,<script>"), null);
  assert.equal(isSafeHref("vbscript:msgbox"), null);
  assert.equal(isSafeMediaSrc("/media/a.png"), "/media/a.png");
  assert.equal(isSafeMediaSrc("/media/../../etc/passwd"), null);
  assert.equal(isSafeMediaSrc("https://wpfy.org/media/a.png"), null);
  assert.equal(decodeEntities("a&#x3c;b&amp;c"), "a<b&c");
});
