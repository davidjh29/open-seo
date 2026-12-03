/** A DataForSEO market: where and in which language metrics are measured. */
export type Locale = { locationCode: number; languageCode: string };

export type DomainMetrics = {
  authority: number | null;
  referringDomains: number | null;
  backlinks: number | null;
  spamScore: number | null;
  organicTraffic: number | null;
  organicKeywords: number | null;
};

export type PageMetrics = {
  authority: number | null;
  referringDomains: number | null;
  backlinks: number | null;
  /** 0-100; how spammy the sites linking here look. */
  spamScore: number | null;
};

export type KeywordMetrics = {
  searchVolume: number | null;
  difficulty: number | null;
  cpc: number | null;
  intent: string | null;
};

/** Referring domains at the end of one month; `date` is yyyy-mm-dd. */
export type TrendPoint = { date: string; referringDomains: number };

/** A search a domain ranks for, with its position and monthly volume. */
export type TopKeyword = {
  keyword: string;
  position: number | null;
  searchVolume: number | null;
};

/** A site that links to a domain. */
export type LinkingSite = {
  domain: string;
  authority: number | null;
  backlinks: number | null;
};

/** What a provider call returned, plus what it cost in US dollars. */
export type Priced<T> = { data: T; cost: number };

export type BulkMetrics = {
  domains: Record<string, DomainMetrics>;
  pages: Record<string, PageMetrics>;
};

/**
 * Where metrics come from. The toolbar only talks to this interface, so the
 * DataForSEO provider can later be swapped for one backed by an OpenSEO server.
 */
export type MetricsProvider = {
  id: string;
  getBulkMetrics(
    targets: { domains: string[]; urls: string[] },
    locale: Locale,
  ): Promise<Priced<BulkMetrics> & { warnings: string[] }>;
  getKeywordOverview(
    keyword: string,
    locale: Locale,
  ): Promise<Priced<KeywordMetrics | null>>;
  /** Month-end referring domains since `dateFrom` (yyyy-mm-dd), oldest first. */
  getLinkTrend(domain: string, dateFrom: string): Promise<Priced<TrendPoint[]>>;
  /** The searches that bring a domain the most traffic. */
  getTopKeywords(domain: string, locale: Locale): Promise<Priced<TopKeyword[]>>;
  /** The ten strongest sites linking to a domain. */
  getLinkingSites(domain: string): Promise<Priced<LinkingSite[]>>;
};

/** What the toolbar shows for one search result. */
export type ResultMetrics = {
  domain: DomainMetrics | null;
  page: PageMetrics | null;
};

/** The slice of chrome.storage.local the toolbar uses; faked in tests. */
export type KeyValueStore = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
};
