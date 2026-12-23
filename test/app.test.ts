import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import type { Data } from "../src/shift.ts";

const data: Data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const headlines = async (ticker: string) => (ticker === "COL" ? [{ date: "2026-12-23", headline: "1H27 Supermarkets Trading and Guidance" }] : []);
const app = createApp(data, headlines, () => new Date("2026-12-23T10:00:00Z"));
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
  assert.equal(out.live_announcements.items.length, 1);
});

test("as_of hides later information, including who the competitors turned out to be", async () => {
  const out = await ask("/shift", { business: "Woolworths", as_of: "2026-12-16" });
  const text = JSON.stringify(out);
  assert.ok(!text.includes("$360 million") && !text.includes("Aldi") && !text.includes("Trading and Guidance"));
  assert.deepEqual(out.competitors.map((c: any) => c.name), ["Coles"]);
  assert.equal(out.competitors[0].gain_from_incident, "unknown");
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

test("a dead headline feed is reported, not fatal", async () => {
  const broken = createApp(data, async () => { throw new Error("503"); }, () => new Date("2026-12-23T10:00:00Z"));
  const out = (await broken("/shift", new URLSearchParams({ business: "Woolworths" }))).body as any;
  assert.deepEqual(out.live_announcements.unavailable.sort(), ["COL", "MTS", "WOW"]);
  assert.equal(out.status, "evidence");
});

test("a question about one company is answered about that company first", async () => {
  const aldi = await ask("/research", { question: "Did Aldi gain from the Woolworths cyber attack?" });
  assert.match(aldi.answer, /^Aldi: a gain is expected by Craig Woolford, MST Marquee, but no figure/);
  const nib = await ask("/research", { question: "Did nib gain customers from Medibank?" });
  assert.match(nib.answer, /^nib: gain unknown/);
  assert.deepEqual(nib.live_announcements.items, []);
});
