import { createCache } from "./cache";
import { loadSettings, type Settings } from "./settings";
import { createSpendTracker } from "./spend";
import type {
  DomainMetrics,
  KeyValueStore,
  KeywordMetrics,
  LinkingSite,
  MetricsProvider,
  PageMetrics,
  Priced,
  ResultMetrics,
  TopKeyword,
  TrendPoint,
} from "./types";

/** Why the toolbar has nothing to show, when it doesn't. */
export type Unavailable =
  | { status: "off" }
  | { status: "no-credentials" }
  | { status: "cap-reached" }
  | { status: "error"; message: string };

export type SerpMetricsReply =
  { status: "ok"; results: ResultMetrics[]; warnings: string[] } | Unavailable;

/** A search result to look up; `url` is null when its page is unknown. */
export type SerpTarget = { url: string | null; domain: string };

export type KeywordReply =
  { status: "ok"; metrics: KeywordMetrics | null } | Unavailable;

/** `topKeywords` is null when they were not asked for. */
export type DomainDetailsReply =
  | { status: "ok"; trend: TrendPoint[]; topKeywords: TopKeyword[] | null }
  | Unavailable;

export type LinkingSitesReply =
  { status: "ok"; sites: LinkingSite[] } | Unavailable;

/** The first day of the month five months back, as yyyy-mm-dd. */
function sixMonthsBack(now: number): string {
  const date = new Date(now);
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() - 5);
  return date.toISOString().slice(0, 10);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

/**
 * Answers the toolbar's questions: cache first, then the provider, never past
 * the daily cap, and never when switched off.
 */
export function createMetricsService(deps: {
  store: KeyValueStore;
  /** The provider for these settings, or null when credentials are missing. */
  createProvider: (settings: Settings) => MetricsProvider | null;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  const cache = createCache(deps.store, now);
  const spend = createSpendTracker(deps.store, now);

  /**
   * One paid answer: from the cache, or fetched, recorded and cached. Null
   * when it would have to be fetched and the daily cap is reached.
   */
  async function lookup<T>(
    key: string,
    capUsd: number,
    fetchIt: () => Promise<Priced<T>>,
  ): Promise<{ value: T } | null> {
    const cached = await cache.get(key);
    // Cached values were written below from provider data.
    if (cached !== undefined) return { value: cached as T };
    if (!(await spend.underCap(capUsd))) return null;
    const { data, cost } = await fetchIt();
    await spend.record(cost);
    await cache.set(key, data);
    return { value: data };
  }

  /** The settings and provider, or the reason nothing can be fetched. */
  async function ready(): Promise<
    | { settings: Settings; provider: MetricsProvider; prefix: string }
    | Unavailable
  > {
    const settings = await loadSettings(deps.store);
    if (!settings.enabled) return { status: "off" };
    const provider = deps.createProvider(settings);
    if (!provider) return { status: "no-credentials" };
    const prefix = `${provider.id}:${settings.locationCode}:${settings.languageCode}:`;
    return { settings, provider, prefix };
  }

  return {
    /** Metrics for each target, in the order given. */
    async getSerpMetrics(targets: SerpTarget[]): Promise<SerpMetricsReply> {
      const state = await ready();
      if ("status" in state) return state;
      const { settings, provider, prefix } = state;

      const domains = new Map<string, DomainMetrics | null | undefined>();
      const pages = new Map<string, PageMetrics | null | undefined>();
      for (const { url, domain } of targets) {
        // Cached values were written below from provider data.
        domains.set(
          domain,
          (await cache.get(`${prefix}d:${domain}`)) as
            DomainMetrics | undefined,
        );
        if (url === null) continue;
        pages.set(
          url,
          (await cache.get(`${prefix}p:${url}`)) as PageMetrics | undefined,
        );
      }
      const missing = {
        domains: [...domains]
          .filter(([, v]) => v === undefined)
          .map(([k]) => k),
        urls: [...pages].filter(([, v]) => v === undefined).map(([k]) => k),
      };

      let warnings: string[] = [];
      if (missing.domains.length > 0 || missing.urls.length > 0) {
        if (!(await spend.underCap(settings.dailyCapUsd))) {
          return { status: "cap-reached" };
        }
        try {
          const fetched = await provider.getBulkMetrics(missing, {
            locationCode: settings.locationCode,
            languageCode: settings.languageCode,
          });
          await spend.record(fetched.cost);
          warnings = fetched.warnings;
          // A partial answer is shown but not cached, so it is retried.
          const complete = warnings.length === 0;
          for (const domain of missing.domains) {
            const metrics = fetched.data.domains[domain] ?? null;
            domains.set(domain, metrics);
            if (complete) await cache.set(`${prefix}d:${domain}`, metrics);
          }
          for (const url of missing.urls) {
            const metrics = fetched.data.pages[url] ?? null;
            pages.set(url, metrics);
            if (complete) await cache.set(`${prefix}p:${url}`, metrics);
          }
        } catch (error) {
          return { status: "error", message: errorMessage(error) };
        }
      }

      const results = targets.map(({ url, domain }) => ({
        domain: domains.get(domain) ?? null,
        page: url === null ? null : (pages.get(url) ?? null),
      }));
      return { status: "ok", results, warnings };
    },

    async getKeyword(keyword: string): Promise<KeywordReply> {
      const state = await ready();
      if ("status" in state) return state;
      const { settings, provider, prefix } = state;
      try {
        const metrics = await lookup(
          `${prefix}k:${keyword.trim().toLowerCase()}`,
          settings.dailyCapUsd,
          () =>
            provider.getKeywordOverview(keyword, {
              locationCode: settings.locationCode,
              languageCode: settings.languageCode,
            }),
        );
        return metrics
          ? { status: "ok", metrics: metrics.value }
          : { status: "cap-reached" };
      } catch (error) {
        return { status: "error", message: errorMessage(error) };
      }
    },

    /** The link trend for a domain and, when asked, its top keywords. */
    async getDomainDetails(
      domain: string,
      withKeywords: boolean,
    ): Promise<DomainDetailsReply> {
      const state = await ready();
      if ("status" in state) return state;
      const { settings, provider, prefix } = state;
      try {
        const trend = await lookup(
          `${provider.id}:t:${domain}`,
          settings.dailyCapUsd,
          () => provider.getLinkTrend(domain, sixMonthsBack(now())),
        );
        if (!trend) return { status: "cap-reached" };
        if (!withKeywords) {
          return { status: "ok", trend: trend.value, topKeywords: null };
        }
        const topKeywords = await lookup(
          `${prefix}r:${domain}`,
          settings.dailyCapUsd,
          () =>
            provider.getTopKeywords(domain, {
              locationCode: settings.locationCode,
              languageCode: settings.languageCode,
            }),
        );
        if (!topKeywords) return { status: "cap-reached" };
        return {
          status: "ok",
          trend: trend.value,
          topKeywords: topKeywords.value,
        };
      } catch (error) {
        return { status: "error", message: errorMessage(error) };
      }
    },

    async getLinkingSites(domain: string): Promise<LinkingSitesReply> {
      const state = await ready();
      if ("status" in state) return state;
      const { settings, provider } = state;
      try {
        const sites = await lookup(
          `${provider.id}:l:${domain}`,
          settings.dailyCapUsd,
          () => provider.getLinkingSites(domain),
        );
        return sites
          ? { status: "ok", sites: sites.value }
          : { status: "cap-reached" };
      } catch (error) {
        return { status: "error", message: errorMessage(error) };
      }
    },

    /** What the popup shows: the switch, today's spend and the cap. */
    async getStatus() {
      const settings = await loadSettings(deps.store);
      return {
        enabled: settings.enabled,
        hasCredentials: deps.createProvider(settings) !== null,
        spentTodayUsd: await spend.today(),
        dailyCapUsd: settings.dailyCapUsd,
      };
    },
  };
}

export type ToolbarStatus = Awaited<
  ReturnType<ReturnType<typeof createMetricsService>["getStatus"]>
>;
