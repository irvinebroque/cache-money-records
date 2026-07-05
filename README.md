# Cache Money Records

Cache Money Records is a Cloudflare Workers demo for Workers Cache. The joke is simple: Cash Money Records becomes Cache Money Records, and the Worker literally caches money records.

The important part is not the joke. The important part is the shape of the program:

- A default gateway entrypoint runs on every request.
- Named `WorkerEntrypoint` classes do the expensive work.
- Workers Cache sits between the gateway and those named entrypoints through `ctx.exports`.
- Cache behavior is controlled with normal response headers: `Cache-Control`, `Vary`, and `Cache-Tag`.
- Writes call `ctx.cache.purge()` from the cached entrypoint that owns the cached responses.

## Run It

```sh
npm install
npm run dev
```

Open:

```txt
http://localhost:8787/
```

Local development shows the request flow and response contract. To see real `Cf-Cache-Status: MISS`, `HIT`, and `UPDATING` behavior, deploy to Cloudflare:

```sh
npx wrangler deploy
```

## Demo Pages

The demo pages are separate from the API endpoints. Each page shows a reference architecture diagram, the exact request it sends, response headers, and response body.

| Page | API request | Point |
| --- | --- | --- |
| `/demo/the-block-is-hot` | `GET /api/records/tha-block-is-hot` | Render once on MISS, then serve the cached representation without running the inner entrypoint. |
| `/demo/bling-bling-ledger` | `GET /api/royalties/bling-bling` | Keep auth dynamic while safely caching the expensive read per payee with `ctx.props`. |
| `/demo/mannie-fresh-receipts` | `GET /api/mannie-fresh/receipts?era=late-90s&utm_source=mixtape` | Improve hit ratio by mapping equivalent URLs to one cache key; freshness still comes from TTL and purges. |
| `/demo/back-that-cache-up` | `POST /api/back-that-cache-up/bling-bling` | Invalidate cached read models from the entrypoints that own those cache entries. |

Each page runs its request automatically on load and has a button to run it again. On a deployed Worker, run a page twice and watch `Cf-Cache-Status` plus the body `runId` to prove when the cached entrypoint did or did not run.

## API Endpoints

The API endpoints are intentionally plain JSON or HTML. They are the things the demo pages call.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/records` | Cached record catalog |
| `GET /api/records/:slug` | Cached record detail for `back-that-azz-up`, `tha-block-is-hot`, or `bling-bling` |
| `GET /api/royalties/:slug?artist=juvenile` | Cached per-artist royalty ledger |
| `GET /api/royalties/:slug` with `Authorization: Bearer mannie-fresh` | Same ledger pattern, using the bearer as the payee |
| `GET /api/mannie-fresh/receipts?era=late-90s&utm_source=anything` | Cached producer receipts with a normalized cache key |
| `POST /api/back-that-cache-up/:slug` | Purges cached responses related to one record |

Useful deployed smoke test:

```sh
curl -i -H 'Accept: application/json' https://<your-worker>/api/records/bling-bling
curl -i -H 'Accept: application/json' https://<your-worker>/api/records/bling-bling
```

The first request should be a `MISS`. The second should be a `HIT`, and the JSON `runId` should be identical.

## Request Flow

Most reads follow this shape:

```mermaid
flowchart LR
  Client[Client] --> Gateway[default entrypoint<br/>cache disabled]
  Gateway --> Cache[Workers Cache<br/>for named entrypoint]
  Cache -- HIT --> Gateway
  Cache -- MISS --> Inner[Named WorkerEntrypoint<br/>expensive work]
  Inner --> Cache
  Gateway --> Response[Response to client]
```

Why the default entrypoint is not cached:

- It authenticates, normalizes, routes, and strips bypass-triggering headers.
- It must run on every request.
- Caching it would skip gateway logic on a hit.
- The cached work lives behind named entrypoints instead.

The Wrangler config makes that explicit:

```jsonc
"cache": {
  "enabled": true
},
"exports": {
  "default": { "type": "worker", "cache": { "enabled": false } },
  "TheBlockIsHot": { "type": "worker", "cache": { "enabled": true } },
  "BlingBlingLedger": { "type": "worker", "cache": { "enabled": true } },
  "MannieFreshReceipts": { "type": "worker", "cache": { "enabled": true } }
}
```

## What Each Demo Proves

### The Block Is Hot

`TheBlockIsHot` is the cached catalog entrypoint. It returns record data for songs including `Back That Azz Up`, `Tha Block Is Hot`, and `Bling Bling`.

The point: Workers Cache lets an inner entrypoint behave like a server-rendered origin. It can render once on a miss, attach ordinary HTTP cache headers, and then stop running while the cached representation is fresh or being refreshed in the background.

```mermaid
flowchart LR
  Client[Accept: application/json] --> Gateway[Normalize Accept]
  Gateway --> Cache[Workers Cache<br/>TheBlockIsHot]
  Cache -- MISS --> Records[Price record<br/>create runId]
  Records --> Headers[Cache-Control<br/>Vary: Accept<br/>Cache-Tag]
  Headers --> Cache
  Cache -- HIT --> Client
```

Look for:

- `Cache-Control: public, max-age=60, stale-while-revalidate=600`
- `Vary: Accept`
- `Cache-Tag: records,record:<slug>`
- A stable `runId` on cache hits

This connects to two Workers Cache features from the docs and blog post: cached Worker entrypoints and `Vary`. One URL can have multiple cached representations, and JSON and HTML are separate variants because the response uses `Vary: Accept`.

### Bling Bling Ledger

`BlingBlingLedger` is the authenticated, per-artist cache demo. The gateway can receive `Authorization: Bearer mannie-fresh`, but it removes `Authorization` before calling the cached entrypoint. The artist identity moves into `ctx.props`.

The point: Workers Cache can make authenticated read APIs cacheable without choosing between correctness and hit ratio. The gateway still runs every time to authorize the caller, but the expensive ledger entrypoint is cached per `ctx.props`, so one payee cannot receive another payee's cached response.

```mermaid
flowchart LR
  Client[Authorization bearer] --> Gateway[Authenticate<br/>strip Authorization]
  Gateway --> Props[props.artist]
  Props --> Cache[Workers Cache<br/>key includes ctx.props]
  Cache -- MISS --> Ledger[Expensive royalty math]
  Ledger --> Client[Per-artist ledger]
```

Look for:

- `payee` in the JSON response
- `cacheDemo.propsAreInTheCacheKey: true`
- `Cache-Tag` values for `ledger`, `record:<slug>`, and `payee:<artist>`
- Different cached responses when the payee changes

This connects to the blog post's multi-tenant safety story. The token does not become the cache key, and the response is not globally shared across all authenticated users. The trusted identity in `ctx.props` partitions the cache automatically for calls through `ctx.exports`.

### Mannie Fresh Receipts

`MannieFreshReceipts` shows custom cache keys. The public URL can contain tracking parameters, but the gateway chooses a canonical cache key for the inner entrypoint.

The point: this example is not saying the cache is always fresh because query parameters were stripped. It is saying the cache key should match the thing that actually changes the response. If `utm_source=mixtape` and `utm_source=billboard` produce identical receipts, they should share one cached response. Freshness still comes from `Cache-Control`, `stale-while-revalidate`, and explicit purges.

```mermaid
flowchart LR
  Client[?era=late-90s<br/>utm_source=mixtape] --> Gateway[Keep era<br/>drop tracking params]
  Gateway --> Key[cf.cacheKey<br/>/api/mannie-fresh/receipts?era=late-90s]
  Key --> Cache[Workers Cache<br/>MannieFreshReceipts]
  Cache -- MISS --> Receipts[Build producer receipts]
  Cache -- HIT --> Client
```

Look for:

- `cacheDemo.customCacheKey`
- `ignoredParams` in the response body
- Stable `runId` even when `utm_source` changes

This connects to the cache-key controls in Workers Cache. A gateway can protect hit ratio by collapsing URLs that are different for analytics but identical for rendering, while still leaving meaningful inputs like `era` in the key.

### Back That Cache Up

`Back That Cache Up` is the write path. `POST` requests are not cacheable, so the gateway always runs. The important part is what happens after the write: each cached entrypoint purges the tags it owns.

The point: Workers Cache gives the Worker code a first-class invalidation path. You do not purge a zone or a separate product. The entrypoint that produced the cached response can purge its own `Cache-Tag` namespace after a write.

```mermaid
flowchart LR
  Client[POST record update] --> Gateway[default entrypoint]
  Gateway --> Records[TheBlockIsHot.invalidateRecord]
  Gateway --> Ledger[BlingBlingLedger.invalidateRecord]
  Gateway --> Receipts[MannieFreshReceipts.invalidateRecord]
  Records --> PurgeA[ctx.cache.purge<br/>record tag]
  Ledger --> PurgeB[ctx.cache.purge<br/>ledger tags]
  Receipts --> PurgeC[ctx.cache.purge<br/>receipt tags]
```

Look for:

- A `202` response
- `Cache-Control: no-store` on the write response
- One purge result per cached entrypoint
- A new `MISS` on the next matching read after purge

This connects to programmatic purges by tag and the per-entrypoint cache model. A purge is scoped to the entrypoint that calls it. The gateway does not purge on behalf of the cached entrypoints. It asks each entrypoint to invalidate its own cache.

## Code Map

| Code | Role |
| --- | --- |
| `src/index.ts` default export | Uncached gateway, page router, auth, header normalization, custom cache keys, write routing |
| `TheBlockIsHot` | Cached catalog read entrypoint |
| `BlingBlingLedger` | Cached authenticated royalty ledger entrypoint with `ctx.props` |
| `MannieFreshReceipts` | Cached producer receipt entrypoint with gateway-selected cache key |
| `renderDemoPage()` | Frontend page that visualizes architecture and runs the live API request |
| `wrangler.jsonc` | Workers Cache and per-entrypoint cache configuration |

## How To Present It

1. Start at `/` and explain that the UI pages are not the cached APIs. They are teaching pages.
2. Open `/demo/the-block-is-hot` and run it twice. Point at `Cf-Cache-Status`, `Vary`, and stable `runId`.
3. Open `/demo/bling-bling-ledger`. Explain why the gateway strips `Authorization` and why `ctx.props` is safer than token-shaped cache keys.
4. Open `/demo/mannie-fresh-receipts`. Change `utm_source` and explain that this is cache-key normalization, not a freshness mechanism.
5. Open `/demo/back-that-cache-up`. Run the purge, then return to a read endpoint and show a fresh miss.

## Verification

```sh
npx tsc --noEmit
npm test
npx wrangler deploy --dry-run
```

The local Workers test pool may warn that its Miniflare config parser does not yet recognize the preview `exports` field. Wrangler `4.107.0` accepts the config and `wrangler deploy --dry-run` validates the deploy path.

## Why This Demo Exists

Traditional CDN cache demos usually stop at "put a cache in front of a public URL." This demo shows the more interesting Workers Cache unlock: the cache can sit inside one deployable Worker, between parts of the app.

That lets the code compose cache stages like normal application architecture:

- Gateway logic stays dynamic.
- Expensive read models become cached inner entrypoints.
- Authenticated data is partitioned with `ctx.props`.
- Tracking noise is removed with `cf.cacheKey`.
- Writes invalidate by tags from the entrypoints that own cached responses.

That is the point of Cache Money Records: not just fewer invocations, but a cleaner way to design cached Workers applications.
