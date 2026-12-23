// Fail-closed admin authorization via Cloudflare Access JWT (RS256, WebCrypto).
// No bypass, no password, no static token. Returns {ok:false} on any doubt.

const JWKS_TTL_MS = 60 * 60 * 1000;
const CLOCK_SKEW_S = 5;

// Module-level JWKS cache keyed by team domain (per isolate).
const defaultJwksCache = new Map();

function normalizeTeamDomain(v) {
  let s = String(v || "").trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return s;
}

function isPlaceholder(v) {
  const s = String(v || "").trim();
  return !s || /^(replace|change|your|<|todo|x+$)/i.test(s) || s.includes("example");
}

export function isAdminConfigured(env) {
  if (!env) return false;
  const team = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN);
  const aud = String(env.ACCESS_AUD || "").trim();
  if (isPlaceholder(team) || isPlaceholder(aud)) return false;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(team)) return false;
  return true;
}

function b64urlToBytes(b64url) {
  const b64 = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJsonPart(part) {
  try {
    return JSON.parse(new TextDecoder().decode(b64urlToBytes(part)));
  } catch {
    return null;
  }
}

async function fetchJwks(team, deps, force) {
  const cache = deps.jwksCache || defaultJwksCache;
  const now = deps.now ? deps.now() : Date.now();
  const entry = cache.get(team);
  if (!force && entry && now - entry.fetchedAt < JWKS_TTL_MS) return entry.keys;
  const fetchImpl = deps.fetchImpl || fetch;
  let res;
  try {
    res = await fetchImpl(`https://${team}/cdn-cgi/access/certs`, { headers: { Accept: "application/json" } });
  } catch {
    return entry ? entry.keys : null;
  }
  if (!res || !res.ok) return entry ? entry.keys : null;
  let body;
  try {
    body = await res.json();
  } catch {
    return entry ? entry.keys : null;
  }
  const keys = Array.isArray(body?.keys) ? body.keys : null;
  if (!keys || !keys.length) return entry ? entry.keys : null;
  cache.set(team, { keys, fetchedAt: now });
  return keys;
}

// Verify a Cloudflare Access application token. deps is injectable for tests only.
export async function verifyAccessJwt(token, env, deps = {}) {
  if (!isAdminConfigured(env)) return { ok: false, reason: "unconfigured" };
  if (typeof token !== "string" || token.length > 16384) return { ok: false, reason: "token" };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "format" };
  const header = decodeJsonPart(parts[0]);
  const payload = decodeJsonPart(parts[1]);
  if (!header || !payload) return { ok: false, reason: "decode" };
  if (header.alg !== "RS256") return { ok: false, reason: "alg" };
  if (typeof header.kid !== "string" || !header.kid) return { ok: false, reason: "kid" };

  const team = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN);
  const nowMs = deps.now ? deps.now() : Date.now();
  const nowS = Math.floor(nowMs / 1000);

  if (payload.iss !== `https://${team}`) return { ok: false, reason: "iss" };
  const aud = payload.aud;
  const audOk = typeof aud === "string" ? aud === env.ACCESS_AUD : Array.isArray(aud) && aud.includes(env.ACCESS_AUD);
  if (!audOk) return { ok: false, reason: "aud" };
  if (typeof payload.exp !== "number" || payload.exp + CLOCK_SKEW_S < nowS) return { ok: false, reason: "exp" };
  if (typeof payload.nbf === "number" && payload.nbf - CLOCK_SKEW_S > nowS) return { ok: false, reason: "nbf" };

  const allowed = String(env.ACCESS_ALLOWED_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (allowed.length) {
    const email = String(payload.email || "").trim().toLowerCase();
    if (!email || !allowed.includes(email)) return { ok: false, reason: "email" };
  }

  let keys = await fetchJwks(team, deps, false);
  if (!keys) return { ok: false, reason: "jwks" };
  let jwk = keys.find((k) => k && k.kid === header.kid && k.kty === "RSA");
  if (!jwk) {
    keys = await fetchJwks(team, deps, true);
    jwk = (keys || []).find((k) => k && k.kid === header.kid && k.kty === "RSA");
  }
  if (!jwk) return { ok: false, reason: "key" };

  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = b64urlToBytes(parts[2]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig, data);
    if (!valid) return { ok: false, reason: "signature" };
  } catch {
    return { ok: false, reason: "verify" };
  }

  return { ok: true, claims: payload, email: String(payload.email || "") };
}

// Strict guard for /admin* and /api/admin*. deps.verify is for unit tests only.
export async function authorizeAdmin(request, env, deps = {}) {
  if (!env) return { ok: false, reason: "noenv" };
  if (String(env.ENVIRONMENT || "").toLowerCase() === "preview") return { ok: false, reason: "preview" };
  let url;
  try {
    url = new URL(request.url);
  } catch {
    return { ok: false, reason: "url" };
  }
  const host = url.hostname.toLowerCase();
  if (host.endsWith(".workers.dev") || host === "workers.dev") return { ok: false, reason: "workers.dev" };
  if (!isAdminConfigured(env)) return { ok: false, reason: "unconfigured" };
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return { ok: false, reason: "no-token" };
  try {
    const res = typeof deps.verify === "function" ? await deps.verify(token, env) : await verifyAccessJwt(token, env, deps);
    if (!res || res.ok !== true) return { ok: false, reason: res?.reason || "denied" };
    return { ok: true, claims: res.claims, email: res.email || String(res.claims?.email || "") };
  } catch {
    return { ok: false, reason: "error" };
  }
}
