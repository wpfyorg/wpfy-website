import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SITE_DIR } from "./helpers.mjs";

const DEPLOY = "https://deploy.workers.cloudflare.com/?url=https://github.com/wpfyorg/wpfy/tree/main/cloudflare";
const read = (p) => readFileSync(join(SITE_DIR, p), "utf8");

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

test("homepage advertises the Cloudflare-hosted panel and labels local screenshots legacy", () => {
  const html = read("public/index.html");
  for (const forbidden of ["wpfy panel --local", "wpfy panel expose", "install.sh", "WPFY_REF=v1.0.0", "No Cloudflare account needed for one server", "optional Cloudflare dashboard is in preview"]) {
    assert.ok(!html.includes(forbidden), `homepage drops ${forbidden}`);
  }
  assert.match(html, /Legacy local panel/);
  assert.match(html, /Legacy screenshots — VPS-hosted local panel \(deprecated\)/);
  assert.match(html, /Existing installations continue to work/);
  assert.match(html, /Panel on Cloudflare Workers \+ D1/);
  assert.match(html, /WordPress stays on your VPS/);
});
