import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

describe("Cache Money Records worker", () => {
	it("serves the demo home page", async () => {
		const response = await SELF.fetch("https://example.com/");
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/html");
		const body = await response.text();
		expect(body).toContain("Cache Money Records");
		expect(body).toContain("/demo/the-block-is-hot");
	});

	it("serves explanatory pages with request flow and live response panels", async () => {
		const response = await SELF.fetch("https://example.com/demo/bling-bling-ledger");
		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toContain("text/html");

		const body = await response.text();
		expect(body).toContain("Reference Architecture");
		expect(body).toContain("GET /api/royalties/bling-bling HTTP/1.1");
		expect(body).toContain("Response Headers");
		expect(body).toContain("ctx.props");
	});

	it("returns cacheable record data from the inner records entrypoint", async () => {
		const response = await SELF.fetch("https://example.com/api/records/bling-bling", {
			headers: { Accept: "application/json" },
		});

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("public, max-age=60, stale-while-revalidate=600");
		expect(response.headers.get("vary")).toBe("Accept");

		const body = await response.json<{
			record: { slug: string; title: string };
			cacheDemo: { entrypoint: string };
		}>();
		expect(body.record).toMatchObject({ slug: "bling-bling", title: "Bling Bling" });
		expect(body.cacheDemo.entrypoint).toBe("TheBlockIsHot");
	});

	it("partitions royalty ledgers by artist props", async () => {
		const response = await SELF.fetch("https://example.com/api/royalties/bling-bling?artist=juvenile");

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toBe("public, max-age=45, stale-while-revalidate=300");

		const body = await response.json<{
			payee: string;
			record: { slug: string };
			cacheDemo: { propsAreInTheCacheKey: boolean };
		}>();
		expect(body.payee).toBe("juvenile");
		expect(body.record.slug).toBe("bling-bling");
		expect(body.cacheDemo.propsAreInTheCacheKey).toBe(true);
	});
});
