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

function renderHome(url: URL): string {
	const origin = escapeHtml(url.origin);
	return `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Cache Money Records</title>
	<style>
		body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; background: #101010; color: #f4f1e8; }
		main { max-width: 920px; margin: 0 auto; padding: 48px 20px; }
		a { color: #8ee3ff; }
		.card { border: 1px solid #3c392f; border-radius: 16px; padding: 20px; margin: 18px 0; background: #181713; }
		code { color: #ffd166; white-space: pre-wrap; }
		.badge { display: inline-block; border: 1px solid #ffd166; border-radius: 999px; padding: 4px 10px; color: #ffd166; }
	</style>
</head>
<body>
	<main>
		<p class="badge">Workers Cache demo</p>
		<h1>Cache Money Records</h1>
		<p>We are not selling records. We are cashing money records: cached catalog reads, per-artist royalty ledgers, custom cache keys, Vary, stale-while-revalidate, and purges by tag.</p>

		<section class="card">
			<h2>The Block Is Hot</h2>
			<p>Catalog reads go through <code>TheBlockIsHot</code>, a cached entrypoint with <code>Vary: Accept</code>.</p>
			<p><a href="/api/records/tha-block-is-hot">/api/records/tha-block-is-hot</a></p>
			<code>curl -i -H 'Accept: application/json' ${origin}/api/records/bling-bling</code>
		</section>

		<section class="card">
			<h2>Bling Bling Ledger</h2>
			<p>The gateway strips <code>Authorization</code>, passes the payee in <code>ctx.props</code>, and caches the expensive ledger per artist.</p>
			<p><a href="/api/royalties/bling-bling?artist=juvenile">/api/royalties/bling-bling?artist=juvenile</a></p>
			<code>curl -i -H 'Authorization: Bearer mannie-fresh' ${origin}/api/royalties/back-that-azz-up</code>
		</section>

		<section class="card">
			<h2>Mannie Fresh Receipts</h2>
			<p>The gateway uses <code>cf.cacheKey</code> so tracking params do not explode the cache.</p>
			<p><a href="/api/mannie-fresh/receipts?era=late-90s&utm_source=mixtape">/api/mannie-fresh/receipts?era=late-90s&amp;utm_source=mixtape</a></p>
		</section>

		<section class="card">
			<h2>Back That Cache Up</h2>
			<p>A write path purges all cached entrypoints that tagged the record.</p>
			<code>curl -i -X POST ${origin}/api/back-that-cache-up/bling-bling</code>
		</section>
	</main>
</body>
</html>`;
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
