/**
 * The optional model synthesis of a general question: the retrieved passages go to the reader, and what comes back
 * is laid out with its quotes and citations. Null leaves the extractive answer standing.
 */
import type { Model, Passage, Reading as Reply } from "../gemini.ts";
import type { Query } from "./question.ts";
import type { Doc } from "./sources.ts";
import type { Supplied } from "./supplied.ts";
import { background, read, relevance, type Result } from "./synth.ts";
import { clip } from "./text.ts";

type Source = Passage & { cite: string };

const MOST = 10;

/** The sources that pass the rules' filters first, then the rest by how close they are: the reader judges relevance. */
export function passagesFrom(docs: Doc[], q: Query, year: number): Source[] {
  const rest = docs.filter((d) => d.abstract.length >= 80).sort((a, b) => relevance(b, q) - relevance(a, q));
  const pages = background(docs, q, 3).map((r) => r.doc);
  const studies = read(docs, q, year).map((r) => r.doc);
  const ordered = [...studies.slice(0, MOST - pages.length), ...pages, ...studies.slice(MOST - pages.length), ...rest];
  const seen = new Set<string>();
  const out: Source[] = [];
  for (const d of ordered) {
    const keys = [d.url, d.title.toLowerCase()];
    if (out.length >= MOST) break;
    if (keys.some((k) => seen.has(k))) continue;
    keys.forEach((k) => seen.add(k));
    const about = [d.via === "Wikipedia" ? "reference page" : d.types.join(", "), d.year, d.venue].filter(Boolean).join(", ");
    const conclusion = d.conclusion ? `Conclusion: ${clip(d.conclusion, 800)}\n` : "";
    out.push({
      url: d.url,
      title: d.title,
      text: `${about}\n${conclusion}${clip(d.abstract, 2200)}`,
      cite: `${[d.author && `${d.author} et al.`, `${clip(d.title, 110)}.`, [d.venue && clip(d.venue, 50), d.year].filter(Boolean).join(" ")].filter(Boolean).join(" ")} ${d.url}`,
    });
  }
  return out;
}

export const suppliedPassages = ({ items }: Supplied): Source[] =>
  items.map((text, i) => ({ url: `supplied item ${i + 1}`, title: `Supplied item ${i + 1}`, text, cite: `supplied item ${i + 1}` }));

const INSTRUCTION =
  "Write a short synthesis of what the passages say about the question, using only those that are about it. " +
  "answer: the overall reading in one to three sentences, answering the question directly. agree: where they agree, or " +
  "that only one addresses it. differ: where they differ, or what they leave open. strength: how strong the evidence is, " +
  "from the kind and number of sources. brief: the overall reading in at most 80 characters. Cite passages as [n] in " +
  "answer, agree and differ, and quote at least one exact sentence from each passage you rely on. Never say how many sources, studies or " +
  "passages there are or how many agree; the citations show that. Set settled to false if the passages do not address the question; if they address it but " +
  "disagree, settled is true and say so.";

const dropped = (why: string): null => (console.warn(`gemini: reply dropped, ${why}`), null);

const STRENGTH: Record<string, number> = { strong: 0.75, moderate: 0.6, limited: 0.45, weak: 0.3 };
const FIELDS = { agree: { type: "string" }, differ: { type: "string" }, strength: { type: "string", enum: Object.keys(STRENGTH) }, brief: { type: "string" } };

const COUNT = /\b(?:all |only |the )?(\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?:of\s+(?:the\s+)?(?:\d+\s+|[a-z]+teen\s+|ten\s+)?)?((?:passages|sources|studies|papers|articles|reviews|trials)(?:\s+or\s+(?:passages|sources|studies))?)\b/gi;

/** A count of the sources that the model made up is taken out; one a passage states ("a review of 19 trials") stays. */
export function uncounted(text: string, sources: { text: string }[]): string {
  const stated = sources.map((s) => s.text.toLowerCase().replace(/\s+/g, " ")).join(" ");
  return text
    .replace(COUNT, (all, n: string, noun: string) => (stated.includes(`${n} ${noun}`.toLowerCase()) ? all : `several ${/passage|or/i.test(noun) ? "sources" : noun}`))
    .replace(/^several/, "Several")
    .replace(/([.!?]\s+)several/g, "$1Several");
}

function layout(reply: Reply, sources: Source[], unreached: string[]): Result | null {
  // "passage 3" is a citation written out
  const said = [reply.answer, String(reply.agree ?? ""), String(reply.differ ?? "")].map((s) =>
    uncounted(s.replace(/\b(?:passages?|sources?)\s+(\d{1,2}(?:(?:\s*,\s*|\s+and\s+)\d{1,2})*)\b/gi, (_, list: string) => `[${list.replace(/\s+and\s+/g, ", ")}]`), sources),
  );
  const marks = said.flatMap((s) => [...s.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((m) => m[1]!.split(",").map(Number)));
  // a citation of a passage that was not given is an invented source
  if (marks.some((n) => !sources[n - 1])) return dropped("a citation of a passage that was not given");
  const order = [...new Set([...marks, ...reply.quotes.map((q) => q.passage)])];
  const at = (n: number) => order.indexOf(n) + 1;
  const [answer, agree, differ] = said.map((s) => s.replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, (_, list: string) => list.split(",").map((n) => `[${at(Number(n))}]`).join("")).trim());
  const strength = String(reply.strength);
  if (!(strength in STRENGTH)) return dropped("an unknown strength");
  const parts = [
    answer,
    agree && `Where the sources agree: ${agree}`,
    differ && `Where they differ: ${differ}`,
    `Strength of evidence: ${strength}. Sources cited: ${order.length}.`,
    `Quoted from the sources: ${[...reply.quotes].sort((a, b) => at(a.passage) - at(b.passage)).map((q) => `[${at(q.passage)}] "${q.quote.replace(/"/g, "'")}"`).join(" ")}`,
    `A language model wrote this reading from the sources listed; the quotations were checked against their text.${unreached.length ? ` Not reached this time: ${unreached.join(", ")}.` : ""}`,
    `Sources: ${order.map((n, i) => `[${i + 1}] ${sources[n - 1]!.cite}`).join(" ")}`,
  ];
  return {
    answer: parts.filter(Boolean).join("\n\n"),
    brief: clip(uncounted(String(reply.brief || answer), sources).replace(/\s*\[\d+\]/g, ""), 80),
    sources: order.map((n) => sources[n - 1]!.url),
    confidence: STRENGTH[strength]!,
    status: "synthesised",
    reason: `read by a language model from ${sources.length} retrieved passage(s); quotes checked`,
  };
}

export async function modelSynthesis(model: Model, question: string, sources: Source[], unreached: string[], deadline: number): Promise<Result | null> {
  const passages = sources.map(({ url, title, text }) => ({ url, title, text }));
  const reply = await model({ instruction: INSTRUCTION, question, passages, fields: FIELDS, deadline }).catch(() => null);
  return reply?.settled ? layout(reply, sources, unreached) : null;
}
