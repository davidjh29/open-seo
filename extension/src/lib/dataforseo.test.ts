import { describe, expect, it, vi } from "vitest";
import { createDataForSeoProvider } from "./dataforseo";

const locale = { locationCode: 2840, languageCode: "en" };
const treg = { kind: "treg", token: "t0ken" } as const;

const SUMMARY = "/backlinks/bulk_pages_summary/live";
const TRAFFIC = "/dataforseo_labs/google/bulk_traffic_estimation/live";
const KEYWORD = "/dataforseo_labs/google/keyword_overview/live";

function ok(items: unknown[], cost: number) {
  return {
    status_code: 20000,
    cost,
    tasks: [{ status_code: 20000, result: [{ items }] }],
  };
}

/** A fetch that answers each URL ending from a table of JSON bodies. */
function fakeFetch(bodies: Record<string, unknown>) {
  return vi.fn<typeof fetch>(async (url) => {
    const path = Object.keys(bodies).find((p) => String(url).endsWith(p));
    return new Response(JSON.stringify(path ? bodies[path] : null));
  });
}

describe("DataForSEO provider", () => {
  it("merges link and traffic lookups per domain and page and sums their cost", async () => {
    const page = "https://www.homedepot.com/b/Siding";
    const provider = createDataForSeoProvider(
      treg,
      fakeFetch({
        [SUMMARY]: ok(
          [
            {
              url: "homedepot.com",
              rank: 75,
              backlinks: 3264937,
              referring_domains: 145193,
              backlinks_spam_score: 12,
            },
            { url: page, rank: 17, backlinks: 150, referring_domains: 27 },
          ],
          0.024504,
        ),
        [TRAFFIC]: ok(
          [
            {
              target: "homedepot.com",
              metrics: { organic: { etv: 32581663.59, count: 5906846 } },
            },
          ],
          0.01284,
        ),
      }),
    );

    const result = await provider.getBulkMetrics(
      { domains: ["homedepot.com"], urls: [page] },
      locale,
    );

    expect(result.data.domains["homedepot.com"]).toEqual({
      authority: 75,
      referringDomains: 145193,
      backlinks: 3264937,
      spamScore: 12,
      organicTraffic: 32581663.59,
      organicKeywords: 5906846,
    });
    expect(result.data.pages[page]).toEqual({
      authority: 17,
      referringDomains: 27,
      backlinks: 150,
      spamScore: null,
    });
    expect(result.cost).toBeCloseTo(0.037344);
    expect(result.warnings).toEqual([]);
  });

  it("keeps traffic data and warns when the backlink lookup is refused", async () => {
    const provider = createDataForSeoProvider(
      treg,
      fakeFetch({
        [SUMMARY]: {
          status_code: 20000,
          cost: 0,
          tasks: [{ status_code: 40204, status_message: "Access denied." }],
        },
        [TRAFFIC]: ok(
          [{ target: "bpi.build", metrics: { organic: { etv: 5, count: 1 } } }],
          0.01,
        ),
      }),
    );

    const result = await provider.getBulkMetrics(
      { domains: ["bpi.build"], urls: [] },
      locale,
    );

    expect(result.data.domains["bpi.build"]?.organicTraffic).toBe(5);
    expect(result.data.domains["bpi.build"]?.authority).toBeNull();
    expect(result.warnings).toEqual(["DataForSEO: Access denied."]);
  });

  it("sends treg calls to treg with its token header", async () => {
    const fetchFn = fakeFetch({ [KEYWORD]: ok([], 0.01) });
    await createDataForSeoProvider(treg, fetchFn).getKeywordOverview(
      "siding",
      locale,
    );
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(`https://treg.to/call/dataforseo${KEYWORD}`);
    expect(init?.headers).toMatchObject({ "X-Treg-Token": "t0ken" });
  });

  it("sends DataForSEO calls to DataForSEO with basic auth", async () => {
    const fetchFn = fakeFetch({ [KEYWORD]: ok([], 0.01) });
    await createDataForSeoProvider(
      { kind: "dataforseo", login: "me", password: "secret" },
      fetchFn,
    ).getKeywordOverview("siding", locale);
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe(`https://api.dataforseo.com/v3${KEYWORD}`);
    expect(init?.headers).toMatchObject({
      Authorization: `Basic ${btoa("me:secret")}`,
    });
  });

  it("says so when the treg balance is empty", async () => {
    const provider = createDataForSeoProvider(
      treg,
      vi.fn<typeof fetch>(
        async () =>
          new Response("{}", { status: 402, headers: { "X-Treg-Error": "1" } }),
      ),
    );
    await expect(provider.getKeywordOverview("siding", locale)).rejects.toThrow(
      "Your treg balance is empty. Top up at treg.to.",
    );
  });

  it("maps a keyword overview", async () => {
    const provider = createDataForSeoProvider(
      treg,
      fakeFetch({
        [KEYWORD]: ok(
          [
            {
              keyword_info: { search_volume: 5400, cpc: 37.96 },
              keyword_properties: { keyword_difficulty: 9 },
              search_intent_info: { main_intent: "commercial" },
            },
          ],
          0.01212,
        ),
      }),
    );
    expect(await provider.getKeywordOverview("siding", locale)).toEqual({
      data: {
        searchVolume: 5400,
        cpc: 37.96,
        difficulty: 9,
        intent: "commercial",
      },
      cost: 0.01212,
    });
  });

  it("maps a domain's link trend, top keywords and linking sites", async () => {
    const provider = createDataForSeoProvider(
      treg,
      fakeFetch({
        "/backlinks/history/live": ok(
          [{ date: "2026-10-31 00:00:00 +00:00", referring_domains: 186 }],
          0.02418,
        ),
        "/dataforseo_labs/google/ranked_keywords/live": ok(
          [
            {
              keyword_data: {
                keyword: "siding",
                keyword_info: { search_volume: 49500 },
              },
              ranked_serp_element: { serp_item: { rank_group: 7 } },
            },
          ],
          0.0126,
        ),
        "/backlinks/referring_domains/live": ok(
          [{ domain: "angi.com", rank: 62, backlinks: 14 }],
          0.02403,
        ),
      }),
    );
    expect(await provider.getLinkingSites("example.com")).toEqual({
      data: [{ domain: "angi.com", authority: 62, backlinks: 14 }],
      cost: 0.02403,
    });
    expect(await provider.getLinkTrend("example.com", "2026-06-01")).toEqual({
      data: [{ date: "2026-10-31", referringDomains: 186 }],
      cost: 0.02418,
    });
    expect(await provider.getTopKeywords("example.com", locale)).toEqual({
      data: [{ keyword: "siding", position: 7, searchVolume: 49500 }],
      cost: 0.0126,
    });
  });
});
