import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApp, withBody } from "../src/app.ts";
import type { Data } from "../src/shift.ts";

const data: Data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const app = createApp(data, () => new Date("2026-12-23T10:00:00Z"));
const ask = async (path: string, q: Record<string, string>) => (await app(path, new URLSearchParams(q))).body as any;

test("every record is complete and every competitor is named by a real record", () => {
  for (const i of data.incidents) {
    const ids = new Set(i.evidence.map((e) => e.id));
    assert.equal(ids.size, i.evidence.length);
    for (const e of i.evidence) assert.ok(e.url.startsWith("https://") && e.quote && /^\d{4}-\d{2}-\d{2}$/.test(e.published), e.id);
    for (const c of i.competitors) assert.ok(c.named_by.every((id) => ids.has(id)), c.name);
    for (const e of i.evidence) if (e.basis === "estimated") assert.ok(e.estimated_by, e.id);
  }
});

test("keeps confirmed and estimated apart", async () => {
  const out = await ask("/shift", { business: "Woolworths", incident_date: "2026-12-08" });
  assert.ok(out.confirmed.some((e: any) => e.id === "wow-180"));
  assert.ok(out.estimated.some((e: any) => e.id === "coles-360"));
  assert.ok(!out.confirmed.some((e: any) => e.id === "coles-360"));
  assert.equal(out.competitors.find((c: any) => c.name === "Coles").gain_from_incident, "estimated");
  assert.equal(out.competitors.find((c: any) => c.name === "Aldi").gain_from_incident, "estimated");
  assert.equal(out.competitors.find((c: any) => c.name === "Aldi").figure, "unknown");
});

test("as_of hides later information, including who the competitors turned out to be", async () => {
  const out = await ask("/shift", { business: "Woolworths", as_of: "2026-12-16" });
  const text = JSON.stringify(out);
  assert.ok(!text.includes("$360 million") && !text.includes("Aldi"));
  assert.deepEqual(out.competitors.map((c: any) => c.name), ["Coles", "Drakes", "Independent greengrocers"]);
  assert.equal(out.competitors[0].gain_from_incident, "unknown");
  assert.equal(out.competitors[1].figure, "drakes-uptick");
  assert.equal(out.competitors[2].gain_from_incident, "reported");
  assert.equal(out.competitors[2].figure, "unknown");
  assert.match(out.answer, /\$180 million/);
  const before = await ask("/shift", { business: "Woolworths", as_of: "2026-12-01" });
  assert.equal(before.status, "unknown");
  assert.equal(before.source_count, 0);
});

test("a competitor's growth is not called a gain unless its source says so", async () => {
  const out = await ask("/shift", { business: "Medibank" });
  const nib = out.competitors.find((c: any) => c.name === "nib");
  assert.equal(nib.gain_from_incident, "unknown");
  assert.doesNotMatch(out.answer, /4\.2%/);
  assert.match(out.answer, /nib: gain unknown/);
  assert.ok(out.confirmed.some((e: any) => e.id === "nib-growth" && !e.linked_to_incident));
});

test("an uncovered business or date is unknown, not guessed", async () => {
  const out = await ask("/shift", { business: "Telstra" });
  assert.equal(out.status, "unknown");
  assert.equal(out.confidence, 0);
  assert.equal((await ask("/shift", { business: "Woolworths", incident_date: "2025-03-01" })).status, "unknown");
});

test("reads a free question and its as-of date", async () => {
  const out = await ask("/research", { question: "Where did spending go after the Woolworths cyber attack, as of 2026-12-16?" });
  assert.equal(out.business, "Woolworths");
  assert.equal(out.as_of, "2026-12-16");
  assert.equal((await app("/research", new URLSearchParams())).status, 400);
  assert.equal((await app("/shift", new URLSearchParams({ business: "Coles", as_of: "soon" }))).status, 400);
});

test("a question about one company is answered about that company first", async () => {
  const aldi = await ask("/research", { question: "Did Aldi gain from the Woolworths cyber attack?" });
  assert.match(aldi.answer, /^Aldi: a gain is expected by Craig Woolford, MST Marquee, but no figure/);
  const nib = await ask("/research", { question: "Did nib gain customers from Medibank?" });
  assert.match(nib.answer, /^nib: gain unknown/);
});

const after = (name: string) => `Where did customer spending go after the ${name} cyber incident?`;

test("the four cases with no spending figure say so and name no one who gained", async () => {
  for (const [name, id] of [["Yotpo", "yotpo-2026-12"], ["Bunnings", "bunnings-2026-12"], ["NAB", "nab-2026-12"], ["National Australia Bank", "nab-2026-12"], ["Australia Post", "auspost-2026-12"], ["DP World Australia", "dpworld-2023-11"], ["Department of Home Affairs", "home-affairs-2026-12"]]) {
    const out = await ask("/research", { question: after(name!) });
    assert.equal(out.incident.id, id, name);
    assert.match(out.answer, /^Where customer spending went after .* is unknown/, name);
    assert.match(out.answer, /What is published: /);
    assert.deepEqual(out.competitors, []);
    assert.equal(out.confidence, 0);
  }
  assert.equal((await ask("/shift", { business: "nab" })).incident.id, "nab-2026-12");
  assert.equal((await ask("/shift", { business: "Australia Post", incident_date: "2026-12-08" })).incident.id, "auspost-2026-12");
});

test("a shop in the Yotpo breach is answered from the Yotpo record, and said to be one", async () => {
  for (const shop of ["Kmart", "kmart.com.au", "David Jones", "IKEA", "Rip Curl", "Bonds"]) {
    const out = await ask("/research", { question: after(shop) });
    assert.equal(out.incident.id, "yotpo-2026-12", shop);
    assert.ok(out.answer.startsWith(`${shop.replace(".com.au", "")} is reported as one of the businesses`), out.answer);
  }
});

test("incidents are not mixed up", async () => {
  const id = async (question: string) => (await ask("/research", { question })).incident?.id;
  assert.equal(await id("Did Bunnings gain from the Woolworths cyber attack?"), "woolworths-2026-12");
  assert.equal(await id("Did Bunnings gain customers when Woolworths went down?"), "woolworths-2026-12");
  assert.equal(await id("Did Woolworths gain customers from the NAB outage?"), "nab-2026-12");
  assert.equal(await id("Did Kmart gain sales from the Woolworths cyber attack?"), "woolworths-2026-12");
  assert.equal(await id("Did Coles nab Woolworths shoppers after the cyber attack?"), "woolworths-2026-12");
});

test("unknown companies, other companies and other years are not given these records", async () => {
  for (const question of [after("Optus"), after("Coles"), "Where did customers go after the 2022 Woolworths cyber attack?", "Where did Kmart's customers go after its 2023 data breach?", "Did sales of government bonds fall after the Telstra cyber incident?"]) {
    const out = await ask("/research", { question });
    assert.equal(out.confidence ?? 0, 0, question);
    assert.ok(!out.incident, question);
  }
  assert.equal((await ask("/shift", { business: "Bunnings", incident_date: "2025-06-01" })).status, "unknown");
});

test("fresh produce and poultry are said after the Woolworths figures, and a supplier's estimate is named as one", async () => {
  const out = await ask("/shift", { business: "Woolworths" });
  assert.ok(out.answer.indexOf("$180 million") < out.answer.indexOf("Fresh produce and poultry:"));
  assert.match(out.answer, /estimated by Inghams, a poultry supplier to Woolworths\)\./);
  assert.match(out.answer, /Independent greengrocers: more customers reported, no figure\./);
  assert.doesNotMatch((await ask("/shift", { business: "Medibank" })).answer, /Fresh produce/);
});

test("only the business and its recorded competitors carry confirmed or estimated spending records", () => {
  // a supplier's own earnings hit is a statement: readers count these two groups as money lost or gained
  for (const i of data.incidents) {
    const known = [i.business, ...i.competitors.map((c) => c.name)];
    for (const e of i.evidence.filter((e) => e.phase === "after" && e.linked_to_incident && e.basis !== "statement"))
      assert.ok(known.includes(e.company), `${i.id} ${e.id}: ${e.company}`);
  }
});

test("each figure carries its own label, and the answer does not open as if all were confirmed", async () => {
  const { answer } = await ask("/shift", { business: "Woolworths" });
  assert.match(answer, /^Published figures: 2 confirmed, 4 estimated\. Woolworths: "[^"]*\$180 million[^"]*" \([^)]*; confirmed by the company\)\./);
  assert.match(answer, /Coles: "[^"]*\$360 million[^"]*" \([^)]*; estimated by Coles itself\)\./);
});

test("the figure of the company asked about is quoted once, with its label, and still counted", async () => {
  const { answer } = await ask("/shift", { question: "How did Coles' sales change during the December 2026 Woolworths cyber attack?", business: "Woolworths" });
  assert.match(answer, /^Coles: gain estimated\. "[^"]*\$360 million[^"]*" \([^)]*; estimated by Coles itself\)\. Published figures, including this one: 2 confirmed, 4 estimated\. Woolworths: /);
  assert.equal(answer.split("$360 million").length, 2);
});

test("a JSON body is read like query parameters", () => {
  const read = (raw: string, q = "") => withBody(new URLSearchParams(q), raw);
  assert.equal(read('{"question":"a & b?","as_of":"2026-12-20"}')?.get("question"), "a & b?");
  assert.equal(read('{"question":"body"}', "question=query")?.get("question"), "query");
  assert.equal(read("", "question=q")?.get("question"), "q");
  for (const bad of ["{", "[1]", '"text"', "null"]) assert.equal(read(bad), null);
});

test("Coles' own notice is linked from the day it was published", async () => {
  const notices = async (as_of: string) => (await ask("/shift", { business: "Woolworths", as_of })).official_notices.filter((n: any) => n.company === "Coles");
  assert.equal((await notices("2026-12-22")).length, 0);
  assert.deepEqual((await notices("2026-12-23")).map((n: any) => n.title), ["1H27 Supermarkets Trading and Guidance Update"]);
});

test("the company's own notices are linked by title, only up to the date asked about", async () => {
  const now = await ask("/shift", { business: "Woolworths", as_of: "2026-12-20" });
  assert.deepEqual(now.official_notices.map((n: any) => n.published), ["2026-12-04", "2026-12-08", "2026-12-14", "2026-12-16"]);
  assert.equal((await ask("/shift", { business: "Woolworths", as_of: "2026-12-15" })).official_notices.length, 3);
  assert.equal((await ask("/shift", { business: "Medibank" })).official_notices, undefined);
});
