# Spillway

After a company's cyber incident, where does the customer spending go? Spillway answers only from published sources: the affected business's own sales effect, competitors that a source names, before and after figures, and company statements, each with a verbatim quote, link and date. **Confirmed**, **estimated** and **unknown** are kept apart, and `as_of` hides anything published later. No model, no API keys, no paid services.

It is a **hand-checked record**, not a crawler. Two incidents are covered:

- Woolworths, December 2026 (supermarkets)
- Medibank, October 2022 (private health insurance), picked as an older case whose figures are in company releases

Anything else is answered `unknown`.

Telegraph intent: `RESEARCH_SYNTHESIS_GENERAL` (`question` in; `answer`, `source_count`, `sources`, `brief` out). It fits because the work is combining several dated sources into one cited answer. `FINANCIAL_DATA_GENERAL` is scored on market capitalisation and volume; `NEWS_SEARCH_GENERAL` returns coverage, not a reconciled answer.

## Run

```powershell
npm install
npm test
npm run verify
$env:PORT = "8080"; npm start
```

`PORT` and `HOST` set the listen address; `SPILLWAY_LIMIT_PER_MINUTE` (default 240) the per-IP limit. `spillway.yaml` is served at `/spillway.yaml`; its `base_url` and `id` are placeholders to set at registration.

`npm run verify` refetches every cited page and checks each quote is still there word for word. It needs `pdftotext` for the two PDF releases. On 23 December 2026 all 16 quotes passed.

## Endpoints

| Route | Does |
|---|---|
| `GET /shift?business=&incident_date=&as_of=` | the structured answer |
| `GET /research?question=&as_of=` | the same from a free question ("... as of 2026-12-16" also works) |
| `GET /incidents` | what is covered |
| `GET /health` | liveness |

## Reading an answer

- `confirmed`: a figure reported for what has happened.
- `estimated`: anyone's estimate or forecast, with `estimated_by`. Coles' own $360 million is here, because Coles calls it an estimate.
- `statements`: words with no figure.
- `unknown`: what nobody has published.
- `competitors[].gain_from_incident` says whether a source says the company gained; `figure` says whether anyone has put a number on that company.
- `linked_to_incident: false` marks a published figure whose source does not connect it to the incident (nib's growth is the example). It is never counted as a gain.
- Figures with different periods or measures are never subtracted from one another.
- `live_announcements` are ASX headlines within 120 days of the incident. They point at things to read; they are not figures.
- `confidence` is a fixed label: 0.85 with a confirmed figure, 0.6 with estimates only, 0 when unknown. It is not a probability.

## Real examples (run 23 December 2026 UTC)

| Question | Answer in short |
|---|---|
| Which competitors gained sales after the Woolworths cyber attack? | Woolworths about $180m lost to 13 December (confirmed); Coles about $360m extra, 8 to 22 December (Coles' estimate) |
| How much did Coles gain from the Woolworths outage? | estimated, about $360m, with the Coles wording quoted |
| Did Aldi gain from the Woolworths cyber attack? | an analyst expects a gain; no figure published |
| Did Woolworths lose sales to Bunnings? | an analyst view that it stands to benefit; no figure |
| Where did spending go, as of 2026-12-16? | only the $180m loss; Coles' gain unknown; Aldi not yet listed |
| What was known as of 2026-12-01? | unknown: no incident had happened |
| Which insurers gained customers after the Medibank cyber attack? | Medibank lost almost 13,000 policies (confirmed); nib's gain unknown |
| Where did Medibank's customers go, as of 2022-12-31? | unknown: nothing published yet |
| Did nib gain customers from Medibank? | unknown: nib grew 4.2% over 12 months but did not link it to Medibank |
| Who picked up Optus customers after its 2022 breach? | unknown: not covered |

```
GET /research?question=Did Aldi gain from the Woolworths cyber attack?
→ "answer": "Aldi: a gain is expected by Craig Woolford, MST Marquee, but no figure has been published. Confirmed. Woolworths: \"Group sales to 13 December have been negatively impacted by approximately $180 million ..."
```

## Sources and terms

| Source | Used for | Licence and terms |
|---|---|---|
| Medibank and nib results releases | company figures | copyright the company; short quotes with attribution and link |
| ABC News, BleepingComputer, The Nightly | company statements and analyst views as reported | copyright the publisher; one or two sentences quoted with attribution and link. Check before any commercial use |
| [ABS Monthly Household Spending Indicator](https://www.abs.gov.au/statistics/economy/finance/monthly-household-spending-indicator/latest-release) | industry-wide baseline | CC BY 4.0 |
| ASX announcement headlines (`asx.api.markitdigital.com`, the feed behind asx.com.au) | live headlines only | **Unofficial use of an undocumented endpoint; ASX terms do not license redistribution.** Fine for a prototype; remove `liveHeadlines` or license it for a product |

Tried and not used: `data.api.abs.gov.au` (503); ABS Retail Trade (ceased after June 2025); woolworthsgroup.com.au, the ACCC site, the RBA CSV tables and Market Index (403 to automated requests, not worked around); GDELT (rate limited).

## Cost

One small Node process and a JSON file. Upstream traffic is at most one headline request per company per 10 minutes.

## Limitations and not verified

- Coverage is two incidents. Adding one means adding quotes to `data/incidents.json` and running `npm run verify`.
- Records go stale. Woolworths is still unfolding; `checked_on` says when they were last read.
- The Woolworths and Coles statements are quoted **from press reports**, not from the ASX documents themselves, which could not be fetched. Replace them with the filings when possible.
- Analyst views come from one analyst in one ABC article.
- No official statistic covering the incident exists until 9 February 2027, and ABS does not split spending by company.
- `verify` proves the words are on the page, not that the page is right.
- Not deployed or registered, and not run against the network's scorer.
