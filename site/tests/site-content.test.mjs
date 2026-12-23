import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_DIR } from "./helpers.mjs";

const DEPLOY = "https://deploy.workers.cloudflare.com/?url=https://github.com/wpfyorg/wpfy/tree/main/cloudflare";
const read = (p) => readFileSync(join(SITE_DIR, p), "utf8");

test("homepage stylesheet URL changes when site.css changes", () => {
  const version = createHash("sha256").update(read("public/assets/css/site.css")).digest("hex").slice(0, 8);
  const href = `href="/assets/css/site.css?v=${version}"`;
  assert.ok(read("public/index.html").includes(href), `Update the homepage stylesheet to ${href}`);
});

test("every Install with Cloudflare CTA points at the one-click Cloudflare deploy URL", () => {
  for (const file of ["public/index.html", "public/install/index.html", "public/404.html", "worker/render.js"]) {
    const src = read(file);
    assert.ok(src.includes(DEPLOY), `${file} has deploy URL`);
    const ctaLinks = [...src.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>\s*Install with Cloudflare/g)].map((m) => m[1]);
    assert.ok(ctaLinks.length > 0, `${file} has Install with Cloudflare CTA`);
    for (const href of ctaLinks) assert.equal(href, DEPLOY, `${file} CTA href`);
  }
});

test("install guide documents the Cloudflare panel and agent VPS flow without local panel setup", () => {
  const html = read("public/install/index.html");
  for (const needle of [
    "PANEL_PASSWORD",
    "openssl rand -hex 32",
    "at least 24 characters",
    "Workers + D1",
    "D1 migrations run automatically",
    "username <code class=\"install-inline-code\">admin</code>",
    "HTTPS Basic auth",
    "git clone https://github.com/wpfyorg/wpfy.git",
    "sudo bash ./wpfy",
    "wpfy stack acme-email admin@example.com",
    "wpfy stack install --nginx --php 8.3 --mariadb --wpcli",
    "sudo /opt/wpfy/venv/bin/python -m wpfy.agent enroll --url",
    "sudo /opt/wpfy/venv/bin/python -m wpfy.agent run",
    "--allow-operation",
    "Health checks are enabled by default",
    "Enter the single-use token at the prompt",
    "Cloudflare Access",
    "advanced setup",
    "deprecated",
    "Existing local panel installations still work",
    "not v1.0.0",
  ]) {
    assert.ok(html.includes(needle), `install guide includes ${needle}`);
  }
  for (const forbidden of ["wpfy panel --local", "wpfy panel expose", "install.sh", "WPFY_REF=v1.0.0", "Start with v1.0.0", "Preview — not part of"]) {
    assert.ok(!html.includes(forbidden), `install guide drops ${forbidden}`);
  }
});

test("homepage presents only the Cloudflare panel and links to agent setup", () => {
  const html = read("public/index.html");
  assert.doesNotMatch(html, /legacy|deprecated|local panel|VPS-hosted|wpfy panel (?:--local|expose|service)|\/assets\/img\/panel\/|git clone/i);
  assert.match(html, /<h1[^>]*>.*Cloudflare/);
  assert.match(html, /Workers \+ D1/);
  assert.match(html, /WordPress stays on your VPS/);
  assert.match(html, /href="\/install\/#vps-setup"/);
});

test("site navigation has no release warnings or removed sections", () => {
  for (const file of ["public/index.html", "public/install/index.html", "public/404.html", "worker/render.js"]) {
    assert.doesNotMatch(read(file), /Beta\s*\/\s*RC|release candidate|#commands|Panel gallery/i);
  }
});
