import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { chromeStore } from "@/src/lib/chrome-store";
import { formatUsd } from "@/src/lib/format";
import { ask } from "@/src/lib/messages";
import type { ToolbarStatus } from "@/src/lib/metrics-service";
import { readPage, type PageFacts } from "@/src/lib/on-page";
import { loadSettings, saveSettings } from "@/src/lib/settings";
import { domainOf } from "@/src/lib/targets";
import { mountBar, unavailableNote } from "@/src/ui/bar";

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="fact">
      <span className="hint">{label}</span>
      <span>{value || "Missing"}</span>
    </div>
  );
}

/** What the page in the current tab tells search engines; costs nothing. */
function ThisPage({ facts }: { facts: PageFacts }) {
  return (
    <>
      <h2>This page</h2>
      <Fact
        label={`Title (${facts.title.length} characters)`}
        value={facts.title}
      />
      <Fact
        label={`Description (${facts.description.length} characters)`}
        value={facts.description}
      />
      <Fact label={`H1 (${facts.h1.length})`} value={facts.h1.join(" | ")} />
      <Fact label="H2 headings" value={String(facts.h2Count)} />
      <Fact label="Words" value={facts.wordCount.toLocaleString()} />
      <Fact
        label="Images without alt text"
        value={`${facts.imagesWithoutAlt} of ${facts.images}`}
      />
      <Fact label="Canonical" value={facts.canonical} />
      <Fact label="Robots" value={facts.robots || "Not set (indexable)"} />
      <Fact label="Language" value={facts.language} />
      <Fact
        label="Structured data"
        value={facts.schemaTypes.join(", ") || "None"}
      />
    </>
  );
}

/** The same numbers a search result gets, for the site in the current tab. */
function ThisSite({ domain }: { domain: string }) {
  const holder = useRef<HTMLDivElement>(null);

  async function check() {
    if (!holder.current) return;
    const bar = mountBar(holder.current, "append");
    bar.showNote("Loading metrics…");
    const reply = await ask("serp-metrics", {
      targets: [{ url: null, domain }],
    });
    const metrics = reply.status === "ok" ? reply.results[0] : undefined;
    if (metrics) bar.showResult(metrics, false, domain);
    else if (reply.status !== "ok") bar.showNote(unavailableNote(reply));
  }

  return (
    <>
      <div className="row">
        <strong>{domain}</strong>
        <button onClick={() => void check()}>Check this site</button>
      </div>
      <div ref={holder} />
      <p className="hint">
        About 4 cents the first time; free for the next 24 hours.
      </p>
    </>
  );
}

function Popup() {
  const [status, setStatus] = useState<ToolbarStatus | null>(null);

  const [domain, setDomain] = useState<string | null>(null);
  const [facts, setFacts] = useState<PageFacts | null>(null);

  useEffect(() => {
    void ask("status", {}).then(setStatus);
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        setDomain(domainOf(tab?.url ?? ""));
        if (tab?.id === undefined) return;
        // Fails on pages Chrome keeps extensions out of; show nothing there.
        const [frame] = await browser.scripting
          .executeScript({ target: { tabId: tab.id }, func: readPage })
          .catch(() => []);
        setFacts(frame?.result ?? null);
      });
  }, []);

  if (!status) return null;

  async function setEnabled(enabled: boolean) {
    await saveSettings(chromeStore, {
      ...(await loadSettings(chromeStore)),
      enabled,
    });
    setStatus(await ask("status", {}));
  }

  return (
    <>
      <h1>OpenSEO Toolbar</h1>
      <div className="row">
        <label htmlFor="enabled" style={{ margin: 0 }}>
          Show metrics on Google
        </label>
        <input
          id="enabled"
          type="checkbox"
          checked={status.enabled}
          onChange={(event) => void setEnabled(event.target.checked)}
        />
      </div>
      <div className="row">
        <span>Spent today</span>
        <strong>
          {formatUsd(status.spentTodayUsd)} of {formatUsd(status.dailyCapUsd)}
        </strong>
      </div>
      {domain && status.enabled && status.hasCredentials && (
        <ThisSite domain={domain} />
      )}
      {!status.hasCredentials && (
        <p className="hint">
          Add your treg token or DataForSEO login in settings to start.
        </p>
      )}
      <p className="hint">Changes apply to your next search.</p>
      {facts && <ThisPage facts={facts} />}
      <div className="actions">
        <button onClick={() => void browser.runtime.openOptionsPage()}>
          Settings
        </button>
      </div>
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Popup />);
