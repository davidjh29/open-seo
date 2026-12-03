# OpenSEO Toolbar (Chrome extension)

Shows SEO metrics under every organic result on a Google results page, and
keyword metrics for the search itself. Data is DataForSEO's, fetched straight
from the browser through your own [treg](https://treg.to) or DataForSEO
account; there is no server.

Per result: domain rank, referring domains, backlinks, spam score, estimated
monthly organic traffic and the number of keywords the domain ranks for, plus
rank, referring domains and backlinks for the page.

Per result, on clicking Details: the domain's referring domains month by month
for the last six months and its five keywords that bring the most traffic. A
domain ranking for more than 1,000 keywords shows the count instead, with a
"Show top 5" button. "Show top linking sites" lists the ten strongest sites
linking to the domain.

Per search: volume, difficulty, CPC and intent.

In the popup: what the page in the current tab tells search engines (title,
description, headings, word count, image alt text, canonical, robots, language
and structured data), read from the page itself at no cost. "Check this site"
adds the same numbers and details a search result gets.

## Install

```sh
pnpm install
pnpm build
```

In Chrome, open `chrome://extensions`, turn on Developer mode, choose
"Load unpacked" and pick `extension/.output/chrome-mv3`.

Click the toolbar icon, open Settings, and fill in one data source (a
DataForSEO account is used when both are filled in):

- **treg**: paste your team's API token from treg.to. treg resells DataForSEO
  calls from a prepaid balance, so there is no DataForSEO signup or minimum
  top-up. It is a third party, unaffiliated with OpenSEO, and your calls run on
  an account its other customers share.
- **DataForSEO account**: enter the API login and password from your DataForSEO
  dashboard. The Backlinks API has to be enabled on the account.

Credentials are stored only in the browser and sent only to the source they
belong to.

## Cost

Each new search makes three DataForSEO requests: one backlinks summary for
every domain and page on the results page, one traffic estimate for the
domains, and one keyword overview. In December 2026 a seven-result search cost
$0.05 through treg.

Details cost extra and are fetched only when clicked: about $0.024 for the link
trend, $0.013 for the top keywords and $0.024 for the linking sites, per domain. "Check this site" costs about
$0.04.

- Results are cached for 24 hours, so a domain or page seen again costs nothing.
- The popup shows what the toolbar has spent today.
- A daily cap (default $1) stops new requests once it is reached.
- The popup switch turns the toolbar off entirely; nothing is fetched while off.

## Development

```sh
pnpm dev          # Chrome with the extension loaded and live reload
pnpm test
pnpm types:check
```

`src/lib/serp.ts` is the only file that knows Google's markup. If bars stop
appearing, save a results page, trim it into
`src/lib/fixtures/google-serp.html`, and fix the parser against it.

`src/lib/types.ts` defines `MetricsProvider`. DataForSEO is the only
implementation today; a provider backed by an OpenSEO server can replace it
without touching the toolbar.
