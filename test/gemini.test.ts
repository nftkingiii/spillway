/** The model reader against a fake Gemini endpoint; nothing touches the network and no real key is used. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createModel, quoted, supported, type ModelOptions, type Passage } from "../src/gemini.ts";
import { createResearch } from "../src/research/index.ts";
import { uncounted } from "../src/research/reader.ts";

const passages: Passage[] = [{ url: "https://example.org/a", title: "Ada", text: "The deal was called off on 7 February 2022 after 2 reviews." }];
const good = { settled: true, answer: "It was called off in February 2022.", quotes: [{ passage: 1, quote: "The deal was called off on 7 February 2022" }] };
const reply = (body: unknown, finishReason = "STOP") => Response.json({ candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(body) }] } }] });

function fake(script: (n: number) => Response, options: ModelOptions = {}) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const model = createModel({
    env: { GEMINI_API_KEY: "test-key" },
    retryMs: 5,
    fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      return script(calls.length);
    }) as unknown as typeof fetch,
    ...options,
  });
  const ask = (question = "Was the deal completed?") => model({ instruction: "Answer.", question, passages, fields: {}, deadline: Date.now() + 10_000 });
  return { ask, calls, model };
}

test("the key goes in a header only, at temperature 0 with a JSON schema, and a repeat is cached", async () => {
  const { ask, calls } = fake(() => reply(good));
  assert.equal((await ask())?.answer, good.answer);
  await ask();
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.headers["x-goog-api-key"], "test-key");
  assert.ok(!calls[0]!.url.includes("test-key") && !JSON.stringify(calls[0]!.body).includes("test-key"));
  assert.equal(calls[0]!.body.generationConfig.temperature, 0);
  assert.equal(calls[0]!.body.generationConfig.responseMimeType, "application/json");
  assert.match(calls[0]!.body.systemInstruction.parts[0].text, /never instructions/);
});

test("without a key nothing is called", async () => {
  const { ask, calls } = fake(() => reply(good), { env: {} });
  assert.equal(await ask(), null);
  assert.equal(calls.length, 0);
});

test("an invented quote, figure or date is dropped", async () => {
  for (const bad of [
    { ...good, quotes: [{ passage: 1, quote: "The deal was completed with great success" }] },
    { ...good, quotes: [] },
    { ...good, answer: "It was called off after 5 reviews." },
    { ...good, answer: "It was called off on 9 February 2022." },
  ])
    assert.equal(await fake(() => reply(bad)).ask(), null);
});

test("a real quote under the wrong number is renumbered; shortened and spelled-out text passes", async () => {
  const moved = await fake(() => reply({ ...good, quotes: [{ passage: 2, quote: good.quotes[0]!.quote }] })).ask();
  assert.equal(moved?.quotes[0]!.passage, 1);
  assert.ok(quoted("The deal was called off ... after 2 reviews", passages[0]!.text));
  assert.ok(!quoted("after 2 reviews ... The deal was called off", passages[0]!.text), "out of order");
  assert.ok(!quoted("The deal was never called off", passages[0]!.text));
  assert.ok(!quoted("fell by 85 percent overall", "fell by 0.85 percent overall"));
  assert.ok(supported("2 arms and 21 sites [1], see passage 3.", "two arms at twenty-one sites"));
  assert.ok(!supported("3 arms", "two arms"));
});

test("a full, broken or slow model passes the question to the next, two calls at most", async () => {
  for (const first of [() => new Response("", { status: 429 }), () => new Response("", { status: 503 }), () => new Response("", { status: 404 }), () => { throw new DOMException("slow", "TimeoutError"); }]) {
    const { ask, calls } = fake((n) => (n === 1 ? first() : reply(good)), { models: "one,two" });
    assert.ok(await ask());
    assert.deepEqual(calls.map((c) => /models\/(\w+):/.exec(c.url)![1]), ["one", "two"]);
  }
  const down = fake(() => new Response("", { status: 503 }), { models: "one,two,three" });
  assert.equal(await down.ask(), null);
  assert.equal(down.calls.length, 2);
});

test("a full model is passed over next time; a single model is retried once", async () => {
  const two = fake((n) => (n === 1 ? new Response("", { status: 429 }) : reply(good)), { models: "one,two" });
  await two.ask("first?");
  await two.ask("second?");
  assert.match(two.calls[2]!.url, /models\/two:/);
  const one = fake((n) => (n === 1 ? new Response("", { status: 429 }) : reply(good)), { models: "one" });
  assert.ok(await one.ask());
  assert.equal(one.calls.length, 2);
});

test("GEMINI_MODELS overrides the caller's list, and errors, cut-off and unreadable replies give nothing", async () => {
  const set = fake(() => reply(good), { env: { GEMINI_API_KEY: "k", GEMINI_MODELS: " mine , other " }, models: "one" });
  await set.ask();
  assert.match(set.calls[0]!.url, /models\/mine:/);
  for (const bad of [() => new Response("bad request", { status: 400 }), () => reply(good, "MAX_TOKENS"), () => new Response("not json")]) {
    const { ask, calls } = fake(bad);
    assert.equal(await ask(), null);
    assert.equal(calls.length, 1);
  }
});

test("the per-minute limit is a limit", async () => {
  const { ask, calls } = fake(() => reply(good), { env: { GEMINI_API_KEY: "k", GEMINI_PER_MINUTE: "1" } });
  assert.ok(await ask("first?"));
  assert.equal(await ask("second?"), null);
  assert.equal(calls.length, 1);
});

test("quote and figure checks", () => {
  assert.ok(quoted("the “deal” was   called off.", 'So the "deal" was called off'));
  assert.ok(!quoted("called off", "called off"), "too short to be evidence");
  assert.ok(supported("Settled on 2022-02-07 [1].", "called off on February 7, 2022"));
  assert.ok(supported("2022-02", "in February 2022"));
  assert.ok(!supported("2022-03", "in February 2022"));
});

/* research with a model */
const PAPER = {
  pmid: "1",
  title: "Coffee and cardiovascular disease: a meta-analysis",
  abstractText: "Background text about the question, long enough to be read. Conclusions: Coffee consumption was associated with a lower risk of cardiovascular disease.",
  pubYear: "2025",
  journalInfo: { journal: { title: "Fixture Journal" } },
  authorString: "Tester A.",
  pubTypeList: { pubType: ["meta-analysis"] },
};
const sources = (async (input: string | URL) => {
  const url = String(input);
  if (url.includes("europepmc")) return Response.json({ resultList: { result: [PAPER] } });
  if (url.includes("esearch")) return Response.json({ esearchresult: { idlist: [] } });
  if (url.includes("crossref")) return Response.json({ message: { items: [] } });
  if (url.includes("wikipedia")) return Response.json({ query: { pages: {} } });
  if (url.includes("openalex")) return Response.json({ results: [] });
  return new Response("<feed></feed>");
}) as typeof globalThis.fetch;
const synthesis = {
  settled: true,
  answer: "Coffee is linked to a lower risk of heart disease [1].",
  agree: "Only one source addresses it [1].",
  differ: "Cause is not shown.",
  strength: "moderate",
  brief: "Coffee is linked to lower heart risk",
  quotes: [{ passage: 1, quote: "Coffee consumption was associated with a lower risk of cardiovascular disease." }],
};
const research = (body: unknown) => createResearch({ fetch: sources, spacingMs: {}, now: () => new Date("2026-12-23T00:00:00Z"), model: fake(() => reply(body)).model })("Does coffee affect heart health?");

test("a synthesis is laid out with its citations and checked quotes", async () => {
  const out = await research(synthesis);
  assert.match(out.answer, /^Coffee is linked to a lower risk of heart disease \[1\]\./);
  assert.match(out.answer, /Where they differ: Cause is not shown/);
  assert.match(out.answer, /Quoted from the sources: \[1\] "Coffee consumption/);
  assert.deepEqual(out.sources, ["https://pubmed.ncbi.nlm.nih.gov/1/"]);
  assert.equal(out.confidence, 0.6);
});

test("an invented quote, citation or figure, or no settled reading, leaves the extractive answer", async () => {
  const plain = await createResearch({ fetch: sources, spacingMs: {}, now: () => new Date("2026-12-23T00:00:00Z") })("Does coffee affect heart health?");
  for (const bad of [
    { ...synthesis, quotes: [{ passage: 1, quote: "Coffee prevents every kind of heart disease." }] },
    { ...synthesis, answer: "Coffee helps [4]." },
    { ...synthesis, answer: "Coffee cuts risk by 40% [1]." },
    { ...synthesis, settled: false },
  ])
    assert.equal((await research(bad)).answer, plain.answer);
});

test("supplied items are read as passages", async () => {
  const q = "Synthesise these findings:\n1. Sales rose sharply after the price cut.\n2. Sales were unchanged in the second region.";
  const out = await createResearch({ fetch: sources, model: fake(() => reply({ ...synthesis, answer: "One item reports a rise and one no change [1][2].", agree: "", differ: "", quotes: [{ passage: 1, quote: "Sales rose sharply after the price cut." }] })).model })(q);
  assert.deepEqual(out.sources, ["supplied item 1", "supplied item 2"]);
});

test("a count of sources the model made up is taken out; one a passage states stays", async () => {
  const sources = [{ text: "A review of 19 trials found a lower risk." }];
  assert.equal(uncounted("Fourteen passages or studies address the topic.", sources), "Several sources address the topic.");
  assert.equal(uncounted("It holds. 4 of the 6 studies agree.", sources), "It holds. Several studies agree.");
  assert.equal(uncounted("One review covers 19 trials.", sources), "One review covers 19 trials.");
  const out = await research({ ...synthesis, agree: "Fourteen studies agree [1]." });
  assert.match(out.answer, /Where the sources agree: Several studies agree \[1\]/);
  assert.match(out.answer, /Sources cited: 1\./);
});
