import { WorkerEntrypoint } from "cloudflare:workers";

interface MoneyRecord {
	readonly slug: string;
	readonly title: string;
	readonly artist: string;
	readonly year: number;
	readonly producer: string;
	readonly featured: readonly string[];
	readonly catalogCents: number;
	readonly blockHeat: number;
	readonly hook: string;
	readonly cacheAngle: string;
}

interface LedgerProps {
	artist: string;
	vault: string;
}

interface DemoFlowStep {
	readonly label: string;
	readonly detail: string;
}

interface DemoPage {
	readonly slug: string;
	readonly title: string;
	readonly kicker: string;
	readonly summary: string;
	readonly point: string;
	readonly feature: string;
	readonly method: "GET" | "POST";
	readonly apiPath: string;
	readonly headers?: Readonly<Record<string, string>>;
	readonly flow: readonly DemoFlowStep[];
	readonly watch: readonly string[];
	readonly experiment: string;
}

const LABEL = "Cache Money Records";
const JSON_TYPE = "application/json; charset=utf-8";
const HTML_TYPE = "text/html; charset=utf-8";

const MONEY_RECORDS = [
	{
		slug: "back-that-azz-up",
		title: "Back That Azz Up",
		artist: "Juvenile",
		year: 1998,
		producer: "Mannie Fresh",
		featured: ["Mannie Fresh", "Lil Wayne"],
		catalogCents: 5042000,
		blockHeat: 98,
		hook: "A cold cache makes everybody wait. Back that cache up once and let the next request hit.",
		cacheAngle: "Stale-while-revalidate keeps the party moving while the Worker refreshes in the background.",
	},
	{
		slug: "tha-block-is-hot",
		title: "Tha Block Is Hot",
		artist: "Lil Wayne",
		year: 1999,
		producer: "Mannie Fresh",
		featured: ["B.G.", "Juvenile"],
		catalogCents: 3600000,
		blockHeat: 99,
		hook: "The block is hot because the upper tier filled once and the lower tiers stop calling the Worker.",
		cacheAngle: "Tiered cache turns one global miss into hits from everywhere else.",
	},
	{
		slug: "bling-bling",
		title: "Bling Bling",
		artist: "B.G.",
		year: 1999,
		producer: "Mannie Fresh",
		featured: ["Big Tymers", "Hot Boys"],
		catalogCents: 4700000,
		blockHeat: 96,
		hook: "Bling bling is what the royalty ledger does after the expensive math is cached per artist.",
		cacheAngle: "ctx.props keeps authenticated cache entries separated without keying on bearer tokens.",
	},
] as const satisfies readonly MoneyRecord[];

const DEMO_PAGES = [
	{
		slug: "the-block-is-hot",
		title: "The Block Is Hot",
		kicker: "Cached catalog reads with Vary",
		summary: "One record URL can return HTML or JSON. The gateway normalizes Accept, then the cached TheBlockIsHot entrypoint owns the cache headers, tags, and variants.",
		point: "Workers Cache lets an inner entrypoint behave like a server-rendered origin: render once on MISS, then serve the same representation from cache without running that entrypoint again.",
		feature: "Vary: Accept plus stale-while-revalidate on a named WorkerEntrypoint",
		method: "GET",
		apiPath: "/api/records/tha-block-is-hot",
		headers: { Accept: "application/json" },
		flow: [
			{ label: "Client", detail: "Requests the catalog record as JSON." },
			{ label: "Default gateway", detail: "Always runs because cache is disabled for default." },
			{ label: "Workers Cache", detail: "Looks up TheBlockIsHot by entrypoint, path, version, and Accept variant." },
			{ label: "TheBlockIsHot", detail: "Runs only on MISS, prices the record, and returns Cache-Control, Vary, and Cache-Tag." },
			{ label: "Response", detail: "HIT skips the entrypoint. MISS stores the response for the next request." },
		],
		watch: ["Cf-Cache-Status should move from MISS to HIT after deployment.", "runId and pricedAt stay stable on HIT.", "Vary: Accept means HTML and JSON are separate cached variants."],
		experiment: "Run the same request twice, then change Accept to text/html and watch it fill a separate variant.",
	},
	{
		slug: "bling-bling-ledger",
		title: "Bling Bling Ledger",
		kicker: "Authenticated cache entries partitioned by ctx.props",
		summary: "The gateway accepts an Authorization header, strips it before the cached call, and passes the payee through ctx.props so each artist gets a safe ledger cache entry.",
		point: "Workers Cache makes authenticated reads cacheable without leaking data: the gateway still authorizes every request, while ctx.props partitions the cached backend response per payee.",
		feature: "Per-user caching without keying the cache on bearer tokens",
		method: "GET",
		apiPath: "/api/royalties/bling-bling",
		headers: { Accept: "application/json", Authorization: "Bearer mannie-fresh" },
		flow: [
			{ label: "Client", detail: "Sends an authenticated royalty lookup." },
			{ label: "Default gateway", detail: "Authenticates the bearer, strips Authorization, and sets props.artist." },
			{ label: "Workers Cache", detail: "Keys BlingBlingLedger by entrypoint, path, and ctx.props." },
			{ label: "BlingBlingLedger", detail: "Runs expensive royalty math only on MISS and tags ledger responses." },
			{ label: "Response", detail: "A different artist receives a different cached ledger for the same URL path." },
		],
		watch: ["Authorization is accepted by the gateway but does not reach the cached entrypoint.", "payee comes from ctx.props.", "Cache-Tag includes ledger, record, and payee tags for targeted purge."],
		experiment: "Change the bearer to juvenile or add ?artist=juvenile to see a separate cache entry for the same record path.",
	},
	{
		slug: "mannie-fresh-receipts",
		title: "Mannie Fresh Receipts",
		kicker: "Custom cache keys collapse campaign noise",
		summary: "Tracking parameters are useful for marketing and terrible for hit ratio. The gateway forwards the request with cf.cacheKey so utm_source does not create a different receipt cache entry for identical content.",
		point: "This is not about making the cache fresher. It is about making the key correct: requests that produce the same receipt should share one cache entry, while freshness still comes from Cache-Control and purges.",
		feature: "Gateway-selected cf.cacheKey for a cached inner entrypoint",
		method: "GET",
		apiPath: "/api/mannie-fresh/receipts?era=late-90s&utm_source=mixtape",
		headers: { Accept: "application/json" },
		flow: [
			{ label: "Client", detail: "Requests producer receipts with noisy campaign params." },
			{ label: "Default gateway", detail: "Keeps era and drops tracking params from the cache key." },
			{ label: "Workers Cache", detail: "Looks up MannieFreshReceipts under /api/mannie-fresh/receipts?era=late-90s." },
			{ label: "MannieFreshReceipts", detail: "Runs only on MISS and issues producer receipt data." },
			{ label: "Response", detail: "Different utm_source values share one cached response." },
		],
		watch: ["cacheDemo.customCacheKey shows the canonical key.", "utm_source is ignored for caching but still allowed on the public URL.", "The receipt response is tagged by producer and record."],
		experiment: "Change utm_source to anything. The canonical cache key stays the same.",
	},
	{
		slug: "back-that-cache-up",
		title: "Back That Cache Up",
		kicker: "Programmatic purge from the owning entrypoints",
		summary: "A write path cannot be cached, but it can invalidate every cached read model that depends on the changed record. Each cached entrypoint purges its own tags.",
		point: "Workers Cache gives code a first-class invalidation path: after a write, the entrypoints that own cached responses purge their own tags without touching any zone-level cache.",
		feature: "ctx.cache.purge({ tags }) scoped to the entrypoint that owns cached responses",
		method: "POST",
		apiPath: "/api/back-that-cache-up/bling-bling",
		headers: { Accept: "application/json" },
		flow: [
			{ label: "Client", detail: "Posts a record update event for Bling Bling." },
			{ label: "Default gateway", detail: "Runs because POST is not cacheable and routes the write." },
			{ label: "Purge fanout", detail: "Calls invalidateRecord on TheBlockIsHot, BlingBlingLedger, and MannieFreshReceipts." },
			{ label: "Owned caches", detail: "Each entrypoint calls ctx.cache.purge for its own tags." },
			{ label: "Next read", detail: "The next GET misses, recomputes, and stores fresh money records." },
		],
		watch: ["The response contains one purge result per cached entrypoint.", "The write response is Cache-Control: no-store.", "After purge, the next matching GET should be MISS before returning to HIT."],
		experiment: "Load a record twice to warm it, run this purge, then load the record again.",
	},
] as const satisfies readonly DemoPage[];

type RecordSlug = (typeof MONEY_RECORDS)[number]["slug"];

export class TheBlockIsHot extends WorkerEntrypoint<Env> {
	async fetch(request: Request): Promise<Response> {
		if (!isRead(request)) {
			return methodNotAllowed();
		}

		const url = new URL(request.url);
		const slug = slugAfter(url.pathname, "/api/records/");
		const wantsHtml = acceptsHtml(request);

		if (slug) {
			const record = findRecord(slug);
			if (!record) {
				return json({ error: "Unknown money record", slug }, { status: 404, headers: cacheHeaders("records,miss", 15, 30) });
			}

			const body = recordReadModel(record);
			const headers = recordHeaders([record]);
			return maybeHead(request, wantsHtml ? html(renderRecord(body), { headers }) : json(body, { headers }));
		}

		const body = {
			label: LABEL,
			memo: "This cached entrypoint is the label office. On a HIT, it does not open.",
			runId: crypto.randomUUID(),
			pricedAt: new Date().toISOString(),
			records: MONEY_RECORDS.map((record) => recordReadModel(record).record),
			cacheDemo: {
				entrypoint: "TheBlockIsHot",
				vary: "Accept",
				cacheControl: "public, max-age=60, stale-while-revalidate=600",
				proof: "Repeat the same URL and Accept header. The body runId should stay put on HIT.",
			},
		};

		const headers = recordHeaders(MONEY_RECORDS);
		return maybeHead(request, wantsHtml ? html(renderRecordList(body), { headers }) : json(body, { headers }));
	}

	async invalidateRecord(slug: string): Promise<CachePurgeResult> {
		return purgeOwnedCache(this.ctx, {
			tags: ["records", `record:${normalizeSlug(slug)}`],
		});
	}

	async invalidateAll(): Promise<CachePurgeResult> {
		return purgeOwnedCache(this.ctx, { tags: ["records"] });
	}
}

export class BlingBlingLedger extends WorkerEntrypoint<Env, LedgerProps> {
	async fetch(request: Request): Promise<Response> {
		if (!isRead(request)) {
			return methodNotAllowed();
		}

		const url = new URL(request.url);
		const slug = slugAfter(url.pathname, "/api/royalties/");
		const record = slug ? findRecord(slug) : undefined;
		if (!record) {
			return json({ error: "Unknown royalty record", slug }, { status: 404, headers: cacheHeaders("ledger,miss", 15, 30) });
		}

		const artist = this.ctx.props.artist;
		const ledger = settleRoyalty(record, artist);
		const body = {
			label: LABEL,
			action: "cash-money-record",
			memo: "The gateway authenticated the payee, stripped Authorization, and put the payee in ctx.props.",
			runId: crypto.randomUUID(),
			settledAt: new Date().toISOString(),
			payee: artist,
			vault: this.ctx.props.vault,
			record: {
				slug: record.slug,
				title: record.title,
				artist: record.artist,
			},
			ledger,
			cacheDemo: {
				entrypoint: "BlingBlingLedger",
				propsAreInTheCacheKey: true,
				cacheControl: "public, max-age=45, stale-while-revalidate=300",
				proof: "Change ?artist=juvenile to ?artist=mannie-fresh. Same URL path, different ctx.props, separate cached ledger.",
			},
		};

		return maybeHead(
			request,
			json(body, {
				headers: {
					"Cache-Control": "public, max-age=45, stale-while-revalidate=300",
					"Cache-Tag": [
						"ledger",
						`record:${record.slug}`,
						`payee:${tagPart(artist)}`,
						`ledger:${record.slug}:${tagPart(artist)}`,
					].join(","),
					"X-Cache-Money-Entrypoint": "BlingBlingLedger",
				},
			}),
		);
	}

	async invalidateRecord(slug: string): Promise<CachePurgeResult> {
		return purgeOwnedCache(this.ctx, {
			tags: ["ledger", `record:${normalizeSlug(slug)}`],
		});
	}

	async invalidatePayee(artist: string): Promise<CachePurgeResult> {
		return purgeOwnedCache(this.ctx, {
			tags: ["ledger", `payee:${tagPart(artist)}`],
		});
	}
}

export class MannieFreshReceipts extends WorkerEntrypoint<Env> {
	async fetch(request: Request): Promise<Response> {
		if (!isRead(request)) {
			return methodNotAllowed();
		}

		const url = new URL(request.url);
		const era = normalizeEra(url.searchParams.get("era"));
		const receipts = MONEY_RECORDS.filter((record) => tagPart(record.producer) === "mannie-fresh").map((record) => {
			const producerCut = Math.round((record.catalogCents * 14) / 100 + record.blockHeat * 2500);
			return {
				record: record.title,
				slug: record.slug,
				producer: record.producer,
				era,
				cashable: formatUsd(producerCut),
				cacheTag: `record:${record.slug}`,
			};
		});

		return maybeHead(
			request,
			json(
				{
					label: LABEL,
					producer: "Mannie Fresh",
					memo: "Tracking params are ignored by the gateway's cf.cacheKey, so campaign noise shares one receipt cache entry.",
					era,
					runId: crypto.randomUUID(),
					issuedAt: new Date().toISOString(),
					receipts,
					cacheDemo: {
						entrypoint: "MannieFreshReceipts",
						customCacheKey: `/api/mannie-fresh/receipts?era=${era}`,
						ignoredParams: ["utm_source", "utm_campaign", "fbclid"],
						cacheControl: "public, max-age=120, stale-while-revalidate=900",
					},
				},
				{
					headers: {
						"Cache-Control": "public, max-age=120, stale-while-revalidate=900",
						"Cache-Tag": ["receipts", "producer:mannie-fresh", ...MONEY_RECORDS.map((record) => `record:${record.slug}`)].join(","),
						"X-Cache-Money-Entrypoint": "MannieFreshReceipts",
					},
				},
			),
		);
	}

	async invalidateRecord(slug: string): Promise<CachePurgeResult> {
		return purgeOwnedCache(this.ctx, {
			tags: ["receipts", "producer:mannie-fresh", `record:${normalizeSlug(slug)}`],
		});
	}
}

export default {
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);

		if (isRead(request) && url.pathname === "/") {
			return maybeHead(request, html(renderHome(url), {
				headers: {
					"Cache-Control": "no-store",
					"X-Cache-Money-Gateway": "default-entrypoint-always-runs",
				},
			}));
		}

		if (isRead(request) && url.pathname.startsWith("/demo/")) {
			const demo = findDemoPage(url.pathname);
			if (!demo) {
				return html(renderNotFoundPage(url), { status: 404, headers: { "Cache-Control": "no-store" } });
			}

			return maybeHead(request, html(renderDemoPage(url, demo), {
				headers: {
					"Cache-Control": "no-store",
					"X-Cache-Money-Gateway": "default-entrypoint-always-runs",
				},
			}));
		}

		if (isRead(request) && (url.pathname === "/api/records" || url.pathname.startsWith("/api/records/"))) {
			const forwardedUrl = canonicalUrl(url, []);
			const forwarded = forwardedRead(request, forwardedUrl, (headers) => {
				headers.set("Accept", normalizedAccept(request));
			});

			return gatewayResponse(
				await ctx.exports.TheBlockIsHot.fetch(forwarded, {
					cf: { cacheKey: forwardedUrl.pathname },
				}),
				"TheBlockIsHot",
			);
		}

		if (isRead(request) && url.pathname.startsWith("/api/royalties/")) {
			const artist = authenticatedArtist(request, url);
			if (!artist) {
				return json(
					{
						error: "Pick a payee",
						example: "/api/royalties/bling-bling?artist=juvenile",
						authHeader: "Authorization: Bearer mannie-fresh",
					},
					{ status: 401, headers: { "Cache-Control": "no-store" } },
				);
			}

			const forwardedUrl = canonicalUrl(url, []);
			const forwarded = forwardedRead(request, forwardedUrl, (headers) => {
				headers.delete("Authorization");
				headers.delete("Cookie");
			});

			return gatewayResponse(
				await ctx.exports.BlingBlingLedger({
					props: { artist, vault: `hot-boy-vault:${tagPart(artist)}` },
				}).fetch(forwarded, {
					cf: { cacheKey: forwardedUrl.pathname },
				}),
				"BlingBlingLedger",
			);
		}

		if (isRead(request) && url.pathname === "/api/mannie-fresh/receipts") {
			const forwardedUrl = canonicalUrl(url, ["era"]);
			const forwarded = forwardedRead(request, forwardedUrl);

			return gatewayResponse(
				await ctx.exports.MannieFreshReceipts.fetch(forwarded, {
					cf: { cacheKey: `${forwardedUrl.pathname}${forwardedUrl.search}` },
				}),
				"MannieFreshReceipts",
			);
		}

		if (request.method === "POST" && (url.pathname.startsWith("/api/cash-out/") || url.pathname.startsWith("/api/back-that-cache-up/"))) {
			const slug = slugAfter(url.pathname, "/api/cash-out/") ?? slugAfter(url.pathname, "/api/back-that-cache-up/");
			if (!slug || !findRecord(slug)) {
				return json({ error: "Unknown money record", slug }, { status: 404, headers: { "Cache-Control": "no-store" } });
			}

			const [records, ledgers, receipts] = await Promise.all([
				ctx.exports.TheBlockIsHot.invalidateRecord(slug),
				ctx.exports.BlingBlingLedger.invalidateRecord(slug),
				ctx.exports.MannieFreshReceipts.invalidateRecord(slug),
			]);

			return json(
				{
					label: LABEL,
					action: "back-that-cache-up",
					memo: "A write path purged every cached entrypoint that owns this record's cached reads.",
					slug,
					purges: { records, ledgers, receipts },
				},
				{ status: 202, headers: { "Cache-Control": "no-store" } },
			);
		}

		return json(
			{
				error: "Not found",
				routes: ["/", "/api/records", "/api/records/bling-bling", "/api/royalties/bling-bling?artist=juvenile", "/api/mannie-fresh/receipts"],
			},
			{ status: 404, headers: { "Cache-Control": "no-store" } },
		);
	},
} satisfies ExportedHandler<Env>;

function recordHeaders(records: readonly MoneyRecord[]): Headers {
	const tags = new Set<string>(["records", ...records.map((record) => `record:${record.slug}`), ...records.map((record) => `artist:${tagPart(record.artist)}`)]);
	const headers = cacheHeaders([...tags].join(","), 60, 600);
	headers.set("Vary", "Accept");
	headers.set("X-Cache-Money-Entrypoint", "TheBlockIsHot");
	return headers;
}

function cacheHeaders(tags: string, maxAge: number, swr: number): Headers {
	return new Headers({
		"Cache-Control": `public, max-age=${maxAge}, stale-while-revalidate=${swr}`,
		"Cache-Tag": tags,
	});
}

function recordReadModel(record: MoneyRecord) {
	return {
		label: LABEL,
		runId: crypto.randomUUID(),
		pricedAt: new Date().toISOString(),
		record: {
			slug: record.slug,
			title: record.title,
			artist: record.artist,
			year: record.year,
			producer: record.producer,
			featured: record.featured,
			catalogValue: formatUsd(record.catalogCents),
			blockHeat: record.blockHeat,
			hook: record.hook,
			cacheAngle: record.cacheAngle,
		},
		cacheDemo: {
			entrypoint: "TheBlockIsHot",
			cacheTag: `record:${record.slug}`,
			vary: "Accept",
			proof: "On a HIT, this runId and pricedAt do not change because this entrypoint did not run.",
		},
	};
}

function settleRoyalty(record: MoneyRecord, artist: string) {
	const entropy = expensiveLedgerMath(`${record.slug}:${artist}:${record.catalogCents}`);
	const artistCut = artistOwnsRecord(record, artist) ? 22 : 9;
	const cashableCents = Math.round((record.catalogCents * artistCut) / 100 + entropy * record.blockHeat);

	return {
		artistCutPercent: artistCut,
		blockHeatMultiplier: record.blockHeat,
		expensiveMathUnits: entropy,
		cashableCents,
		cashable: formatUsd(cashableCents),
		advice: cashableCents > 1000000 ? "Bling bling. Cache it before accounting asks again." : "Still worth caching. CPU pennies are money too.",
	};
}

function expensiveLedgerMath(seed: string): number {
	let total = 0;
	for (let index = 0; index < 24000; index += 1) {
		total = (total + seed.charCodeAt(index % seed.length) * (index + 17)) % 100003;
	}
	return total;
}

function artistOwnsRecord(record: MoneyRecord, artist: string): boolean {
	const artistTag = tagPart(artist);
	return tagPart(record.artist) === artistTag || record.featured.some((featured) => tagPart(featured) === artistTag) || tagPart(record.producer) === artistTag;
}

function findRecord(slug: string): MoneyRecord | undefined {
	return MONEY_RECORDS.find((record) => record.slug === normalizeSlug(slug));
}

function slugAfter(pathname: string, prefix: string): RecordSlug | string | undefined {
	if (!pathname.startsWith(prefix)) {
		return undefined;
	}

	const slug = normalizeSlug(pathname.slice(prefix.length).split("/")[0]);
	return slug || undefined;
}

function authenticatedArtist(request: Request, url: URL): string | undefined {
	const bearer = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "").trim();
	const candidate = bearer || url.searchParams.get("artist") || undefined;
	const normalized = candidate ? tagPart(candidate) : undefined;
	if (!normalized) {
		return undefined;
	}

	const known = new Set<string>(["juvenile", "lil-wayne", "bg", "b-g", "birdman", "mannie-fresh", "big-tymers", "hot-boys"]);
	return known.has(normalized) ? normalized : undefined;
}

function canonicalUrl(url: URL, keptParams: readonly string[]): URL {
	const canonical = new URL(url);
	const nextParams = new URLSearchParams();
	for (const name of keptParams) {
		const value = url.searchParams.get(name);
		if (value) {
			nextParams.set(name, name === "era" ? normalizeEra(value) : value);
		}
	}
	canonical.search = nextParams.toString();
	return canonical;
}

function forwardedRead(request: Request, url: URL, editHeaders?: (headers: Headers) => void): Request {
	const headers = new Headers(request.headers);
	editHeaders?.(headers);
	return new Request(url.toString(), {
		method: request.method,
		headers,
	});
}

function normalizedAccept(request: Request): string {
	return acceptsHtml(request) ? "text/html" : "application/json";
}

function acceptsHtml(request: Request): boolean {
	const accept = request.headers.get("Accept") ?? "";
	return accept.includes("text/html") && !accept.includes("application/json");
}

function normalizeEra(value: string | null): string {
	return tagPart(value || "late-90s");
}

function normalizeSlug(value: string): string {
	return tagPart(value);
}

function tagPart(value: string): string {
	return value
		.toLowerCase()
		.trim()
		.replace(/&/g, "and")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "") || "unknown";
}

function isRead(request: Request): boolean {
	return request.method === "GET" || request.method === "HEAD";
}

function methodNotAllowed(): Response {
	return json({ error: "Only GET and HEAD are cacheable in this demo" }, { status: 405, headers: { Allow: "GET, HEAD", "Cache-Control": "no-store" } });
}

async function purgeOwnedCache(ctx: ExecutionContext, options: CachePurgeOptions): Promise<CachePurgeResult> {
	if (!ctx.cache) {
		return {
			success: false,
			errors: [{ code: 0, message: "ctx.cache is unavailable in this local runtime" }],
		};
	}

	return ctx.cache.purge(options);
}

function json(body: unknown, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set("Content-Type", JSON_TYPE);
	return new Response(JSON.stringify(body, null, 2), { ...init, headers });
}

function html(body: string, init: ResponseInit = {}): Response {
	const headers = new Headers(init.headers);
	headers.set("Content-Type", HTML_TYPE);
	return new Response(body, { ...init, headers });
}

function maybeHead(request: Request, response: Response): Response {
	if (request.method !== "HEAD") {
		return response;
	}

	return new Response(null, {
		status: response.status,
		statusText: response.statusText,
		headers: response.headers,
	});
}

function gatewayResponse(response: Response, stage: string): Response {
	const headers = new Headers(response.headers);
	headers.set("X-Cache-Money-Gateway", "default-entrypoint-always-runs");
	headers.set("X-Cache-Money-Stage", stage);
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function formatUsd(cents: number): string {
	return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

function findDemoPage(pathname: string): DemoPage | undefined {
	const slug = slugAfter(pathname, "/demo/");
	return DEMO_PAGES.find((demo) => demo.slug === slug);
}

function renderHome(url: URL): string {
	const cards = DEMO_PAGES.map((demo) => `
		<a class="card demo-card" href="/demo/${escapeHtml(demo.slug)}">
			<span class="eyebrow">${escapeHtml(demo.kicker)}</span>
			<strong>${escapeHtml(demo.title)}</strong>
			<span class="point">The point: ${escapeHtml(demo.point)}</span>
			<span>${escapeHtml(demo.summary)}</span>
			<code>${escapeHtml(demo.method)} ${escapeHtml(demo.apiPath)}</code>
		</a>`).join("");

	return pageShell("Cache Money Records", `
		<section class="hero">
			<p class="badge">Workers Cache demo</p>
			<h1>Cache Money Records</h1>
			<p>We are not selling records. We are cashing money records: cached catalog reads, per-artist royalty ledgers, custom cache keys, Vary, stale-while-revalidate, and purges by tag.</p>
			<p class="muted">Open each page to see a request flow diagram plus the live request and response. Deployed Workers show <code>Cf-Cache-Status</code>; local dev still shows the request path and response contract.</p>
		</section>

		<section class="grid cards" aria-label="Demo pages">
			${cards}
		</section>

		<section class="panel">
			<h2>Fast path to verify cache behavior</h2>
			<p>Deploy, then run the same request twice and compare <code>Cf-Cache-Status</code> plus the body <code>runId</code>.</p>
			<pre><code>curl -i -H 'Accept: application/json' ${escapeHtml(url.origin)}/api/records/bling-bling</code></pre>
		</section>
	`);
}

function renderDemoPage(url: URL, demo: DemoPage): string {
	const demoJson = JSON.stringify({ method: demo.method, apiPath: demo.apiPath, headers: demo.headers ?? {} }).replace(/</g, "\\u003c");
	const requestPreview = formatDemoRequest(url.origin, demo);
	const flow = demo.flow.map((step, index) => `
		<li>
			<span class="step-index">${index + 1}</span>
			<strong>${escapeHtml(step.label)}</strong>
			<span>${escapeHtml(step.detail)}</span>
		</li>`).join("");
	const watch = demo.watch.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

	return pageShell(`${demo.title} - Cache Money Records`, `
		<nav class="crumb"><a href="/">Cache Money Records</a> / ${escapeHtml(demo.title)}</nav>
		<section class="hero detail-hero">
			<p class="badge">${escapeHtml(demo.kicker)}</p>
			<h1>${escapeHtml(demo.title)}</h1>
			<p class="point-callout"><strong>The point:</strong> ${escapeHtml(demo.point)}</p>
			<p>${escapeHtml(demo.summary)}</p>
			<p class="muted">Feature: <code>${escapeHtml(demo.feature)}</code></p>
		</section>

		<section class="panel">
			<h2>Reference Architecture</h2>
			<ol class="flow-diagram">${flow}</ol>
		</section>

		<section class="grid two-up">
			<div class="panel">
				<h2>Request Sent</h2>
				<pre data-request><code>${escapeHtml(requestPreview)}</code></pre>
				<button data-run type="button">Run request again</button>
				<p class="muted">${escapeHtml(demo.experiment)}</p>
			</div>

			<div class="panel">
				<h2>What To Watch</h2>
				<ul class="watch-list">${watch}</ul>
			</div>
		</section>

		<section class="grid two-up">
			<div class="panel response-panel">
				<h2>Response Headers</h2>
				<p class="status" data-status>Sending request...</p>
				<pre><code data-response-headers>Waiting for response...</code></pre>
			</div>
			<div class="panel response-panel">
				<h2>Response Body</h2>
				<pre><code data-response-body>Waiting for response...</code></pre>
			</div>
		</section>
	`, renderDemoScript(demoJson));
}

function renderNotFoundPage(url: URL): string {
	return pageShell("Not found - Cache Money Records", `
		<section class="hero">
			<p class="badge">404</p>
			<h1>That crate is not in the vault</h1>
			<p>Try one of the demo pages from the home page.</p>
			<p><a href="${escapeHtml(url.origin)}/">Back to Cache Money Records</a></p>
		</section>
	`);
}

function pageShell(title: string, body: string, script = ""): string {
	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>${escapeHtml(title)}</title>
	<style>${globalStyles()}</style>
</head>
<body>
	<main>
		${body}
	</main>
	${script}
</body>
</html>`;
}

function formatDemoRequest(origin: string, demo: DemoPage): string {
	const lines = [`${demo.method} ${demo.apiPath} HTTP/1.1`, `Host: ${new URL(origin).host}`];
	for (const [name, value] of Object.entries(demo.headers ?? {})) {
		lines.push(`${name}: ${value}`);
	}

	return lines.join("\n");
}

function renderDemoScript(demoJson: string): string {
	return `<script type="module">
const demo = ${demoJson};
const statusEl = document.querySelector("[data-status]");
const headersEl = document.querySelector("[data-response-headers]");
const bodyEl = document.querySelector("[data-response-body]");
const runButton = document.querySelector("[data-run]");

function importantHeaders(response) {
	const names = ["cf-cache-status", "cache-control", "vary", "cache-tag", "x-cache-money-gateway", "x-cache-money-stage", "x-cache-money-entrypoint", "content-type"];
	const rows = [];
	for (const name of names) {
		const value = response.headers.get(name);
		if (value) rows.push(name + ": " + value);
	}
	if (!response.headers.get("cf-cache-status")) rows.push("cf-cache-status: not present in local dev or before deployment");
	return rows.join("\\n");
}

function prettyBody(text, contentType) {
	if (contentType.includes("application/json")) {
		try {
			return JSON.stringify(JSON.parse(text), null, 2);
		} catch (_) {
			return text;
		}
	}
	return text;
}

async function runDemo() {
	statusEl.textContent = "Sending " + demo.method + " " + demo.apiPath + "...";
	headersEl.textContent = "Waiting for response...";
	bodyEl.textContent = "Waiting for response...";
	runButton.disabled = true;
	const started = performance.now();
	try {
		const init = { method: demo.method, headers: demo.headers };
		const response = await fetch(demo.apiPath, init);
		const elapsed = Math.round(performance.now() - started);
		const text = await response.text();
		statusEl.textContent = response.status + " " + response.statusText + " in " + elapsed + "ms";
		headersEl.textContent = importantHeaders(response);
		bodyEl.textContent = prettyBody(text, response.headers.get("content-type") || "");
	} catch (error) {
		statusEl.textContent = "Request failed";
		headersEl.textContent = "No response headers";
		bodyEl.textContent = error instanceof Error ? error.message : String(error);
	} finally {
		runButton.disabled = false;
	}
}

runButton.addEventListener("click", runDemo);
runDemo();
</script>`;
}

function globalStyles(): string {
	return `
:root {
	color-scheme: dark;
	--bg: #0b0b0d;
	--panel: #151414;
	--panel-strong: #1e1b16;
	--line: #393226;
	--text: #f7f0df;
	--muted: #b7ad98;
	--gold: #ffd166;
	--blue: #8ee3ff;
	--green: #89f7b3;
}
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: radial-gradient(circle at top left, #33230b, transparent 34rem), var(--bg); color: var(--text); }
main { width: min(1120px, calc(100vw - 32px)); margin: 0 auto; padding: 44px 0 72px; }
a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }
h1 { max-width: 850px; margin: 12px 0 18px; font-size: clamp(2.4rem, 8vw, 6rem); line-height: 0.9; letter-spacing: -0.08em; }
h2 { margin: 0 0 14px; font-size: 1rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--gold); }
p { line-height: 1.65; }
code { color: var(--gold); }
pre { overflow: auto; margin: 0; padding: 16px; border: 1px solid #302a20; border-radius: 14px; background: #080807; color: var(--green); line-height: 1.5; }
button { border: 0; border-radius: 999px; margin: 16px 0 8px; padding: 10px 16px; background: var(--gold); color: #15100a; font: inherit; font-weight: 800; cursor: pointer; }
button:disabled { cursor: wait; opacity: 0.6; }
.hero { margin-bottom: 28px; }
.hero p { max-width: 840px; font-size: 1.05rem; }
.detail-hero h1 { max-width: 1000px; }
.badge, .eyebrow { display: inline-block; border: 1px solid var(--gold); border-radius: 999px; padding: 4px 10px; color: var(--gold); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.08em; }
.muted { color: var(--muted); }
.grid { display: grid; gap: 18px; }
.cards { grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.two-up { grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; margin-top: 18px; }
.card, .panel { border: 1px solid var(--line); border-radius: 20px; background: color-mix(in srgb, var(--panel) 92%, black); box-shadow: 0 18px 50px rgb(0 0 0 / 28%); }
.card { display: flex; min-height: 260px; flex-direction: column; gap: 14px; padding: 22px; color: var(--text); }
.card strong { font-size: 1.45rem; letter-spacing: -0.04em; }
.card span:not(.eyebrow) { color: var(--muted); line-height: 1.55; }
.card .point { color: var(--text); }
.card code { margin-top: auto; font-size: 0.78rem; white-space: pre-wrap; }
.panel { padding: 22px; }
.crumb { margin-bottom: 22px; color: var(--muted); }
.point-callout { max-width: 920px; padding: 16px 18px; border: 1px solid #5b4929; border-radius: 18px; background: #19150d; color: var(--text); }
.point-callout strong { color: var(--gold); }
.flow-diagram { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; margin: 0; padding: 0; list-style: none; }
.flow-diagram li { position: relative; min-height: 210px; padding: 18px; border: 1px solid #493d2a; border-radius: 18px; background: linear-gradient(180deg, var(--panel-strong), #12110f); }
.flow-diagram li:not(:last-child)::after { content: "->"; position: absolute; top: 50%; right: -18px; z-index: 1; color: var(--gold); font-weight: 900; }
.flow-diagram strong { display: block; margin: 18px 0 10px; color: var(--text); }
.flow-diagram span:not(.step-index) { color: var(--muted); line-height: 1.5; }
.step-index { display: inline-grid; width: 28px; height: 28px; place-items: center; border-radius: 50%; background: var(--gold); color: #15100a; font-weight: 900; }
.watch-list { margin: 0; padding-left: 20px; color: var(--muted); line-height: 1.65; }
.status { margin-top: -6px; color: var(--blue); }
.response-panel pre { max-height: 520px; }
@media (max-width: 860px) {
	.two-up, .flow-diagram { grid-template-columns: 1fr; }
	.flow-diagram li { min-height: unset; }
	.flow-diagram li:not(:last-child)::after { content: "down"; top: auto; right: 18px; bottom: -18px; }
}
`;
}

function renderRecordList(body: { records: readonly { title: string; slug: string; artist: string; cacheAngle: string }[]; runId: string; pricedAt: string }): string {
	return `<!doctype html><title>${LABEL}</title><h1>${LABEL}</h1><p>runId: ${escapeHtml(body.runId)}</p><p>pricedAt: ${escapeHtml(body.pricedAt)}</p><ul>${body.records
		.map((record) => `<li><a href="/api/records/${escapeHtml(record.slug)}">${escapeHtml(record.title)}</a> by ${escapeHtml(record.artist)}<br>${escapeHtml(record.cacheAngle)}</li>`)
		.join("")}</ul>`;
}

function renderRecord(body: ReturnType<typeof recordReadModel>): string {
	const record = body.record;
	return `<!doctype html><title>${escapeHtml(record.title)}</title><h1>${escapeHtml(record.title)}</h1><p>${escapeHtml(record.artist)} (${record.year})</p><p>${escapeHtml(record.hook)}</p><p>${escapeHtml(record.cacheAngle)}</p><p>runId: ${escapeHtml(body.runId)}</p>`;
}

function escapeHtml(value: string | number): string {
	return String(value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}
