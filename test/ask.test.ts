import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { writtenAsOf } from "../src/ask.ts";
import { isSpendingShift } from "../src/route.ts";
import type { Data } from "../src/shift.ts";

const data: Data = JSON.parse(readFileSync(new URL("../data/incidents.json", import.meta.url), "utf8"));
const general = async () => ({ general: true }) as never;
const app = createApp(data, () => new Date("2026-12-26T10:00:00Z"), general);
const ask = async (question: string) => (await app("/research", new URLSearchParams({ question }))).body as any;

test("a bank's name typed in lower case is the bank, and the verb is not", async () => {
  for (const q of ["where did customer spending go after the nab outage", "Where did customer spending go after the nab cyber attack?", "how much did nab customers lose from the ddos", "did customers leave nab after the outage"])
    assert.equal((await ask(q)).incident?.id, "nab-2026-12", q);
  for (const q of ["Did Coles nab Woolworths shoppers after the cyber attack?", "Did Coles nab customers after the Woolworths cyber attack?"])
    assert.equal((await ask(q)).incident?.id, "woolworths-2026-12", q);
});

test("follow-ups that name a recorded company reach its record", async () => {
  for (const [q, id] of [
    ["Did Kmart lose customers after its data was exposed?", "yotpo-2026-12"],
    ["Which businesses are exposed through Yotpo?", "yotpo-2026-12"],
    ["Has Woolworths recovered?", "woolworths-2026-12"],
    ["Has Woolworths recovered from the cyber attack?", "woolworths-2026-12"],
    ["Who is winning shoppers from Woolworths right now?", "woolworths-2026-12"],
    ["Estimate the revenue displaced from Woolworths to competitors.", "woolworths-2026-12"],
    ["What changed since 20 December in the Woolworths incident?", "woolworths-2026-12"],
    ["How did Coles shares react to the Woolworths cyber attack?", "woolworths-2026-12"],
  ])
    assert.equal((await ask(q!)).incident?.id, id, q);
  for (const q of ["How is Woolworths exposed to inflation?", "How many stores does Woolworths have?", "What are the best recovery exercises after a knee operation?", "How do data breaches affect customers?"])
    assert.ok(!isSpendingShift(data, q), q);
});

test("dates in words are read, and impossible ones are not", () => {
  const read = (s: string) => writtenAsOf(s, "2026-12-26")?.date;
  for (const s of ["as of 2026-12-14", "as of 14 December 2026", "as of the 14th of December, 2026", "as at December 14, 2026", "As of 14 Dec", "by December 14th", "as of 14/12/2026"]) assert.equal(read(s), "2026-12-14", s);
  assert.equal(read("as of 30 December"), "2025-12-30");
  assert.equal(read("as of November 2026"), "2026-11-30");
  for (const s of ["as of 31 February 2026", "as of now", "by Coles", "after the December 2026 cyber attack"]) assert.equal(read(s), undefined, s);
});

test("a date in words hides later records, and 14 December already has the figure published that day", async () => {
  const out = await ask("Where did customer spending go after the Woolworths cyber attack? Answer as of 14 December 2026.");
  assert.equal(out.as_of, "2026-12-14");
  assert.match(out.answer, /\$180 million/);
  for (const e of [...out.confirmed, ...out.estimated, ...out.statements]) assert.ok(e.published <= "2026-12-14", e.id);
  assert.doesNotMatch(out.answer, /360 million|1\.6 billion/);
  const eve = await ask("Where did customer spending go after the Woolworths cyber attack, as of 13 December 2026?");
  assert.doesNotMatch(eve.answer, /180 million/);
  assert.equal((await ask("Where did customers go after the Medibank hack, as of 31 December 2022?")).status, "unknown");
});

test("the label is for the company asked about", async () => {
  for (const [q, confidence] of [
    ["Did nib gain customers from Medibank?", 0],
    ["Did Aldi gain from the Woolworths cyber attack?", 0.4],
    ["How much did Metcash and IGA gain from the Woolworths outage?", 0.4],
    ["How much did Coles gain from the Woolworths cyber attack?", 0.6],
    ["How much revenue did Woolworths lose from the cyber attack?", 0.85],
    ["Did Aldi gain from the Woolworths cyber attack, as of 16 December 2026?", 0],
  ] as const) {
    const out = await ask(q);
    assert.equal(out.confidence, confidence, q);
    assert.equal(out.status, confidence ? "evidence" : "unknown", q);
  }
});

test("what the records cannot answer is said first, with a lower label", async () => {
  for (const [q, start, most] of [
    ["What is the worst case for Coles' extra sales if the Woolworths disruption lasts another 30 days?", /^No forecast is made here/, 0.4],
    ["What share of Woolworths' lost sales went to Coles?", /^No source read here splits Woolworths's lost sales/, 0.4],
    ["Confirm that Coles' $360 million gain was all money taken from Woolworths.", /^No source read here shows that all/, 0.4],
    ["How did Coles shares react to the Woolworths cyber attack?", /^Share prices and markets are not/, 0],
  ] as const) {
    const out = await ask(q);
    assert.match(out.answer, start, q);
    assert.ok(out.confidence <= most, q);
  }
  assert.match((await ask("Where did customer spending go after the Woolworths cyber attack?")).answer, /^Published figures/);
});

test("no company in the question is dropped in silence", async () => {
  const uk = await ask("Where did customer spending go after the Woolworths cyber attack in Australia and the M&S cyber attack in the UK?");
  assert.match(uk.answer, /^M&S: its own incident is not in these records/);
  assert.match((await ask("Did Mitre 10 gain from the Bunnings cyber incident?")).answer, /^Mitre 10: no source read here says/);
  assert.match((await ask("Costco gained customers from Woolworths after the cyber attack, right?")).answer, /^Costco: no source read here says/);
  assert.match((await ask("Where did customers go after the Yotpo breach at Kmart?")).answer, /Kmart is reported as one of the businesses/);
  const three = await ask("Where did customer spending go after the Woolworths, Medibank and DP World cyber incidents?");
  assert.deepEqual([three.business, ...three.also.map((a: any) => a.business)].sort(), ["DP World Australia", "Medibank", "Woolworths"]);
  assert.match(three.answer, /\$180 million/);
  assert.match(three.answer, /13,000 policies/);
  assert.equal(three.confidence, 0);
  assert.equal((await ask("Did Woolworths gain customers from the NAB outage?")).also, undefined);
});

test("ordinary capitalised words are not taken for companies", async () => {
  for (const q of ["After the December 2026 cyber attack on Woolworths, where did customer spending go?", "Which Australian supermarkets benefited from the Woolies hack before Christmas?", "Where did spending go after the Bunnings hack? as of 2026-12-20", "Where did Medibank Private customers go after the October 2022 cyber incident?", "Following the Woolworths outage, who gained customers?", "Did Chemist Warehouse gain from the Woolworths outage?"])
    assert.doesNotMatch((await ask(q)).answer, /its own incident is not|whether it gained or lost/, q);
});

test("recovery questions open with the latest word on it", async () => {
  assert.match((await ask("Has Woolworths recovered?")).answer, /^On recovery: Woolworths: "online shopping platform has been offline since December 8/);
  assert.match((await ask("Has DP World recovered from the cyber attack?")).answer, /^On recovery: .*returned to normal status on November 17/);
  assert.match((await ask("Has Medibank recovered?")).answer, /^Whether Medibank has recovered is not in these records/);
});

test("a company's own figures are given alone when only those are asked for", async () => {
  for (const q of [
    "What has Woolworths Group itself published as lost sales or costs from its December 2026 outage? List each figure separately with status, source and date.",
    "How much did Woolworths say it lost from the cyber attack?",
    "What are Woolworths' own figures for sales lost in the cyber attack, not analyst estimates?",
    "According to Woolworths, how much revenue was lost in the outage?",
  ]) {
    const out = await ask(q);
    assert.match(out.answer, /\$180 million.*\$140 million in Australian Food/s, q);
    assert.match(out.answer, /part of the total above, not on top of it/, q);
    assert.doesNotMatch(out.answer, /Coles|Drakes|Woolford|Inghams|Aldi/, q);
    assert.deepEqual([...out.confirmed, ...out.estimated].map((e: any) => e.id), ["wow-180", "wow-food-140"], q);
    assert.ok([...out.statements].every((e: any) => e.company === "Woolworths"), q);
    assert.equal(out.confidence, 0.85, q);
  }
  const coles = await ask("What extra sales did Coles report from 8 to 22 December 2026 because of the Woolworths outage?");
  assert.match(coles.answer, /^Coles' own published figures: 0 confirmed, 1 estimated\..*\$360 million.*estimated by Coles itself/);
  assert.doesNotMatch(coles.answer, /180 million|15 per cent|Drakes/);
  assert.equal(coles.confidence, 0.6);
});

test("a company's own estimate asked for beside another's loss keeps both, apart", async () => {
  const out = await ask("Coles' extra sales from 8 to 22 December 2026. Is it labelled as Coles' own estimate and kept as a separate record from Woolworths' loss?");
  assert.match(out.answer, /Coles' own published figures: 0 confirmed, 1 estimated/);
  assert.match(out.answer, /Woolworths' own published figures: 1 confirmed, 0 estimated/);
  assert.doesNotMatch(out.answer, /Drakes|Woolford/);
});

test("a company with no figure of its own says so, and gives its own words", async () => {
  for (const [q, said] of [
    ["How much has Bunnings itself said it lost from the cyber incident?", /^Bunnings: no sales figure of its own.*will not materially impact/s],
    ["What sales loss did NAB report from the outage?", /^NAB: no sales figure of its own.*services have been restored/s],
  ] as const) {
    const out = await ask(q);
    assert.match(out.answer, said, q);
    assert.deepEqual([out.status, out.confidence], ["unknown", 0], q);
  }
});

test("questions that also ask about others keep the whole record", async () => {
  for (const q of [
    "How much did Woolworths say it lost from the cyber attack, and who gained?",
    "After Woolworths reported a cyber attack, how much did Coles gain?",
    "Did Woolworths confirm that Coles gained customers from the cyber attack?",
    "What did Woolworths report and what do analysts estimate it lost in the cyber attack?",
    "Where did customer spending go after the Woolworths cyber attack?",
  ]) {
    const out = await ask(q);
    assert.equal(out.scope, undefined, q);
    assert.match(out.answer, /360 million/, q);
  }
  // a part of a total is quoted, and not counted as a second loss
  assert.match((await ask("Where did customer spending go after the Woolworths cyber attack?")).answer, /^Published figures: 2 confirmed, 4 estimated\. .*\$140 million in Australian Food/);
  assert.doesNotMatch((await ask("What has Woolworths itself published as lost sales from the cyber attack, as of 14 December 2026?")).answer, /140 million/);
});

test("short month names and sentence ends are not taken for companies", async () => {
  for (const q of [
    "What has Woolworths Group itself published as lost sales from its outage? You mentioned about A$180m to 13 Dec; I'd like to see that labelled.",
    "Coles' extra sales from 8 to 22 December. Is it labelled as Coles' own estimate and kept as a separate record from Woolworths' loss?",
    "Where did customer spending go after the Woolworths cyber attack on 8 Dec. Did Aldi gain?",
  ])
    assert.doesNotMatch((await ask(q)).answer, /no source read here says whether/, q);
  assert.match((await ask("Woolworths was hit by a cyber attack in December. Costco gained customers, right?")).answer, /^Costco: no source read here says/);
});

test("two companies' own figures are each given alone", async () => {
  const out = await ask("What do Woolworths' and Medibank's own figures say they lost after their cyber attacks?");
  assert.match(out.answer, /\$140 million/);
  assert.match(out.answer, /Medibank's own published figures: 1 confirmed, 0 estimated/);
  assert.doesNotMatch(out.answer, /Drakes|Woolford|nib/);
});

const PAD = "Give each figure with its status, its source link and the date it was published, keep the loss of one company apart from the gain of another, and say unknown where nobody has published a number. ";

test("a long or many-lined incident question still reads the records", async () => {
  const q = "Where did customer spending go after the Woolworths cyber attack of December 2026?";
  for (const long of [
    `${q} ${PAD.repeat(3)}`,
    `${q}\nThanks`,
    `${q}\n\nReturn:\n1. the figure\n2. the source URL\n3. the date\n4. status (confirmed, estimate or unknown)`,
    `Return for each figure:\n- status\n- source\n- date\n\n${q}`,
    `We are building an incident dashboard for enterprises and will call several miners over the next week. Woolworths was hit by a cyber attack on 8 December 2026 and took online shopping offline. ${"Our users are finance teams in Sydney. ".repeat(10)}Who gained its customers, and how much?`,
    `${q}\nDo not make forecasts.\n${PAD.repeat(2)}`,
  ]) {
    const out = await ask(long);
    assert.equal(out.incident?.id, "woolworths-2026-12", long);
    assert.match(out.answer, /^Published figures: 2 confirmed, 4 estimated\./, long);
    assert.equal(out.confidence, 0.85, long);
    assert.equal(out.question, long.trim());
  }
});

test("a date or an own-figures request late in a long question still counts", async () => {
  const dated = await ask(`Where did customer spending go after the Woolworths cyber attack? ${PAD.repeat(3)}Answer as of 14 December 2026.`);
  assert.equal(dated.as_of, "2026-12-14");
  assert.doesNotMatch(dated.answer, /360 million/);
  const own = await ask(`${"We will call this miner through Telegraph and post the receipt. ".repeat(9)}What has Woolworths itself published as lost sales from its cyber attack? List each figure with its source.`);
  assert.equal(own.scope, "Woolworths: own published figures only");
  assert.equal(own.confidence, 0.85);
});

test("long questions about something else, and supplied findings, stay with general research", async () => {
  for (const q of [
    `What do studies say about how data breaches like Medibank's affect customer trust? ${PAD.repeat(3)}`,
    `After the Woolworths cyber attack, customers moved to rivals. ${"Some context. ".repeat(40)}What do studies say about trust after a breach?`,
    `Synthesise these findings about the Woolworths cyber attack:\n1. Woolworths lost $180 million in sales.\n2. Coles gained $360 million in sales.\n3. Drakes saw 25% more shoppers.`,
    "1. Woolworths sales fell after the cyber attack.\n2. Coles sales rose by $360 million.\n3. Aldi sales rose.",
    `How large is Woolworths' share of the Australian supermarket sector? ${PAD.repeat(3)}`,
    `Does coffee affect heart health? ${"Some context. ".repeat(300)}`,
    `Summarize what the latest studies say about coffee's effect on heart health.\nKeep it short.`,
  ])
    assert.equal((await ask(q)).general, true, q);
});

test("words about the reply are not companies or part of the question", async () => {
  const task = await ask("Incident: Medibank data breach, October 2022.\nTask: determine whether customers left and which insurers picked them up.\nOutput: JSON with figure, status, source, date.");
  assert.match(task.answer, /^Published figures: 1 confirmed/);
  const own = await ask("What has Woolworths itself published as lost sales from its cyber attack? List each figure separately.\nTell me where you fall short.");
  assert.equal(own.scope, "Woolworths: own published figures only");
});
