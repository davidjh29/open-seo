import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { chromeStore } from "@/src/lib/chrome-store";
import { formatUsd } from "@/src/lib/format";
import { ask } from "@/src/lib/messages";
import type { ToolbarStatus } from "@/src/lib/metrics-service";
import { loadSettings, saveSettings } from "@/src/lib/settings";
import { domainOf } from "@/src/lib/targets";
import { mountBar, unavailableNote } from "@/src/ui/bar";

/** The same numbers a search result gets, for the site in the current tab. */
function ThisSite({ openSeoProjectUrl }: { openSeoProjectUrl: string }) {
  const [domain, setDomain] = useState<string | null>(null);
  const holder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => setDomain(domainOf(tab?.url ?? "")));
  }, []);

  if (!domain) return null;

  async function check(site: string) {
    if (!holder.current) return;
    const bar = mountBar(holder.current, "append");
    bar.showNote("Loading metrics…");
    const reply = await ask("serp-metrics", {
      targets: [{ url: null, domain: site }],
    });
    const metrics = reply.status === "ok" ? reply.results[0] : undefined;
    if (metrics)
      bar.showResult(metrics, false, {
        domain: site,
        openSeoProjectUrl,
      });
    else if (reply.status !== "ok") bar.showNote(unavailableNote(reply));
  }

  return (
    <>
      <div className="row">
        <strong>{domain}</strong>
        <button onClick={() => void check(domain)}>Check this site</button>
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

  useEffect(() => {
    void ask("status", {}).then(setStatus);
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
      {status.enabled && status.hasCredentials && (
        <ThisSite openSeoProjectUrl={status.openSeoProjectUrl} />
      )}
      {!status.hasCredentials && (
        <p className="hint">
          Add your treg token or DataForSEO login in settings to start.
        </p>
      )}
      <p className="hint">Changes apply to your next search.</p>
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
