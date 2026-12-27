# Spillway

Spillway combines what several sources say about a question into one cited answer. Its speciality is one question in particular: after a company's cyber incident, where does the customer spending go? Spillway answers only from published sources: the affected business's own sales effect, competitors that a source names, before and after figures, and company statements, each with a verbatim quote, link and date. **Confirmed**, **estimated** and **unknown** are kept apart, and `as_of` hides anything published later. It runs on rules with no keys; an optional Google Gemini reader can write general syntheses (free tier, or paid).

Two routes sit behind `/research`:

- **Spending shift** (the speciality): a **hand-checked record**, not a crawler. Woolworths, December 2026 (supermarkets) and Medibank, October 2022 (private health insurance, picked as an older case whose figures are in company releases). Yotpo and the shops that used it, Bunnings, NAB, Australia Post and the Department of Home Affairs (all December 2026) and DP World Australia (November 2023) are recorded too, but no spending figure or gainer was found for any of them on 26 December 2026, and the answer says so. A spending question about another company is answered `unknown`.
- **General research**: everything else, described below.

A question goes to the records when it is about a recorded company's lost or gained customers, spending or sales and mentions the incident or a recorded competitor; when it asks the same of another named company after a cyber incident; or when it uses `as_of`, `incident_date` or `business`. Mentioning a recorded company in any other context goes to general research.

## General research

1. A question that brings its own material (numbered or listed findings, "Synthesise these findings: ...", a dated series) is synthesised from that text only, with no request made.
2. Otherwise the question is read for what acts on what ("effect of X on Y", "X vs Y") and each source is searched.
3. A study is kept only if it is about the subject asked and reaches the outcome asked about. Protocols, corrections, retractions, animal studies (for health questions) and studies of a remedy for the thing asked about are dropped.
4. From each abstract the conclusion sentence is picked. Its direction (favourable, unfavourable, higher, lower, no clear effect, mixed) is judged by wording rules, and left unread when unsure.
5. The answer opens with a plain sentence answering the question and its confidence (or says there is no firm yes or no), quotes the strongest source, then the others, where they agree and differ, the strength of evidence (study types, years, how many), effect sizes only where an abstract states them, and the citations. `brief` is at most 80 characters.

Every well-formed question gets HTTP 200 within about 30 seconds: each request has a timeout and one retry, the whole question has a 27 second budget, and a source that fails is named in the answer. When nothing relevant is found the answer says so. A missing question, or one over 6000 characters, is a 400.

Telegraph intent: `RESEARCH_SYNTHESIS_GENERAL` (`question` in; `answer`, `source_count`, `sources`, `brief` out). `FINANCIAL_DATA_GENERAL` is scored on market capitalisation and volume; `NEWS_SEARCH_GENERAL` returns coverage, not a reconciled answer.

## Model reader (optional)

With `GEMINI_API_KEY` set, a general question's retrieved abstracts, reference pages or supplied items are put to Gemini, which writes the overall reading, where the sources agree and differ, how strong the evidence is, and cites them. Counts of sources are taken out of the model's text; the number cited is computed in code. Spending-shift answers never use it. Every quote must appear in its passage, and every number and date in the answer must appear in the passages or the question; otherwise the reply is dropped and the rules answer is returned. The same happens with no key, a rate limit or an error. Passages are sent as data, with an instruction to ignore anything in them that asks for action.

| Variable | Meaning |
| --- | --- |
| `GEMINI_API_KEY` | from the environment only; sent in the `x-goog-api-key` header |
| `GEMINI_MODELS` | comma-separated, tried in order; default `gemini-3.5-flash-lite,gemini-3.1-flash-lite` |
| `GEMINI_PER_MINUTE` | calls a minute from this process, default 10, never more than 11 |

Temperature 0, JSON output with a schema, 12 s per call, at most 8 s waiting for a turn, two calls at a time, cache by question and passages. One call a question, two at most: on 429, 404, 5xx or a timeout the next model is asked (with one model, the same again after a wait), and then the rules answer stands.

**Terms and cost** (Gemini API Additional Terms, read December 2026): on the unpaid tier Google may use submitted text to improve its products and human reviewers may read it; the paid tier does not. Users must be 18 or over, use is for business or professional purposes, and serving users in the EEA, Switzerland or the UK requires the paid tier. The free limit measured on the server is 15 requests a minute per model for the whole project, shared by every service using the key; the daily limit is unknown.

## Run

```powershell
npm install
npm test
npm run verify
$env:PORT = "8080"; npm start
```

`PORT` and `HOST` set the listen address; `SPILLWAY_LIMIT_PER_MINUTE` (default 240) the per-IP limit. `spillway.yaml` is served at `/spillway.yaml`; its `base_url` and `id` are placeholders to set at registration.

The tests use made-up fixtures and no network. `npm run verify` refetches every page cited by the incident records and checks each quote is still there word for word. It needs `pdftotext` for the two PDF releases. On 27 December 2026 every quote passed except the ABS one, whose page answered 503 that day.

## Endpoints

| Route | Does |
|---|---|
| `GET /shift?business=&incident_date=&as_of=` | the structured answer |
| `GET /research?question=&as_of=` | general research synthesis, or the spending-shift answer (see above) |
| `GET /incidents` | what is covered |
| `GET /health` | liveness |

## Reading a spending-shift answer

- `confirmed`: a figure reported for what has happened.
- `estimated`: anyone's estimate or forecast, with `estimated_by`. Coles' own $360 million is here, because Coles calls it an estimate.
- `statements`: words with no figure.
- `part_of`: set on a figure that is already inside another one, such as the $140 million in Australian Food inside Woolworths' $180 million. It is quoted, never counted or added twice.
- `scope`: present when the question asks only for a company's own figures ("What has Woolworths itself published?"). Then only that company's confirmed figures, its own estimates and its statements are returned; a company with none says so.
- `unknown`: what nobody has published.
- `competitors[].gain_from_incident` says whether a source says the company gained; `figure` says whether anyone has put a number on that company.
- `linked_to_incident: false` marks a published figure whose source does not connect it to the incident (nib's growth is the example). It is never counted as a gain.
- Figures with different periods or measures are never subtracted from one another.
- `confidence` is a fixed label for what was asked: 0.85 with a confirmed figure, 0.6 with estimates only, 0.4 when a source says a company gained but gives no figure, or when the question wants a forecast, a share or a cause no source gives, 0 when unknown. It is not a probability.
- A date can be written in words ("as of 14 December 2026"); day comes first in 14/12/2026.
- Recorded businesses listed together are all answered: the others are in `also`, and `confidence` is the lowest of them. A company named with no record is said to have none.

## Spending-shift examples (run 23 December 2026 UTC)

| Question | Answer in short |
|---|---|
| What has Woolworths itself published as lost sales? | only its own: about $180m, of which about $140m in Australian Food (both confirmed) |
| Which competitors gained sales after the Woolworths cyber attack? | Woolworths about $180m lost to 13 December (confirmed); Coles about $360m extra, 8 to 22 December (Coles' estimate) |
| How much did Coles gain from the Woolworths outage? | estimated, about $360m, with the Coles wording quoted |
| Did Aldi gain from the Woolworths cyber attack? | an analyst expects a gain; no figure published |
| Did Woolworths lose sales to Bunnings? | an analyst view that it stands to benefit; no figure |
| Where did spending go after the Woolworths attack, as of 2026-12-16? | only the $180m loss; Coles' gain unknown; Aldi not yet listed |
| Woolworths sales after the outage as of 2026-12-01? | unknown: no incident had happened |
| Which insurers gained customers after the Medibank cyber attack? | Medibank lost almost 13,000 policies (confirmed); nib's gain unknown |
| Where did Medibank's customers go, as of 2022-12-31? | unknown: nothing published yet |
| Did nib gain customers from Medibank? | unknown: nib grew 4.2% over 12 months but did not link it to Medibank |
| Who picked up Optus customers after its 2022 breach? | unknown: not covered |

```
GET /research?question=Did Aldi gain from the Woolworths cyber attack?
→ "answer": "Aldi: a gain is expected by Craig Woolford, MST Marquee, but no figure has been published. Confirmed. Woolworths: \"Group sales to 13 December have been negatively impacted by approximately $180 million ..."
```

## Sources and terms

### General research (live, keyless)

| Source | Used for | Licence and terms |
|---|---|---|
| [Europe PMC REST](https://europepmc.org/RestfulWebService) | abstracts, publication types | free to query; abstracts remain copyright their publishers or authors ([copyright](https://europepmc.org/Copyright)) |
| [PubMed E-utilities](https://www.ncbi.nlm.nih.gov/books/NBK25497/) | abstracts of reviews and trials (health questions) | at most 3 requests a second without a key (spaced 400 ms here); [NLM terms](https://www.ncbi.nlm.nih.gov/home/about/policies/); abstracts may be copyrighted |
| [Crossref REST](https://api.crossref.org/) | abstracts across all subjects | metadata is free to reuse; abstracts remain copyright their publishers; public pool, one request at a time, no `mailto` sent; left out when many questions arrive at once |
| [arXiv API](https://info.arxiv.org/help/api/tou.html) | preprints (technology, physics, economics) | one request every 3 seconds; metadata CC0, papers under their own licences |
| [Wikipedia API](https://www.mediawiki.org/wiki/API:Main_page) | background and questions of record | text CC BY-SA 4.0, attributed by page link |
| [OpenAlex](https://docs.openalex.org/) | backup when the others find little | data CC0; anonymous callers are rate limited |

Only short sentences are quoted, each with its link. The user agent is `spillway/0.1 (https://telegraph-hub.belgiumcentral.cloudapp.azure.com/spillway)`; no name or email is sent. A 429 or 403 from a host is not retried or worked around; the host is left alone for a while.

### Spending-shift records

| Source | Used for | Licence and terms |
|---|---|---|
| Medibank and nib results releases | company figures | copyright the company; short quotes with attribution and link |
| ABC News, BleepingComputer, The Nightly, SmartCompany, HortiDaily, Just Food, InDaily, The Motley Fool Australia, Al Jazeera, Region Canberra; Yotpo, NAB, Australia Post, Wesfarmers and DP World notices | company statements and analyst views as reported | copyright the publisher; one or two sentences quoted with attribution and link. Check before any commercial use |
| [ABS Monthly Household Spending Indicator](https://www.abs.gov.au/statistics/economy/finance/monthly-household-spending-indicator/latest-release) | industry-wide baseline | CC BY 4.0 |

Tried and not used: `data.api.abs.gov.au` (503); ABS Retail Trade (ceased after June 2025); woolworthsgroup.com.au, the ACCC site, the RBA CSV tables and Market Index (403 to automated requests, not worked around); GDELT (rate limited).

## Cost

One small Node process and a JSON file. Spending-shift and supplied-text answers make no upstream requests; a general question makes about ten keyless ones.

## Limitations and not verified

General research:

- Without the model reader it selects and quotes sentences; it does not understand them. Direction rules can misread a sentence, and relevance rules can keep a narrow or tangential study or drop a good one.
- It reads a handful of top search results, not the whole literature, and no full texts. It is not a systematic review and does not assess bias or study quality beyond type.
- Questions phrased unusually, very broad "what are" questions, and topics outside the sources (current events, products, local facts) get weak or empty answers.
- English only. Live sources change, so the same question can read differently later.
- Speed depends on the sources; a slow one costs up to about 25 seconds and may be left out.

Spending-shift records:

- Coverage is eight incidents, six of them with no spending figure. Adding one means adding quotes to `data/incidents.json` and running `npm run verify`.
- Records go stale. Woolworths is still unfolding; `checked_on` says when they were last read.
- The Woolworths and Coles statements are quoted **from press reports**, not from the ASX documents themselves, which could not be fetched. Replace them with the filings when possible.
- Analyst views come from one analyst in one ABC article. A UBS estimate exists but no readable page carrying it was found, so it is not recorded.
- Drakes' 25 per cent is its director's count of shoppers in its stores, not sales.
- No official statistic covering the incident exists until 9 February 2027, and ABS does not split spending by company.
- `verify` proves the words are on the page, not that the page is right.
- Not deployed or registered, and not run against the network's scorer.
