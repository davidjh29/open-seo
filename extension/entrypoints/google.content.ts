import { ask } from "@/src/lib/messages";
import type { Unavailable } from "@/src/lib/metrics-service";
import { findResults } from "@/src/lib/serp";
import { mountBar, unavailableNote, type Bar } from "@/src/ui/bar";

/** Shows why there are no metrics, or removes the bars when switched off. */
function showUnavailable(bars: Bar[], reply: Unavailable) {
  for (const bar of bars) {
    if (reply.status === "off") bar.remove();
    else bar.showNote(unavailableNote(reply));
  }
}

async function loadKeywordBar() {
  const keyword = new URLSearchParams(location.search).get("q")?.trim();
  const list = document.querySelector("#rso");
  if (!keyword || !list) return;
  const bar = mountBar(list, "prepend");
  if (!bar.isNew) return;
  bar.showNote("Loading keyword data…");
  const reply = await ask("keyword", { keyword });
  if (reply.status === "ok") bar.showKeyword(keyword, reply.metrics);
  else showUnavailable([bar], reply);
}

/** Adds a bar to every result that does not have one yet, then fills them. */
async function loadResultBars(openSeoProjectUrl: string) {
  const fresh = findResults(document).flatMap((result) => {
    const bar = mountBar(result.container, "append");
    return bar.isNew ? [{ result, bar }] : [];
  });
  if (fresh.length === 0) return;
  for (const { bar } of fresh) bar.showNote("Loading metrics…");

  const reply = await ask("serp-metrics", {
    targets: fresh.map(({ result }) => ({
      url: result.url,
      domain: result.domain,
    })),
  });
  if (reply.status !== "ok") {
    return showUnavailable(
      fresh.map(({ bar }) => bar),
      reply,
    );
  }
  fresh.forEach(({ result, bar }, index) => {
    const metrics = reply.results[index];
    if (metrics) {
      bar.showResult(metrics, result.url !== null, {
        domain: result.domain,
        openSeoProjectUrl,
      });
    } else bar.remove();
  });
}

export default defineContentScript({
  matches: ["https://www.google.com/search*"],
  async main() {
    // Ask once up front so a switched-off toolbar adds nothing to the page.
    const status = await ask("status", {});
    if (!status.enabled) return;

    void loadKeywordBar();
    void loadResultBars(status.openSeoProjectUrl);

    // Google adds results as you scroll; pick those up, at most twice a second.
    let scheduled = false;
    new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      setTimeout(() => {
        scheduled = false;
        void loadResultBars(status.openSeoProjectUrl);
      }, 500);
    }).observe(document.body, { childList: true, subtree: true });
  },
});
