import { formatCount, formatUsd } from "@/src/lib/format";
import { ask } from "@/src/lib/messages";
import type { Unavailable } from "@/src/lib/metrics-service";
import type {
  KeywordMetrics,
  LinkingSite,
  ResultMetrics,
  TopKeyword,
  TrendPoint,
} from "@/src/lib/types";

/** Sites ranking for more keywords than this list their top five only on request. */
const BIG_SITE_KEYWORDS = 1000;

/** Why there are no metrics, in words for the person looking at the page. */
export function unavailableNote(reply: Unavailable): string {
  switch (reply.status) {
    case "off":
      return "OpenSEO Toolbar is switched off.";
    case "no-credentials":
      return "OpenSEO Toolbar: add your treg token or DataForSEO login in the extension settings.";
    case "cap-reached":
      return "OpenSEO Toolbar: daily spend cap reached. Raise it in the extension settings.";
    case "error":
      return `OpenSEO Toolbar: ${reply.message}`;
  }
}

const HOST_ATTRIBUTE = "data-openseo-toolbar";

const STYLE = `
  :host { all: initial; display: block; margin: 6px 0 2px; }
  .bar {
    display: flex; flex-wrap: wrap; align-items: center; gap: 2px 14px;
    padding: 4px 10px; border-radius: 6px;
    font: 12px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #3c4043; background: #f1f3f4; border: 1px solid #dadce0;
    width: fit-content; max-width: 100%; box-sizing: border-box;
  }
  .section { display: flex; flex-wrap: wrap; gap: 2px 14px; }
  .section + .section { padding-left: 14px; border-left: 1px solid #dadce0; }
  .group { font-weight: 600; color: #1a5fb4; }
  .label { color: #5f6368; }
  .value { font-weight: 600; font-variant-numeric: tabular-nums; }
  .note { color: #5f6368; }
  button {
    font: inherit; color: #1a5fb4; background: none; border: 0; padding: 0;
    cursor: pointer; text-decoration: underline;
  }
  .details {
    margin-top: 4px; padding: 6px 10px; border-radius: 6px;
    font: 12px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #3c4043; background: #f8f9fa; border: 1px solid #dadce0;
    width: fit-content; max-width: 100%; box-sizing: border-box;
  }
  .details[hidden] { display: none; }
  .details ol { margin: 0; padding-left: 18px; }
  .trend { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; }
  svg { width: 72px; height: 18px; flex: none; }
  polyline { fill: none; stroke: #1a5fb4; stroke-width: 1.5; }
  @media (prefers-color-scheme: dark) {
    .bar { color: #e8eaed; background: #303134; border-color: #5f6368; }
    .group { color: #8ab4f8; }
    .label, .note { color: #bdc1c6; }
    .section + .section { border-color: #5f6368; }
    button { color: #8ab4f8; }
    polyline { stroke: #8ab4f8; }
    .details { color: #e8eaed; background: #202124; border-color: #5f6368; }
  }
`;

function el(tag: string, className: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

const month = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});

/** "Ref. domains" with a small line chart and each month's count. */
function trendRow(trend: TrendPoint[]): HTMLElement {
  if (trend.length === 0) return el("div", "note", "No link history yet.");
  const row = el("div", "trend", "");
  row.append(el("span", "label", "Ref. domains"));
  const counts = trend.map((point) => point.referringDomains);
  const low = Math.min(...counts);
  const span = Math.max(...counts) - low || 1;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 72 18");
  const line = document.createElementNS(svg.namespaceURI, "polyline");
  line.setAttribute(
    "points",
    counts
      .map((count, index) => {
        const x = 2 + (68 * index) / Math.max(counts.length - 1, 1);
        const y = 16 - (14 * (count - low)) / span;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" "),
  );
  svg.append(line);
  row.append(svg);
  for (const point of trend) {
    const cell = el("span", "", `${month.format(new Date(point.date))} `);
    cell.append(el("span", "value", formatCount(point.referringDomains)));
    row.append(cell);
  }
  return row;
}

function keywordRows(keywords: TopKeyword[]): HTMLElement {
  if (keywords.length === 0) {
    return el("div", "note", "No ranking keywords found.");
  }
  const list = el("ol", "", "");
  for (const { keyword, position, searchVolume } of keywords) {
    const item = el("li", "", `${keyword} `);
    item.append(
      el(
        "span",
        "label",
        `position ${position ?? "–"} · ${formatCount(searchVolume)} searches/mo`,
      ),
    );
    list.append(item);
  }
  const wrap = el("div", "", "");
  wrap.append(el("span", "label", "Top keywords by traffic"), list);
  return wrap;
}

function linkingSiteRows(sites: LinkingSite[]): HTMLElement {
  if (sites.length === 0) return el("div", "note", "No linking sites found.");
  const list = el("ol", "", "");
  for (const { domain, authority, backlinks } of sites) {
    const item = el("li", "", `${domain} `);
    item.append(
      el(
        "span",
        "label",
        `rank ${formatCount(authority)} · ${formatCount(backlinks)} links`,
      ),
    );
    list.append(item);
  }
  const wrap = el("div", "", "");
  wrap.append(el("span", "label", "Strongest linking sites"), list);
  return wrap;
}

type Cell = { label: string; value: string } | { group: string };

/** Adds an empty toolbar row to a container, or returns the one already there. */
export function mountBar(container: Element, position: "append" | "prepend") {
  const existing = container.querySelector(`:scope > [${HOST_ATTRIBUTE}]`);
  const host = existing ?? document.createElement("div");
  if (!existing) {
    host.setAttribute(HOST_ATTRIBUTE, "");
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLE;
    const bar = document.createElement("div");
    bar.className = "bar";
    const details = document.createElement("div");
    details.className = "details";
    details.hidden = true;
    root.append(style, bar, details);
    container[position](host);
  }
  const bar = host.shadowRoot?.querySelector(".bar");
  const details = host.shadowRoot?.querySelector<HTMLElement>(".details");

  /** Fetches and shows the trend and, when asked, the top keywords. */
  async function loadDetails(
    domain: string,
    keywordCount: number | null,
    withKeywords: boolean,
  ) {
    if (!details) return;
    details.replaceChildren(el("div", "note", "Loading details…"));
    const reply = await ask("domain-details", { domain, withKeywords });
    if (reply.status !== "ok") {
      return details.replaceChildren(el("div", "note", unavailableNote(reply)));
    }
    const rows = [trendRow(reply.trend)];
    if (reply.topKeywords) rows.push(keywordRows(reply.topKeywords));
    else {
      const row = el(
        "div",
        "",
        `Ranks for ${formatCount(keywordCount)} keywords. `,
      );
      const button = el("button", "", "Show top 5");
      button.addEventListener("click", () => {
        void loadDetails(domain, keywordCount, true);
      });
      row.append(button);
      rows.push(row);
    }
    const links = el("div", "", "");
    const showLinks = el("button", "", "Show top linking sites");
    showLinks.addEventListener("click", async () => {
      links.replaceChildren(el("span", "note", "Loading linking sites…"));
      const sites = await ask("linking-sites", { domain });
      links.replaceChildren(
        sites.status === "ok"
          ? linkingSiteRows(sites.sites)
          : el("span", "note", unavailableNote(sites)),
      );
    });
    links.append(showLinks);
    rows.push(links);
    details.replaceChildren(...rows);
  }

  /** Each section is a titled group of metrics that wraps as a unit. */
  function render(sections: Cell[][]) {
    bar?.replaceChildren(
      ...sections.map((cells) => {
        const section = document.createElement("span");
        section.className = "section";
        for (const cell of cells) {
          const span = document.createElement("span");
          if ("group" in cell) {
            span.className = "group";
            span.textContent = cell.group;
          } else {
            const label = document.createElement("span");
            label.className = "label";
            label.textContent = `${cell.label} `;
            const value = document.createElement("span");
            value.className = "value";
            value.textContent = cell.value;
            span.append(label, value);
          }
          section.append(span);
        }
        return section;
      }),
    );
  }

  return {
    isNew: !existing,
    remove: () => host.remove(),
    showNote(text: string) {
      const note = document.createElement("span");
      note.className = "note";
      note.textContent = text;
      bar?.replaceChildren(note);
    },
    /** `hasPage` is false when the result's page address is unknown. */
    showResult(
      { domain, page }: ResultMetrics,
      hasPage: boolean,
      detailsFor: string,
    ) {
      const domainSection: Cell[] = [
        { group: "Domain" },
        { label: "Rank", value: formatCount(domain?.authority) },
        {
          label: "Ref. domains",
          value: formatCount(domain?.referringDomains),
        },
        { label: "Backlinks", value: formatCount(domain?.backlinks) },
        { label: "Spam", value: formatCount(domain?.spamScore) },
        { label: "Traffic", value: formatCount(domain?.organicTraffic) },
        { label: "Keywords", value: formatCount(domain?.organicKeywords) },
      ];
      const pageSection: Cell[] = [
        { group: "Page" },
        { label: "Rank", value: formatCount(page?.authority) },
        { label: "Ref. domains", value: formatCount(page?.referringDomains) },
        { label: "Backlinks", value: formatCount(page?.backlinks) },
      ];
      render(hasPage ? [domainSection, pageSection] : [domainSection]);

      // Details are paid lookups, so they load on the first click only.
      const keywordCount = domain?.organicKeywords ?? null;
      const toggle = el("button", "", "Details");
      toggle.addEventListener("click", () => {
        if (!details) return;
        details.hidden = !details.hidden;
        if (details.hidden || details.hasChildNodes()) return;
        const small =
          keywordCount !== null && keywordCount <= BIG_SITE_KEYWORDS;
        void loadDetails(detailsFor, keywordCount, small);
      });
      bar?.append(toggle);
    },
    showKeyword(keyword: string, metrics: KeywordMetrics | null) {
      if (!metrics) return this.showNote(`No keyword data for “${keyword}”.`);
      render([
        [
          { group: `“${keyword}”` },
          { label: "Volume", value: formatCount(metrics.searchVolume) },
          { label: "Difficulty", value: formatCount(metrics.difficulty) },
          { label: "CPC", value: formatUsd(metrics.cpc) },
          { label: "Intent", value: metrics.intent ?? "–" },
        ],
      ]);
    },
  };
}

export type Bar = ReturnType<typeof mountBar>;
