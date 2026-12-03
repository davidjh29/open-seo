import { z } from "zod";
import type {
  BulkMetrics,
  DomainMetrics,
  KeywordMetrics,
  LinkingSite,
  Locale,
  MetricsProvider,
  PageMetrics,
  Priced,
  TopKeyword,
  TrendPoint,
} from "./types";

const OK = 20000;

/**
 * Where DataForSEO calls go. treg (https://treg.to) resells them per call
 * from a prepaid balance and relays bodies unchanged, so only the base URL
 * and the auth header differ from a DataForSEO account of your own.
 */
export type DataSource =
  | { kind: "treg"; token: string }
  | { kind: "dataforseo"; login: string; password: string };

function connection(source: DataSource): {
  base: string;
  headers: Record<string, string>;
} {
  if (source.kind === "treg") {
    return {
      base: "https://treg.to/call/dataforseo",
      headers: { "X-Treg-Token": source.token },
    };
  }
  return {
    base: "https://api.dataforseo.com/v3",
    headers: {
      Authorization: `Basic ${btoa(`${source.login}:${source.password}`)}`,
    },
  };
}

/** A refusal treg made itself, in plain words; null for DataForSEO's answers. */
function tregRefusal(response: Response): string | null {
  if (response.ok || response.headers.get("X-Treg-Error") !== "1") return null;
  if (response.status === 402) {
    return "Your treg balance is empty. Top up at treg.to.";
  }
  if (response.status === 401 || response.status === 403) {
    return "treg refused the API token. Check it in the extension settings.";
  }
  return `treg could not serve this request (${response.status}).`;
}

const envelopeSchema = z.object({
  status_code: z.number(),
  status_message: z.string().nullish(),
  cost: z.number().nullish(),
  tasks: z
    .array(
      z.object({
        status_code: z.number(),
        status_message: z.string().nullish(),
        result: z
          .array(z.object({ items: z.array(z.unknown()).nullish() }))
          .nullish(),
      }),
    )
    .nullish(),
});

const count = z.number().nullish();
// bulk_pages_summary names the target `url`, for domains as well as pages.
const linkSummaryItem = z.object({
  url: z.string(),
  rank: count,
  referring_domains: count,
  backlinks: count,
  backlinks_spam_score: count,
});
const historyItem = z.object({
  date: z.string(),
  referring_domains: z.number(),
});
const linkingSiteItem = z.object({
  domain: z.string(),
  rank: count,
  backlinks: count,
});
const rankedKeywordItem = z.object({
  keyword_data: z.object({
    keyword: z.string(),
    keyword_info: z.object({ search_volume: count }).nullish(),
  }),
  ranked_serp_element: z
    .object({ serp_item: z.object({ rank_group: count }).nullish() })
    .nullish(),
});
const trafficItem = z.object({
  target: z.string(),
  metrics: z
    .object({ organic: z.object({ etv: count, count }).nullish() })
    .nullish(),
});
const keywordItem = z.object({
  keyword_info: z.object({ search_volume: count, cpc: count }).nullish(),
  keyword_properties: z.object({ keyword_difficulty: count }).nullish(),
  search_intent_info: z.object({ main_intent: z.string().nullish() }).nullish(),
});

/** Items that fail their schema are dropped rather than failing the call. */
function parseItems<T>(items: unknown[], schema: z.ZodType<T>): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Targets come back with or without a trailing slash; match on neither. */
function targetKey(target: string): string {
  return target.toLowerCase().replace(/\/$/, "");
}

function keyed<T>(items: T[], target: (item: T) => string): Map<string, T> {
  return new Map(items.map((item) => [targetKey(target(item)), item]));
}

/** DataForSEO metrics, billed to the user's own DataForSEO or treg account. */
export function createDataForSeoProvider(
  source: DataSource,
  fetchFn: typeof fetch = fetch,
): MetricsProvider {
  const { base, headers } = connection(source);

  async function post(path: string, task: object): Promise<Priced<unknown[]>> {
    const response = await fetchFn(base + path, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify([task]),
    });
    const refusal = tregRefusal(response);
    if (refusal) throw new Error(refusal);
    if (response.status === 401) {
      throw new Error("DataForSEO rejected the login or password.");
    }
    const envelope = envelopeSchema.parse(await response.json());
    const task0 = envelope.tasks?.[0];
    if (envelope.status_code !== OK || !task0 || task0.status_code !== OK) {
      const message = task0?.status_message ?? envelope.status_message;
      throw new Error(`DataForSEO: ${message ?? "request failed"}`);
    }
    return {
      data: task0.result?.[0]?.items ?? [],
      cost: envelope.cost ?? 0,
    };
  }

  return {
    id: "dataforseo",

    async getBulkMetrics(targets, locale: Locale) {
      const calls = await Promise.allSettled([
        post("/backlinks/bulk_pages_summary/live", {
          targets: [...targets.domains, ...targets.urls],
          rank_scale: "one_hundred",
        }),
        targets.domains.length > 0
          ? post("/dataforseo_labs/google/bulk_traffic_estimation/live", {
              targets: targets.domains,
              location_code: locale.locationCode,
              language_code: locale.languageCode,
              item_types: ["organic"],
            })
          : Promise.resolve({ data: [], cost: 0 }),
      ]);

      const warnings: string[] = [];
      let cost = 0;
      const items = calls.map((call) => {
        if (call.status === "fulfilled") {
          cost += call.value.cost;
          return call.value.data;
        }
        warnings.push(
          call.reason instanceof Error ? call.reason.message : "request failed",
        );
        return [];
      });
      if (warnings.length === calls.length) throw new Error(warnings[0]);

      const links = keyed(
        parseItems(items[0] ?? [], linkSummaryItem),
        (item) => item.url,
      );
      const traffic = keyed(
        parseItems(items[1] ?? [], trafficItem),
        (item) => item.target,
      );

      const linkMetrics = (target: string): PageMetrics => {
        const summary = links.get(targetKey(target));
        return {
          authority: summary?.rank ?? null,
          referringDomains: summary?.referring_domains ?? null,
          backlinks: summary?.backlinks ?? null,
          spamScore: summary?.backlinks_spam_score ?? null,
        };
      };

      const data: BulkMetrics = { domains: {}, pages: {} };
      for (const domain of targets.domains) {
        const organic = traffic.get(targetKey(domain))?.metrics?.organic;
        const metrics: DomainMetrics = {
          ...linkMetrics(domain),
          organicTraffic: organic?.etv ?? null,
          organicKeywords: organic?.count ?? null,
        };
        data.domains[domain] = metrics;
      }
      for (const url of targets.urls) data.pages[url] = linkMetrics(url);

      return { data, cost, warnings: [...new Set(warnings)] };
    },

    async getKeywordOverview(keyword, locale) {
      const { data, cost } = await post(
        "/dataforseo_labs/google/keyword_overview/live",
        {
          keywords: [keyword],
          location_code: locale.locationCode,
          language_code: locale.languageCode,
        },
      );
      const item = parseItems(data, keywordItem)[0];
      const metrics: KeywordMetrics | null = item
        ? {
            searchVolume: item.keyword_info?.search_volume ?? null,
            cpc: item.keyword_info?.cpc ?? null,
            difficulty: item.keyword_properties?.keyword_difficulty ?? null,
            intent: item.search_intent_info?.main_intent ?? null,
          }
        : null;
      return { data: metrics, cost };
    },

    async getLinkTrend(domain, dateFrom) {
      const { data, cost } = await post("/backlinks/history/live", {
        target: domain,
        date_from: dateFrom,
      });
      const trend: TrendPoint[] = parseItems(data, historyItem).map((item) => ({
        date: item.date.slice(0, 10),
        referringDomains: item.referring_domains,
      }));
      return { data: trend, cost };
    },

    async getTopKeywords(domain, locale) {
      const { data, cost } = await post(
        "/dataforseo_labs/google/ranked_keywords/live",
        {
          target: domain,
          location_code: locale.locationCode,
          language_code: locale.languageCode,
          limit: 5,
          item_types: ["organic"],
          order_by: ["ranked_serp_element.serp_item.etv,desc"],
        },
      );
      const keywords: TopKeyword[] = parseItems(data, rankedKeywordItem).map(
        (item) => ({
          keyword: item.keyword_data.keyword,
          position: item.ranked_serp_element?.serp_item?.rank_group ?? null,
          searchVolume: item.keyword_data.keyword_info?.search_volume ?? null,
        }),
      );
      return { data: keywords, cost };
    },

    async getLinkingSites(domain) {
      const { data, cost } = await post("/backlinks/referring_domains/live", {
        target: domain,
        limit: 10,
        order_by: ["rank,desc"],
        rank_scale: "one_hundred",
      });
      const sites: LinkingSite[] = parseItems(data, linkingSiteItem).map(
        (item) => ({
          domain: item.domain,
          authority: item.rank ?? null,
          backlinks: item.backlinks ?? null,
        }),
      );
      return { data: sites, cost };
    },
  };
}
