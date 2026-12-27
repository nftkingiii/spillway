import type { Result } from "./synth.ts";
import { clip, contentWords, sentences, stem } from "./text.ts";

/** A question that brings its own material: the ask, and the lines to synthesise. */
export interface Supplied {
  ask: string;
  items: string[];
}

const MARKER = /^\s*(?:[-*\u2022]|\(?\d{1,2}[.)]|\[\d{1,2}\]|(?:source|study|finding|line|item|report|paper|trial)\s+[A-Z0-9]{1,3}\s*[:.)-])\s*/i;
const ASKS = /\b(synthesi[sz]e|summari[sz]e|combine|reconcile|compare|consolidate|integrate|analy[sz]e|review|what (do|can)|given|based on|using|from)\b[^\n]{0,160}\b(findings?|sources?|lines?|notes?|statements?|reports?|data|results?|text|passages?|excerpts?|observations?|following|these|below|studies|figures)\b/i;

/** A list line that says what the answer should hold ("the source and its date"), not a finding. */
const WANTED = /^(?:the|an?|each|any|all|its|their|list|give|show|state|include|return|use|keep|say|name|cite|quote|separate|label|mark|do not|don't|never|only|for each|format|figures?|status|sources?|dates?|links?|urls?|confidence|who|what|which|how|where|when|whether|if|please|answer)\b/i;

/** Whether the text brings findings of its own to combine, rather than a question with a list of what to return. */
export function bringsMaterial(question: string): boolean {
  const supplied = readSupplied(question);
  if (!supplied) return false;
  const wanted = supplied.items.filter((l) => WANTED.test(l) && !/[$€£]\s?\d|\d\s?(?:%|per ?cent|million|billion)/i.test(l)).length;
  if (wanted > supplied.items.length / 2) return false;
  return ASKS.test(supplied.ask) || !/\?|\b(where|who|what|which|how|did|does|has)\b/i.test(supplied.ask);
}

export function readSupplied(question: string): Supplied | null {
  const text = question.trim();
  let lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // numbered or lettered items run together on one line
  if (lines.length < 3) {
    const inline = text.split(/(?:^|\s)(?=(?:\(\d{1,2}\)|\[\d{1,2}\]|\d{1,2}[.)]\s+[A-Z]|(?:Source|Study|Finding|Report|Trial) [A-Z0-9]{1,3}:))/).map((l) => l.trim()).filter(Boolean);
    if (inline.length >= 3) lines = inline;
  }
  let ask = "";
  let items: string[] = [];
  const marked = lines.filter((l) => MARKER.test(l));
  // a list of further questions is not material to synthesise
  if (marked.length >= 2 && marked.filter((l) => l.endsWith("?")).length < marked.length / 2) {
    ask = lines.filter((l) => !MARKER.test(l)).join(" ");
    items = marked;
  } else if (lines.length >= 3 && (ASKS.test(lines[0]!) || lines[0]!.endsWith(":")) && !lines.slice(1).some((l) => l.endsWith("?"))) {
    ask = lines[0]!;
    items = lines.slice(1);
  } else {
    // "Synthesise these findings: first; second; third" or a quoted passage after a colon
    const flat = lines.join(" ");
    // the colon of an ask, not one inside a time or a web address
    // dated figures carry colons of their own, so the ask ends where the first of them begins
    const dated = flat.search(/[?:](?=\s*(19|20)\d\d\s*[:=])/);
    const at = dated >= 0 ? dated : flat.search(/:(?!\/\/|\d)/);
    if (at < 0 || !ASKS.test(flat.slice(0, at))) return null;
    ask = flat.slice(0, at);
    const body = flat.slice(at + 1).trim();
    items = body.split(/\s*[;|]\s+/);
    if (items.length < 2) items = sentences(body);
  }
  // one line under its ask is a heading's worth of material only when it says several things
  if (items.length === 1) items = sentences(items[0]!);
  items = items.map((l) => l.replace(MARKER, "").replace(/^["']|["';]$/g, "").trim()).filter((l) => l.length > 3);
  if (items.length < 2) return null;
  return { ask: ask.trim(), items: items.slice(0, 50) };
}

const UP = /\b(increas|rose|rise[sn]?\b|rising|grew|grow|gain|improv|higher|boost|up\b|raised|faster|more\b|positive|benefit)\w*/i;
const DOWN = /\b(decreas|fell|fall|declin|drop|reduc|lower|shrank|shrink|worse|down\b|cut\b|fewer|slower|less\b|negative|harm)\w*/i;
const NONE = /\b(no (significant |clear )?(change|effect|difference|association|impact|improvement|increase|reduction)|unchanged|flat\b|stable|did not (change|differ|increase|reduce|improve|affect))\w*/i;

const directionOf = (s: string): "a rise or improvement" | "a fall or reduction" | "no change" | "both directions" | null => {
  const none = NONE.test(s);
  const rest = s.replace(new RegExp(NONE, "gi"), " ");
  const up = UP.test(rest);
  const down = DOWN.test(rest);
  return up && down ? "both directions" : up ? "a rise or improvement" : down ? "a fall or reduction" : none ? "no change" : null;
};

const number = (s: string) => Number(s.replace(/,/g, ""));
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** "2021: 40" style lines: what the series did, worked out from the figures as given. */
function series(items: string[]): string | null {
  const points = items.map((l) => l.match(/^(.{1,40}?)\s*(?::|=|\s-\s|,)\s*[$\u20ac\u00a3]?(-?\d[\d,]*(?:\.\d+)?)\s*(%|[A-Za-z]{0,12})\.?$/));
  if (points.length < 2 || points.some((p) => !p)) return null;
  const ps = points.map((p) => ({ label: p![1]!.trim(), value: number(p![2]!), unit: p![3] ?? "" }));
  if (new Set(ps.map((p) => p.unit.toLowerCase())).size > 1) return null;
  const a = ps[0]!;
  const b = ps.at(-1)!;
  const u = a.unit ? (a.unit === "%" ? "%" : ` ${a.unit}`) : "";
  const change = b.value - a.value;
  const hi = ps.reduce((x, y) => (y.value > x.value ? y : x));
  const lo = ps.reduce((x, y) => (y.value < x.value ? y : x));
  const steps = ps.slice(1).map((p, i) => Math.sign(p.value - ps[i]!.value));
  const shape = steps.every((s) => s > 0) ? "rose at every step" : steps.every((s) => s < 0) ? "fell at every step" : steps.every((s) => s === 0) ? "did not change" : "did not move in one direction";
  return `From ${a.label} to ${b.label} the figure ${change === 0 ? `stayed at ${fmt(a.value)}${u}` : `${change > 0 ? "rose" : "fell"} from ${fmt(a.value)}${u} to ${fmt(b.value)}${u}, a change of ${change > 0 ? "+" : ""}${fmt(change)}${a.unit === "%" ? " percentage points" : u}${a.value && a.unit !== "%" ? ` (${change > 0 ? "+" : ""}${fmt((change / Math.abs(a.value)) * 100)}%)` : ""}`}. The series ${shape}; the highest value was ${fmt(hi.value)}${u} (${hi.label}) and the lowest ${fmt(lo.value)}${u} (${lo.label}).`;
}

export function synthesiseSupplied({ ask, items }: Supplied): Result {
  const read = items.map((text, i) => ({ text, n: i + 1, dir: directionOf(text) }));
  const groups = new Map<string, number[]>();
  for (const r of read) if (r.dir) groups.set(r.dir, [...(groups.get(r.dir) ?? []), r.n]);

  const counts = new Map<string, { word: string; in: Set<number> }>();
  for (const r of read)
    for (const w of contentWords(r.text)) {
      if (w.length < 4 || /^\d/.test(w)) continue;
      const c = counts.get(stem(w)) ?? { word: w, in: new Set<number>() };
      c.in.add(r.n);
      counts.set(stem(w), c);
    }
  const shared = [...counts.values()].filter((c) => c.in.size >= 2).sort((a, b) => b.in.size - a.in.size).slice(0, 5);
  const tag = (ns: number[]) => ns.map((n) => `[${n}]`).join("");
  const ranked = [...groups].sort((a, b) => b[1].length - a[1].length);

  const trend = series(items);
  let lead: string;
  let brief: string;
  if (trend) {
    lead = trend;
    brief = trend.split(". ")[0]!;
  } else if (ranked.length === 1 && ranked[0]![1].length >= 2) {
    lead = `${ranked[0]![1].length} of the ${items.length} supplied items point the same way, to ${ranked[0]![0]} ${tag(ranked[0]![1])}, and none reads the opposite way.`;
    brief = `Supplied items mostly agree: ${ranked[0]![0]} (${ranked[0]![1].length} of ${items.length})`;
  } else if (ranked.length > 1) {
    lead = `The supplied items do not all point the same way: ${ranked.map(([d, ns]) => `${d} in ${tag(ns)}`).join("; ")}.`;
    brief = `Supplied items differ: ${ranked.map(([d, ns]) => `${ns.length} ${d.replace(/^a /, "").split(" ")[0]}`).join(", ")}`;
  } else {
    lead = `The ${items.length} supplied items each add a point${shared.length ? `, with ${shared.slice(0, 3).map((c) => c.word).join(", ")} recurring` : ""}; taken together they read as follows.`;
    brief = `Combined reading of ${items.length} supplied items`;
  }
  const answer = [
    `Combined finding: ${lead}`,
    `The evidence, item by item: ${read.map((r) => `[${r.n}] ${clip(r.text, 260)}`).join(" ")}`,
    shared.length ? `Common ground: ${shared.map((c) => `${c.word} ${tag([...c.in])}`).join(", ")}.` : "",
    `This synthesises only the text supplied in the question${ask ? "" : " (no instruction came with it)"}; no outside source was consulted and the items were not independently checked.`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { answer, brief: clip(brief, 80), sources: items.map((_, i) => `supplied item ${i + 1}`), confidence: 0.6, status: "synthesised", reason: `synthesis of ${items.length} items supplied in the question` };
}
