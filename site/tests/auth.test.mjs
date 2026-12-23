import test from "node:test";
import assert from "node:assert/strict";
import { authorizeAdmin, verifyAccessJwt, isAdminConfigured } from "../worker/auth.js";
import { makeSigningKey } from "./helpers.mjs";

const TEAM = "wpfy-test.cloudflareaccess.com";
const AUD = "aud-tag-123";
const BASE_ENV = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ENVIRONMENT: "production" };

function req(path = "/admin/", host = "wpfy.org", headers = {}) {
  return new Request(`https://${host}${path}`, { headers });
}

test("isAdminConfigured rejects missing, empty and placeholder config", () => {
  assert.equal(isAdminConfigured({}), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "" }), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: "" }), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: AUD }), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: "REPLACE_WITH_TEAM", ACCESS_AUD: AUD }), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: "REPLACE_WITH_AUD" }), false);
  assert.equal(isAdminConfigured({ ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD }), true);
});

test("fail closed: unconfigured env, preview env, workers.dev host, missing token", async () => {
  const verify = async () => ({ ok: true, claims: { email: "owner@example.com" }, email: "owner@example.com" });
  // no config at all
  assert.equal((await authorizeAdmin(req(), { ENVIRONMENT: "production" }, { verify })).ok, false);
  // config but preview environment
  assert.equal((await authorizeAdmin(req(), { ...BASE_ENV, ENVIRONMENT: "preview" }, { verify })).ok, false);
  // config but workers.dev host
  assert.equal((await authorizeAdmin(req("/admin/", "wpfy-website.workers.dev"), BASE_ENV, { verify })).ok, false);
  assert.equal((await authorizeAdmin(req("/api/admin/me", "wpfy-website.workers.dev"), BASE_ENV, { verify })).ok, false);
  // valid host + config but no JWT header
  assert.equal((await authorizeAdmin(req(), BASE_ENV, { verify })).ok, false);
  // null env
  assert.equal((await authorizeAdmin(req(), null, { verify })).ok, false);
});

test("fail closed when verifier throws or returns not ok", async () => {
  const tokenReq = req("/admin/", "wpfy.org", { "Cf-Access-Jwt-Assertion": "a.b.c" });
  assert.equal((await authorizeAdmin(tokenReq, BASE_ENV, { verify: async () => ({ ok: false }) })).ok, false);
  assert.equal((await authorizeAdmin(tokenReq, BASE_ENV, { verify: async () => { throw new Error("boom"); } })).ok, false);
});

test("valid injected verifier passes and returns claims/email", async () => {
  const tokenReq = req("/admin/", "wpfy.org", { "Cf-Access-Jwt-Assertion": "a.b.c" });
  const res = await authorizeAdmin(tokenReq, BASE_ENV, { verify: async () => ({ ok: true, claims: { email: "owner@example.com" }, email: "owner@example.com" }) });
  assert.equal(res.ok, true);
  assert.equal(res.email, "owner@example.com");
});

test("real RS256 verification against injected JWKS: happy path and failures", async () => {
  const { jwk, sign } = await makeSigningKey("kid-1");
  const fetchImpl = async (url) => {
    assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const now = Date.UTC(2026, 0, 1, 0, 0, 0);
  const nowS = Math.floor(now / 1000);
  const deps = { fetchImpl, now: () => now, jwksCache: new Map() };
  const baseClaims = { iss: `https://${TEAM}`, aud: [AUD], exp: nowS + 3600, nbf: nowS - 10, iat: nowS - 10, email: "Owner@Example.com", sub: "user-1" };

  const good = await sign(baseClaims);
  const ok = await verifyAccessJwt(good, BASE_ENV, deps);
  assert.equal(ok.ok, true);
  assert.equal(ok.claims.email, "Owner@Example.com");

  // email allowlist (case-insensitive)
  assert.equal((await verifyAccessJwt(good, { ...BASE_ENV, ACCESS_ALLOWED_EMAILS: "owner@example.com, other@example.com" }, deps)).ok, true);
  assert.equal((await verifyAccessJwt(good, { ...BASE_ENV, ACCESS_ALLOWED_EMAILS: "someone@example.com" }, deps)).ok, false);

  // wrong audience
  assert.equal((await verifyAccessJwt(await sign({ ...baseClaims, aud: ["other"] }), BASE_ENV, deps)).ok, false);
  // wrong issuer
  assert.equal((await verifyAccessJwt(await sign({ ...baseClaims, iss: "https://evil.cloudflareaccess.com" }), BASE_ENV, deps)).ok, false);
  // expired
  assert.equal((await verifyAccessJwt(await sign({ ...baseClaims, exp: nowS - 60 }), BASE_ENV, deps)).ok, false);
  // not yet valid
  assert.equal((await verifyAccessJwt(await sign({ ...baseClaims, nbf: nowS + 600 }), BASE_ENV, deps)).ok, false);
  // tampered payload (signature mismatch)
  const parts = good.split(".");
  const tamperedPayload = Buffer.from(JSON.stringify({ ...baseClaims, email: "attacker@example.com" })).toString("base64url");
  assert.equal((await verifyAccessJwt(`${parts[0]}.${tamperedPayload}.${parts[2]}`, BASE_ENV, deps)).ok, false);
  // wrong alg
  assert.equal((await verifyAccessJwt(await sign(baseClaims, { alg: "none" }), BASE_ENV, deps)).ok, false);
  // unknown kid
  assert.equal((await verifyAccessJwt(await sign(baseClaims, { kid: "other-kid" }), BASE_ENV, deps)).ok, false);
  // malformed tokens
  assert.equal((await verifyAccessJwt("not-a-jwt", BASE_ENV, deps)).ok, false);
  assert.equal((await verifyAccessJwt("", BASE_ENV, deps)).ok, false);
  // JWKS endpoint failure
  assert.equal((await verifyAccessJwt(good, BASE_ENV, { fetchImpl: async () => new Response("nope", { status: 500 }), now: () => now, jwksCache: new Map() })).ok, false);
});
