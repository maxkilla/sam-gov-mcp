import { AsyncLocalStorage } from "node:async_hooks";
import APP_HTML from "./app.html";
import { handleStore } from "./store.js";
import { refreshWatched, purgeLocal } from "./local.js";
import { rankTexts, categorizeTexts } from "./rank.js";
import { grantPayload, searchGrants } from "./grants.js";
import { buildIcs } from "./calendar.js";
import { loadAuctions } from "./auctions.js";
import { purgeRecompetes } from "./recompete.js";
import { runDailyAlerts, collectDue, sendWebhook, digestText } from "./alerts.js";
import { loadEntity, normalizeUei, UEI_RE } from "./entity.js";
import { PORTALS, LINKS, CHECK_BATCH, batchCount, checkBatch, type LinkState } from "./portals.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  TOOLS,
  runTool,
  zodToJsonSchema,
  toolAnnotations,
} from "@cliwant/mcp-sam-gov";
import { SamGovClient } from "@cliwant/mcp-sam-gov/sam-gov";
// Deep imports are blocked by the package exports map, so use relative paths.
// @ts-ignore
import { buildMeta, isMetaBundle } from "../node_modules/@cliwant/mcp-sam-gov/dist/meta.js";
// @ts-ignore
import { toToolError } from "../node_modules/@cliwant/mcp-sam-gov/dist/errors.js";
// @ts-ignore
import {
  resolveToolsets,
  filterToolsFor,
  toolNotLoadedEnvelope,
  ALL_TOOLSET_NAMES,
  TOOLSET_HINTS,
} from "../node_modules/@cliwant/mcp-sam-gov/dist/toolsets.js";
// @ts-ignore
import { renderDataMapMarkdown } from "../node_modules/@cliwant/mcp-sam-gov/dist/data-map.js";

// Workers' fetch rejects `redirect: "error"`, which many tools in the package use
// as an SSRF guard. Keep the same guarantee: request "manual" and throw on any 3xx.
const nativeFetch = globalThis.fetch.bind(globalThis);

// Some government hosts sit behind Cloudflare and answer HTTP 525 to requests that come from inside
// Cloudflare (i.e. this Worker), so those calls go through a relay hosted elsewhere (see relay/).
const RELAY_HOSTS = new Set(["api.usaspending.gov", "sanctionslistservice.ofac.treas.gov"]);
let relayCfg: { base: string; token: string } | undefined;

async function relayFetch(input: any, init: any): Promise<Response> {
  const mode = init?.redirect; // "follow" (default) | "manual" | "error"
  let current = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  let method = String(init?.method ?? "GET").toUpperCase();
  let body = init?.body;
  for (let hop = 0; hop < 6; hop++) {
    let res: Response;
    if (RELAY_HOSTS.has(current.hostname) && relayCfg) {
      const headers = new Headers(init?.headers);
      headers.set("x-relay-token", relayCfg.token);
      res = await nativeFetch(`${relayCfg.base}/${current.hostname}${current.pathname}${current.search}`, {
        method, headers, body, signal: init?.signal, redirect: "manual",
      });
    } else {
      res = await nativeFetch(current.href, { method, headers: init?.headers, body, signal: init?.signal, redirect: "manual" });
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      if (mode === "manual") return res;
      if (mode === "error") throw new TypeError("fetch failed: unexpected redirect (redirect: error)");
      current = new URL(loc, current);
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) { method = "GET"; body = undefined; }
      continue;
    }
    // Report the real final URL: tools check it against an allowlisted host (OFAC does).
    Object.defineProperty(res, "url", { value: current.href });
    Object.defineProperty(res, "redirected", { value: hop > 0 });
    return res;
  }
  throw new TypeError("fetch failed: too many redirects");
}

async function rawFetch(input: any, init?: any): Promise<Response> {
  if (relayCfg) {
    try {
      const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
      const h = new URL(raw).hostname;
      if (RELAY_HOSTS.has(h)) return relayFetch(input, init);
      // A direct call that redirects into a relayed host (e.g. www.treasury.gov -> sanctionslistservice).
      if (!init?.redirect || init.redirect === "follow") {
        const first = await nativeFetch(input, { ...init, redirect: "manual" });
        const loc = first.headers.get("location");
        if (first.status >= 300 && first.status < 400 && loc && RELAY_HOSTS.has(new URL(loc, raw).hostname)) {
          return relayFetch(new URL(loc, raw).href, { ...init, method: "GET", body: undefined });
        }
        if (first.status >= 300 && first.status < 400) return nativeFetch(input, init);
        return first;
      }
    } catch (e) {
      if (e instanceof TypeError && /redirect/.test(e.message)) throw e;
    }
  }
  if (init?.redirect === "error") {
    const res = await nativeFetch(input, { ...init, redirect: "manual" });
    if (res.status >= 300 && res.status < 400) {
      throw new TypeError("fetch failed: unexpected redirect (redirect: error)");
    }
    return res;
  }
  return nativeFetch(input, init);
}

// ── Upstream response cache (Workers KV) ────────────────────────────────
// Only successful (HTTP 200) text/JSON responses are stored, so outages, 429s and
// schema errors are never cached and still surface as errors. Keys are SHA-256
// hashes, so API keys that ride in URLs/bodies are never stored. Per-tool-call
// stats are carried in AsyncLocalStorage and reported in the result's _meta.cache.
interface CacheCfg {
  /** Preferred: D1 table http_cache (large free write quota). Falls back to KV when unset. */
  db?: D1Database;
  kv?: KVNamespace;
  ctx: ExecutionContext;
  /** Skip cache reads for this call (still stores the fresh answer). */
  refresh?: boolean;
}
interface CacheStore extends CacheCfg {
  hits: number;
  misses: number;
  oldestAgeSeconds: number;
}
interface CachedEntry {
  body: string;
  contentType: string;
  storedAt: number;
  /** Final URL after redirects (tools check it against an allowlisted host). */
  finalUrl?: string;
}
const cacheALS = new AsyncLocalStorage<CacheStore>();

const LIVE_HOSTS = new Set(["api.weather.gov", "bwt.cbp.gov"]); // never cached
const MIN = 60, HOUR = 3600, DAY = 86400;
// How long each kind of data may be reused. Compliance checks stay short; reference data stays long.
const TTL_RULES: [RegExp, number][] = [
  [/(^|\.)(ecfr\.gov|acquisition\.gov)$/, DAY], // FAR/DFARS text
  [/(^|\.)(nist\.gov|usitc\.gov|sba\.gov)$/, 7 * DAY], // controls, tariff schedule, size standards
  [/(^|\.)(gsa\.gov|census\.gov|bls\.gov|bea\.gov|stlouisfed\.org)$/, DAY], // rates and statistics, updated monthly or yearly
  [/(^|\.)federalregister\.gov$/, HOUR],
  [/(^|\.)api\.usaspending\.gov$/, 6 * HOUR], // award history changes slowly
  [/(^|\.)(bonfirehub\.com|opengov\.com)$/, 30 * MIN], // city and county portals
  [/(^|\.)grants\.gov$/, 30 * MIN],
  [/(^|\.)sanctionslistservice\.ofac\.treas\.gov$/, 10 * MIN], // sanctions screening stays fresh
];
function ttlSeconds(host: string): number {
  if (LIVE_HOSTS.has(host)) return 0;
  for (const [re, ttl] of TTL_RULES) if (re.test(host)) return ttl;
  return 10 * MIN; // everything else, including SAM.gov notices and exclusion checks
}
const CACHEABLE_TYPE = /json|text|xml|csv/i;
const MAX_CACHED_CHARS = 700_000; // D1 rows are limited to 2 MB

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function cacheRead(store: CacheStore, key: string): Promise<CachedEntry | null> {
  if (store.db) {
    const r: any = await store.db
      .prepare("SELECT body, content_type, final_url, stored_at FROM http_cache WHERE key = ?1 AND expires_at > ?2")
      .bind(key, Date.now())
      .first();
    return r ? { body: r.body, contentType: r.content_type, finalUrl: r.final_url ?? undefined, storedAt: r.stored_at } : null;
  }
  return store.kv ? store.kv.get<CachedEntry>(key, "json") : null;
}
async function cacheWrite(store: CacheStore, key: string, e: CachedEntry, ttl: number): Promise<void> {
  if (store.db) {
    await store.db
      .prepare("INSERT OR REPLACE INTO http_cache (key, body, content_type, final_url, stored_at, expires_at) VALUES (?1,?2,?3,?4,?5,?6)")
      .bind(key, e.body, e.contentType, e.finalUrl ?? null, e.storedAt, e.storedAt + ttl * 1000)
      .run();
  } else if (store.kv) {
    await store.kv.put(key, JSON.stringify(e), { expirationTtl: Math.max(60, ttl) });
  }
}

/** Build the cache config for a request, or undefined when caching is off or nothing is bound. */
function cacheFor(env: Env, ctx: ExecutionContext, opts: { off?: boolean; refresh?: boolean } = {}): CacheCfg | undefined {
  if (opts.off || (!env.DB && !env.CACHE)) return undefined;
  return { db: env.DB, kv: env.CACHE, ctx, refresh: opts.refresh };
}

globalThis.fetch = (async (input: any, init?: any) => {
  const store = cacheALS.getStore();
  if (!store) return rawFetch(input, init);

  const url = typeof input === "string" ? input : input instanceof URL ? input.href : null;
  const method = String(init?.method ?? "GET").toUpperCase();
  const body = init?.body;
  if (!url || (method !== "GET" && method !== "POST")) return rawFetch(input, init);
  if (body !== undefined && body !== null && typeof body !== "string") return rawFetch(input, init);

  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return rawFetch(input, init);
  }
  const ttl = ttlSeconds(host);
  if (ttl === 0) return rawFetch(input, init);

  const key = "v3:" + (await sha256Hex(`${method} ${url} ${body ?? ""}`));
  try {
    const hit = store.refresh ? null : await cacheRead(store, key);
    if (hit && typeof hit.body === "string") {
      store.hits++;
      store.oldestAgeSeconds = Math.max(
        store.oldestAgeSeconds,
        Math.round((Date.now() - hit.storedAt) / 1000),
      );
      const cached = new Response(hit.body, {
        status: 200,
        headers: { "content-type": hit.contentType, "x-mcp-cache": "HIT" },
      });
      // Some tools verify res.url (SSRF guard on the final host); a constructed Response has none.
      Object.defineProperty(cached, "url", { value: hit.finalUrl || url });
      return cached;
    }
  } catch {
    // Cache read failed: fall through to a live fetch.
  }

  const res = await rawFetch(input, init);
  store.misses++;
  if (res.status === 200 && CACHEABLE_TYPE.test(res.headers.get("content-type") ?? "")) {
    try {
      const text = await res.clone().text();
      if (text.length <= MAX_CACHED_CHARS) {
        const entry: CachedEntry = {
          body: text,
          contentType: res.headers.get("content-type") ?? "application/json",
          storedAt: Date.now(),
          finalUrl: res.url || url,
        };
        // Best-effort write: a failed write only means the next call goes upstream.
        store.ctx.waitUntil(cacheWrite(store, key, entry, ttl).catch(() => {}));
      }
    } catch {
      // Could not read the body for caching: ignore, the caller still has the response.
    }
  }
  return res;
}) as typeof fetch;

interface Env {
  /** Bearer token agents must present. Set with `wrangler secret put MCP_AUTH_TOKEN`. */
  MCP_AUTH_TOKEN: string;
  /** Optional: unlocks the SAM.gov tools that need a key. */
  SAM_GOV_API_KEY?: string;
  /** Optional default toolset profile (comma-separated), e.g. "core,vetting". Unset = all tools. */
  MCP_SAM_GOV_TOOLSETS?: string;
  /** KV namespace for the upstream response cache. Unset = no caching. */
  CACHE?: KVNamespace;
  GOV_RELAY_URL?: string;
  RELAY_TOKEN?: string;
  DB?: D1Database;
  /** Set to "off" to stop the My business tab using the keyless public-extract mirror when SAM.gov data is unavailable. */
  ENTITY_FALLBACK?: string;
  /** Optional: where the daily digest is sent (Slack, Discord, n8n or ntfy URL). Set as a Secret. */
  ALERT_WEBHOOK_URL?: string;
  /** api.data.gov key; GSA Auctions needs it. Falls back to the shared DEMO_KEY. */
  DATA_GOV_API_KEY?: string;
}

const DAILY_CRON = "0 14 * * *"; // keep in step with wrangler.toml
const DATA_MAP_URI = "samgov://data-map/state-local";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  // Compare against the longer length so length differences don't short-circuit.
  const len = Math.max(x.length, y.length);
  let diff = x.length ^ y.length;
  for (let i = 0; i < len; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function authorized(req: Request, env: Env): boolean {
  if (!env.MCP_AUTH_TOKEN) return false; // fail closed if the secret isn't set
  const header = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(header);
  return !!m && timingSafeEqual(m[1].trim(), env.MCP_AUTH_TOKEN);
}

/** Run one tool and return the {ok,data,_meta} / {ok:false,error} envelope (shared by /mcp and /api). */
async function runEnvelope(
  sam: any,
  name: string,
  args: unknown,
  cacheCfg: CacheCfg | undefined,
): Promise<{ envelope: Record<string, unknown>; isError: boolean }> {
  const store: CacheStore | undefined = cacheCfg
    ? { ...cacheCfg, hits: 0, misses: 0, oldestAgeSeconds: 0 }
    : undefined;
  const exec = async () => {
    try {
      const raw = await runTool(name, (args ?? {}) as Record<string, unknown>, sam);
      const data = isMetaBundle(raw) ? raw.data : raw;
      const baseMeta = isMetaBundle(raw) ? buildMeta(raw.meta) : buildMeta({});
      const _meta = store
        ? {
            ...baseMeta,
            cache: {
              hits: store.hits,
              misses: store.misses,
              servedFromCache: store.hits > 0,
              ...(store.hits > 0
                ? {
                    oldestCachedAgeSeconds: store.oldestAgeSeconds,
                    note: "Some upstream data came from a cache (10 minutes for notices and exclusion checks, up to a week for reference data). Add ?cache=off to the MCP URL for live data.",
                  }
                : {}),
            },
          }
        : baseMeta;
      return { envelope: { ok: true, data, _meta }, isError: false };
    } catch (err) {
      return { envelope: { ok: false, error: toToolError(err, name) }, isError: true };
    }
  };
  return store ? cacheALS.run(store, exec) : exec();
}

function buildServer(
  env: Env,
  toolsetParam: string | null,
  cacheCfg: CacheCfg | undefined,
): Server {
  // Profile precedence: ?toolsets= on the URL, then the Worker default, then all tools.
  const toolsetSpec = toolsetParam ?? env.MCP_SAM_GOV_TOOLSETS;
  const allNames = TOOLS.map((t: any) => t.name);
  const ts = resolveToolsets(toolsetSpec, allNames);
  const loaded: Set<string> = ts.loaded;
  const isAll = ts.sets.length === 1 && ts.sets[0] === "all";

  const notes: string[] = [];
  if (!isAll) {
    notes.push(
      `Loaded toolsets: ${ts.sets.join(", ")} (${loaded.size}/${TOOLS.length} tools). ` +
        `Other toolsets: ${ALL_TOOLSET_NAMES.filter((n: string) => !ts.sets.includes(n))
          .map((n: string) => `${n} (${(TOOLSET_HINTS as Record<string, string>)[n]})`)
          .join("; ")}.`,
    );
  }
  for (const u of ts.unknown) {
    notes.push(`Unknown toolset '${u}' ignored; valid: ${ALL_TOOLSET_NAMES.join(", ")}.`);
  }
  if (ts.fellBack) notes.push("No valid toolset names given; all tools loaded.");

  const sam = new SamGovClient({
    apiKey: env.SAM_GOV_API_KEY?.trim() || undefined,
  });

  const server = new Server(
    { name: "mcp-sam-gov", version: "1.17.0" },
    {
      capabilities: { tools: {}, resources: {} },
      ...(notes.length ? { instructions: notes.join(" ") } : {}),
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: filterToolsFor(TOOLS, loaded).map((t: any) => ({
      name: t.name,
      description: t.description,
      inputSchema: zodToJsonSchema(t.inputSchema),
      annotations: toolAnnotations(t.name),
    })),
  }));

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: DATA_MAP_URI,
        name: "State & local data map",
        description:
          "Jurisdiction → verified tool call → row count for every allowlisted state/local dataset.",
        mimeType: "text/markdown",
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    if (req.params.uri !== DATA_MAP_URI) {
      throw new Error(`Unknown resource: ${req.params.uri}`);
    }
    return {
      contents: [
        {
          uri: DATA_MAP_URI,
          mimeType: "text/markdown",
          text: renderDataMapMarkdown(),
        },
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (TOOLS.some((t: any) => t.name === name) && !loaded.has(name)) {
      return {
        content: [
          { type: "text", text: JSON.stringify(toolNotLoadedEnvelope(name, ts.sets), null, 2) },
        ],
        isError: true,
      };
    }
    const { envelope, isError } = await runEnvelope(sam, name, args, cacheCfg);
    return {
      content: [{ type: "text", text: JSON.stringify(envelope, null, 2) }],
      ...(isError ? { isError: true } : {}),
    };
  });

  return server;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    relayCfg = env.GOV_RELAY_URL && env.RELAY_TOKEN ? { base: env.GOV_RELAY_URL.replace(/\/$/, ""), token: env.RELAY_TOKEN } : undefined;

    if (url.pathname === "/health") {
      return new Response("ok");
    }

    if (url.pathname === "/app" || url.pathname === "/app/") {
      // The page itself holds no data and no secrets; it asks for the token in the browser.
      return new Response(APP_HTML, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-robots-tag": "noindex, nofollow",
          "referrer-policy": "no-referrer",
        },
      });
    }

    if (url.pathname === "/api/diag") {
      // Reachability of the upstream APIs from this Worker (fixed list, no user-supplied URLs).
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const targets: [string, string, RequestInit?][] = [
        ["usaspending", "https://api.usaspending.gov/api/v2/references/toptier_agencies/"],
        ["usaspending-post", "https://api.usaspending.gov/api/v2/autocomplete/naics/", { method: "POST", headers: { "content-type": "application/json" }, body: '{"search_text":"computer","limit":2}' }],
        ["sam", "https://sam.gov/api/prod/sgs/v1/search/?index=opp&page=0&size=1&mode=search&q=test"],
        ["treasury", "https://www.treasury.gov/ofac/downloads/sdn.csv", { method: "HEAD" }],
        ["ofac-service", "https://sanctionslistservice.ofac.treas.gov/", { method: "HEAD" }],
      ];
      const out = await Promise.all(
        targets.map(async ([name, u, init]) => {
          const t0 = Date.now();
          try {
            const r = await rawFetch(u, { ...(init ?? {}), redirect: "manual", signal: AbortSignal.timeout(8000) });
            return { name, status: r.status, ms: Date.now() - t0, location: r.headers.get("location") };
          } catch (e: any) {
            return { name, error: String(e?.message || e), ms: Date.now() - t0 };
          }
        }),
      );
      return json({ colo: (req as any).cf?.colo, results: out });
    }

    if (url.pathname === "/api/grants/search" && req.method === "POST") {
      // Grants.gov search with the filters the packaged tool does not expose. Values are checked against allow-lists first.
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => ({}));
      const cfg = cacheFor(env, ctx);
      const exec = () => searchGrants(grantPayload(b));
      try {
        return json(cfg ? await cacheALS.run({ ...cfg, hits: 0, misses: 0, oldestAgeSeconds: 0 }, exec) : await exec());
      } catch (e: any) {
        return json({ error: "Grants.gov search unavailable: " + String(e?.message || e) }, 502);
      }
    }

    // Calendar of pipeline deadlines. The download needs the bearer token. The subscribe link carries its own secret
    // key so a calendar app (which cannot send headers) can poll it; it exposes deadlines only, and can be reset.
    if (url.pathname === "/api/calendar.ics" && req.method === "GET") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      if (!env.DB) return json({ error: "Storage is not set up." }, 503);
      return new Response(await buildIcs(env.DB), { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": 'attachment; filename="bid-deadlines.ics"', "cache-control": "no-store" } });
    }
    if (url.pathname === "/api/calendar/key" && (req.method === "GET" || req.method === "POST")) {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      if (!env.CACHE) return json({ error: "No key-value store is bound." }, 503);
      let key = await env.CACHE.get("settings:calkey");
      if (req.method === "POST" || !key) {
        // POST always makes a new key (reset). GET only creates one the first time.
        if (req.method === "GET" && !url.searchParams.has("create")) return json({ url: null });
        key = [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, "0")).join("");
        await env.CACHE.put("settings:calkey", key);
      }
      return json({ url: `${url.origin}/cal/${key}.ics` });
    }
    const calM = /^\/cal\/([0-9a-f]{48})\.ics$/.exec(url.pathname);
    if (calM && req.method === "GET") {
      const key = env.CACHE ? await env.CACHE.get("settings:calkey") : null;
      if (!key || key !== calM[1] || !env.DB) return new Response("Not found", { status: 404 });
      return new Response(await buildIcs(env.DB), { headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=900" } });
    }

    if (url.pathname === "/api/auctions" && req.method === "GET") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      try {
        return json(await loadAuctions(env.CACHE, env.DATA_GOV_API_KEY?.trim() || undefined, url.searchParams.has("refresh")));
      } catch (e: any) {
        return json({ error: "GSA Auctions unavailable: " + String(e?.message || e) }, 502);
      }
    }

    if (url.pathname === "/api/grants/agencies") {
      // Department list for the Grants tab dropdown. Grants.gov only filters by a pipe-joined list of
      // sub-agency codes, so each department's value is built from its current sub-agencies.
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const key = "grants-agencies:v1";
      const hit = env.CACHE ? await env.CACHE.get(key, "json") : null;
      if (hit) return json(hit);
      try {
        const r = await fetch("https://api.grants.gov/v1/api/search2", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rows: 1, oppStatuses: "forecasted|posted" }),
          signal: AbortSignal.timeout(15000),
        });
        const j: any = await r.json();
        const agencies = (j?.data?.agencies ?? []).map((a: any) => ({
          label: a.label,
          value: (a.subAgencyOptions?.length ? a.subAgencyOptions.map((x: any) => x.value) : [a.value]).join("|"),
        }));
        if (!agencies.length) return json({ error: "Grants.gov returned no agency list" }, 502);
        const body = { agencies };
        if (env.CACHE) ctx.waitUntil(env.CACHE.put(key, JSON.stringify(body), { expirationTtl: 43200 }));
        return json(body);
      } catch (e: any) {
        return json({ error: "Grants.gov agency list unavailable: " + String(e?.message || e) }, 502);
      }
    }

    if (url.pathname === "/api/tools" || url.pathname === "/api/tool") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      if (url.pathname === "/api/tools") {
        return json({
          tools: TOOLS.map((t: any) => ({
            name: t.name,
            description: t.description,
            inputSchema: zodToJsonSchema(t.inputSchema),
          })),
        });
      }
      if (req.method !== "POST") return json({ error: "POST required" }, 405);
      let body: any;
      try {
        body = await req.json();
      } catch {
        return json({ error: "invalid JSON body" }, 400);
      }
      const name = typeof body?.name === "string" ? body.name : "";
      if (!TOOLS.some((t: any) => t.name === name)) return json({ error: `unknown tool '${name}'` }, 404);
      const cache = cacheFor(env, ctx, { off: url.searchParams.get("cache") === "off", refresh: body?.refresh === true });
      const sam = new SamGovClient({ apiKey: env.SAM_GOV_API_KEY?.trim() || undefined });
      const { envelope } = await runEnvelope(sam, name, body?.args, cache);
      return json(envelope, 200);
    }

    if (url.pathname === "/api/profile") {
      // One short description of the company, used to rank notices by fit. Stored in KV so it follows you across devices.
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      if (!env.CACHE) return json({ error: "KV is not set up" }, 503);
      if (req.method === "GET") return json({ profile: (await env.CACHE.get("settings:profile")) || "" });
      if (req.method === "PUT") {
        const b: any = await req.json().catch(() => ({}));
        const text = String(b.profile || "").trim().slice(0, 1500);
        if (text) await env.CACHE.put("settings:profile", text); else await env.CACHE.delete("settings:profile");
        return json({ ok: true });
      }
    }

    if (url.pathname === "/api/portals" || url.pathname === "/api/portals/check") {
      // Local bid-portal directory, with the last link-check results saved in KV (one record, trimmed to the current links).
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const saved = env.CACHE ? ((await env.CACHE.get("portals:check", "json")) as { results?: Record<string, LinkState> } | null) : null;
      const prev = saved?.results ?? {};
      if (url.pathname === "/api/portals") return json({ portals: PORTALS, links: LINKS, batchSize: CHECK_BATCH, results: prev });
      if (req.method !== "POST") return json({ error: "use POST" }, 405);
      const b = Number(url.searchParams.get("batch") ?? 0);
      if (!Number.isInteger(b) || b < 0 || b >= batchCount()) return json({ error: "bad batch" }, 400);
      const fresh = await checkBatch(b);
      const merged: Record<string, LinkState> = {};
      for (const l of LINKS) { const r = fresh[l] ?? prev[l]; if (r) merged[l] = r; }
      if (env.CACHE) await env.CACHE.put("portals:check", JSON.stringify({ results: merged }));
      return json({ batch: b, batches: batchCount(), results: fresh });
    }

    if (url.pathname === "/api/entity") {
      // Business profile for a UEI. With no ?uei= it uses the one saved for this dashboard (KV, so it follows you across devices).
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      if (req.method === "DELETE") {
        if (env.CACHE) await env.CACHE.delete("settings:uei");
        return json({ ok: true });
      }
      if (req.method !== "GET") return json({ error: "GET or DELETE required" }, 405);
      const given = url.searchParams.get("uei");
      const uei = normalizeUei(given || (env.CACHE ? await env.CACHE.get("settings:uei") : "") || "");
      if (!uei) return json({ uei: null });
      if (!UEI_RE.test(uei)) return json({ error: "A UEI is 12 letters and numbers." }, 400);
      const sam = new SamGovClient({ apiKey: env.SAM_GOV_API_KEY?.trim() || undefined });
      const cache = cacheFor(env, ctx, { off: url.searchParams.get("cache") === "off" });
      const run = async (name: string, args: Record<string, unknown>) => (await runEnvelope(sam, name, args, cache)).envelope;
      const profile = await loadEntity(
        uei,
        { samKey: env.SAM_GOV_API_KEY?.trim() || undefined, kv: env.CACHE, fresh: url.searchParams.get("cache") === "off", fallback: env.ENTITY_FALLBACK?.trim().toLowerCase() !== "off" },
        run,
      );
      if (given && url.searchParams.get("save") === "1" && env.CACHE) await env.CACHE.put("settings:uei", uei);
      return json(profile);
    }

    if (url.pathname === "/api/rank" && req.method === "POST") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => ({}));
      const profile = String(b.profile || (env.CACHE ? await env.CACHE.get("settings:profile") : "") || "").trim();
      const items: { id: string; text: string }[] = Array.isArray(b.items) ? b.items.slice(0, 300) : [];
      if (!profile) return json({ error: "Describe your company first." }, 400);
      try {
        const r = await rankTexts(items.map((i) => String(i.text || "")), profile);
        return json({ results: items.map((i, k) => ({ id: i.id, ...r[k] })) });
      } catch (e: any) {
        return json({ error: String(e?.message || e) }, 502);
      }
    }

    if (url.pathname === "/api/categorize" && req.method === "POST") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const b: any = await req.json().catch(() => ({}));
      const items: { id: string; text: string }[] = Array.isArray(b.items) ? b.items.slice(0, 400) : [];
      try {
        const c = await categorizeTexts(items.map((i) => String(i.text || "")));
        return json({ results: items.map((i, k) => ({ id: i.id, category: c[k] })) });
      } catch (e: any) {
        return json({ error: String(e?.message || e) }, 502);
      }
    }

    if (url.pathname === "/api/alerts") {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const hook = env.ALERT_WEBHOOK_URL?.trim();
      if (req.method === "GET") return json({ configured: !!hook, kind: hook ? (/(^|\/\/)ntfy\./.test(hook) ? "ntfy" : "webhook") : null });
      if (req.method === "POST") {
        if (!hook) return json({ error: "No alert webhook is set. Add the ALERT_WEBHOOK_URL secret." }, 400);
        const due = env.DB ? await collectDue(env.DB) : [];
        const err = await sendWebhook(hook, "Test alert from your gov contracting dashboard.\n" + (due.length ? digestText(due) : "Nothing is due in the next 3 days."), due);
        return err ? json({ error: err }, 502) : json({ ok: true });
      }
    }

    if (url.pathname.startsWith("/api/store")) {
      if (!authorized(req, env)) return json({ error: "unauthorized" }, 401);
      const sam = new SamGovClient({ apiKey: env.SAM_GOV_API_KEY?.trim() || undefined });
      const cache = cacheFor(env, ctx);
      return handleStore(req, url, env.DB, async (name, args) => (await runEnvelope(sam, name, args, cache)).envelope);
    }

    if (url.pathname !== "/mcp") {
      return new Response("Not found", { status: 404 });
    }

    if (!authorized(req, env)) {
      return new Response(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: {
          "content-type": "application/json",
          "www-authenticate": 'Bearer realm="mcp-sam-gov"',
        },
      });
    }

    // Stateless: a fresh server + transport per request, no session storage.
    const cacheCfg = cacheFor(env, ctx, { off: url.searchParams.get("cache") === "off" });
    const server = buildServer(env, url.searchParams.get("toolsets"), cacheCfg);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    return transport.handleRequest(req);
  },

  // Daily cron: refresh saved searches so new notices are flagged in the dashboard.
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.DB) return;
    relayCfg = env.GOV_RELAY_URL && env.RELAY_TOKEN ? { base: env.GOV_RELAY_URL.replace(/\/$/, ""), token: env.RELAY_TOKEN } : undefined;
    const sam = new SamGovClient({ apiKey: env.SAM_GOV_API_KEY?.trim() || undefined });
    const cache = cacheFor(env, ctx);
    const run = async (name: string, args: Record<string, unknown>) => (await runEnvelope(sam, name, args, cache)).envelope;
    if (_event.cron !== DAILY_CRON) {
      // Every few hours: work through the watched states' portals a slice at a time.
      ctx.waitUntil(refreshWatched(env.DB, run));
      return;
    }
    // Daily: clean up expired rows, refresh saved searches and send the digest.
    ctx.waitUntil(env.DB.prepare("DELETE FROM http_cache WHERE expires_at < ?1").bind(Date.now()).run().catch(() => {}));
    ctx.waitUntil(purgeLocal(env.DB).catch(() => {}));
    ctx.waitUntil(purgeRecompetes(env.DB).catch(() => {}));
    ctx.waitUntil(
      runDailyAlerts(env.DB, run, env.ALERT_WEBHOOK_URL?.trim() || undefined, env.CACHE ? await env.CACHE.get("settings:profile") : null),
    );
  },
};
