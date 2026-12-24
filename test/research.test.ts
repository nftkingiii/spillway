import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { judge } from "../src/research/direction.ts";
import { createResearch } from "../src/research/index.ts";
import { readQuestion } from "../src/research/question.ts";
import { readSupplied } from "../src/research/supplied.ts";
import { isSpendingShift } from "../src/route.ts";
import type { Data } from "../src/shift.ts";

const data: Data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));

// Invented papers, shaped like each source's reply. Nothing here is a real finding.
const paper = (id: number, title: string, conclusion: string, types: string[] = ["meta-analysis"]) => ({
  pmid: String(id),
  title,
  abstractText: `<h4>Background</h4>Test fixture text about the question, long enough to be read. <h4>Results</h4>The pooled relative risk was 0.85 (95% CI 0.80-0.90) for coffee and cardiovascular disease. <h4>Conclusions</h4>${conclusion}`,
  pubYear: "2025",
  journalInfo: { journal: { title: "Fixture Journal" } },
  authorString: "Tester A.",
  pubTypeList: { pubType: types },
});
const PAPERS = [
  paper(1, "Coffee and cardiovascular disease: a meta-analysis", "Coffee consumption was associated with a lower risk of cardiovascular disease."),
  paper(2, "Coffee intake and coronary heart disease", "Moderate coffee consumption was associated with a reduced risk of coronary heart disease."),
  paper(3, "Coffee and stroke: cohort evidence", "No significant association was found between coffee consumption and the risk of stroke.", ["journal article"]),
  paper(4, "Coffee consumption and liver cirrhosis", "Coffee consumption was associated with a lower risk of cirrhosis."),
  paper(5, "Tea and cardiovascular disease", "Tea was associated with a lower risk of cardiovascular disease."),
];

function fake(down: (url: string) => boolean = () => false) {
  const asked: { url: string; agent: string }[] = [];
  const fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, agent: String((init?.headers as Record<string, string>)["user-agent"]) });
    if (down(url)) return new Response("unavailable", { status: 503 });
    if (url.includes("europepmc")) return Response.json({ resultList: { result: PAPERS } });
    if (url.includes("esearch")) return Response.json({ esearchresult: { idlist: [] } });
    if (url.includes("crossref")) return Response.json({ message: { items: [] } });
    if (url.includes("wikipedia")) return Response.json({ query: { pages: {} } });
    if (url.includes("openalex")) return Response.json({ results: [] });
    return new Response("<feed></feed>");
  }) as typeof globalThis.fetch;
  return { asked, research: createResearch({ fetch, spacingMs: {}, now: () => new Date("2026-12-23T00:00:00Z") }) };
}

test("leads with the combined reading, cites each claim and leaves other subjects out", async () => {
  const out = await fake().research("Summarize what the latest studies say about coffee's effect on heart health.");
  assert.match(out.answer, /^(On balance|Tentatively) \(\w+ confidence\): the evidence found links coffee to a /);
  assert.match(out.answer, /2 of 3 sources/);
  assert.match(out.answer, /1 no clear effect \[3\]/);
  assert.match(out.answer, /Strength of evidence/);
  assert.doesNotMatch(out.answer, /cirrhosis|Tea was/);
  assert.equal(out.source_count, 3);
  assert.ok(out.sources.every((s) => s.startsWith("https://pubmed.ncbi.nlm.nih.gov/")));
  assert.ok(out.brief.length <= 80);
});

test("every sentence quoted from a paper is in its abstract", async () => {
  const out = await fake().research("Does coffee affect heart health?");
  const source = PAPERS.map((p) => p.abstractText.replace(/<[^>]+>/g, "")).join(" ");
  const quotes = [...out.answer.matchAll(/"([^"]{40,})"/g)].map((m) => m[1]!.replace(/\u2026$/, ""));
  assert.ok(quotes.length >= 3);
  for (const q of quotes) assert.ok(source.includes(q), q);
});

test("a source that is down gives a partial answer, and nothing relevant is said honestly", async () => {
  const partial = await fake((u) => u.includes("crossref")).research("Does coffee affect heart health?");
  assert.equal(partial.status, "synthesised");
  assert.match(partial.answer, /Not reached this time: Crossref/);
  const none = await fake(() => true).research("Does coffee affect heart health?");
  assert.equal(none.status, "nothing_found");
  assert.equal(none.source_count, 0);
  assert.match(none.answer, /^No relevant findings/);
  const off = await fake().research("Does the zorbulon protocol affect flumph migration?");
  assert.equal(off.status, "nothing_found");
});

test("sends a generic user agent and no personal parameters", async () => {
  const f = fake();
  await f.research("Does coffee affect heart health?");
  assert.ok(f.asked.length > 3);
  for (const a of f.asked) {
    assert.equal(a.agent, "spillway/0.1 (https://telegraph-hub.belgiumcentral.cloudapp.azure.com/spillway)");
    assert.doesNotMatch(a.url, /mailto|email|api_key/i);
  }
});

test("supplied text is what gets synthesised, with no request made", async () => {
  const f = fake();
  const out = await f.research("Synthesise these findings:\n1. Trial A found the drug reduced pain.\n2. Trial B found no significant difference in pain.\n3. A cohort study reported lower pain with the drug.");
  assert.equal(f.asked.length, 0);
  assert.equal(out.source_count, 3);
  assert.match(out.answer, /\[2\] Trial B found no significant difference/);
  const series = await f.research("Summarise:\n2020: 120\n2021: 150\n2022: 180");
  assert.match(series.answer, /rose from 120 to 180, a change of \+60 \(\+50%\)/);
  assert.equal(readSupplied("Summarize what studies say: does coffee harm the heart?"), null);
});

test("direction is read conservatively", () => {
  const vaccines = readQuestion("Do vaccines increase the risk of autism?");
  assert.equal(judge("No convincing evidence was found that vaccination was associated with an increased risk of autism.", vaccines, false), "null");
  const wages = readQuestion("Do minimum wage increases reduce employment?");
  assert.equal(judge("Minimum wage increases did not reduce employment.", wages, false), "null");
  assert.equal(judge("Minimum wage increases lowered employment among teenagers.", wages, false), "down");
  const coffee = readQuestion("Does coffee affect heart health?");
  assert.equal(judge("Coffee may raise the risk of heart attack but protect against stroke.", coffee, false), "mixed");
});

test("reads what acts on what", () => {
  for (const [q, subject, outcome] of [
    ["What do studies say about the effect of exercise on sleep quality?", ["exercise"], "sleep quality"],
    ["Is there a link between air pollution and dementia?", ["air pollution"], "dementia"],
    ["Do electric vehicles produce fewer lifecycle emissions than petrol cars?", ["electric vehicles", "petrol cars"], "lifecycle emissions"],
  ] as const) {
    const read = readQuestion(q);
    assert.deepEqual(read.subject.map((c) => c.label), [...subject], q);
    assert.equal(read.outcome?.label, outcome, q);
  }
});

test("only a spending-shift question takes the incident records", () => {
  for (const q of [
    "Where did spending go after the Woolworths cyber attack?",
    "Did Aldi gain from the Woolworths cyber attack?",
    "Did Woolworths lose sales to Bunnings?",
    "Did nib gain customers from Medibank?",
    "Which insurers gained customers after the Medibank cyber attack?",
    "Who picked up Optus customers after its 2022 breach?",
    "Woolworths",
  ])
    assert.ok(isSpendingShift(data, q), q);
  for (const q of [
    "Summarise research on coffee and heart health",
    "How large is Woolworths' share of the Australian supermarket sector?",
    "What do studies say about how data breaches like Medibank's affect customer trust?",
    "What is the history of Woolworths in Australia?",
    "How do cyber attacks affect company sales?",
    "What are the health effects of Medibank's wellness programs?",
  ])
    assert.ok(!isSpendingShift(data, q), q);
});

test("/research takes long questions, refuses only missing or oversized ones, and routes both kinds", async () => {
  const f = fake();
  const app = createApp(data, () => new Date("2026-12-23T10:00:00Z"), f.research);
  const ask = async (question: string) => app("/research", new URLSearchParams({ question }));
  assert.equal((await ask("")).status, 400);
  assert.equal((await ask("x".repeat(6001))).status, 400);
  assert.equal((await ask(`Does coffee affect heart health? ${"Some context. ".repeat(300)}`)).status, 200);
  const shifted = (await ask("Did Aldi gain from the Woolworths cyber attack?")).body as { business: string };
  assert.equal(shifted.business, "Woolworths");
  const general = (await ask("Summarise research on coffee and heart health")).body as Record<string, unknown>;
  assert.ok(!("business" in general) && typeof general.answer === "string" && Array.isArray(general.sources));
});
