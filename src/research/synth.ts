import { judge, type Verdict } from "./direction.ts";
import { matches, type Concept, type Query } from "./question.ts";
import type { Doc } from "./sources.ts";
import { clip, contentWords, sentences, stem, words } from "./text.ts";

export interface Result {
  answer: string;
  brief: string;
  sources: string[];
  confidence: number;
  status: "synthesised" | "nothing_found";
  reason: string;
}

export interface Reading {
  doc: Doc;
  kind: string;
  weight: number;
  /** the sentence quoted from this source */
  claim: string;
  verdict?: Verdict;
  score: number;
}

export function kindOf(d: Doc): { kind: string; weight: number } {
  const t = `${d.types.join(" ")} ${d.title}`.toLowerCase();
  const design = `${d.title} ${d.abstract}`.toLowerCase();
  if (d.via === "Wikipedia") return { kind: "reference work", weight: 1 };
  if (/umbrella review/.test(design)) return { kind: "umbrella review", weight: 4 };
  if (/meta-?analy/.test(t) || /\b(we|a) (performed |conducted )?meta-analys/.test(design)) return { kind: "meta-analysis", weight: 4 };
  if (/systematic (literature )?review/.test(t) || /\bsystematically (searched|reviewed)\b/.test(design)) return { kind: "systematic review", weight: 3 };
  if (d.types.includes("preprint")) return { kind: "preprint", weight: 0.5 };
  if (/randomi[sz]ed controlled trial/.test(t) || /\b(we|participants were) randomi[sz]/.test(design)) return { kind: "randomised trial", weight: 3 };
  if (/mendelian randomi[sz]ation/.test(design)) return { kind: "Mendelian randomisation study", weight: 2.2 };
  if (/\b(cohort|prospective study|longitudinal|followed up)\b/.test(design)) return { kind: "cohort study", weight: 2 };
  if (/\b(cross-sectional|case-control|survey)\b/.test(design)) return { kind: "observational study", weight: 1.3 };
  if (/\breview\b/.test(t)) return { kind: "review", weight: 1.5 };
  return { kind: "study", weight: 1 };
}

const UNWANTED = /^(correction|corrigendum|erratum|retraction|retracted|withdrawn|comment on|reply|response to|letter|editorial)\b|\b(study protocol|protocol for|a protocol|retracted article|corrigendum)\b/i;
const ANIMAL = /\b(animal models?|preclinical|rodents?|soil|crops?|livestock|poultry|mice|mouse|rats?|murine|zebrafish|drosophila|in vitro|broilers?|piglets?|cattle|canine|cell lines?)\b/i;
const GROUP = /\b(children|adolescents?|pregnan\w*|infants?|elderly|older adults|athletes|women|men|students|nurses|veterans|(patients|people|adults|individuals) with)\b/i;

const REMEDY = /\b(induced|improves?\b.*\b(during|after|following)\b|(during|after|following)\b.*\bimproves?|alleviat|attenuat|counteract|revers|mitigat|amelior|restor|rescu|protect\w* against|induced by|caused by|countermeasure)\w*/i;

/** A study of something else: a remedy for the thing asked about, or another cause's effect on it. */
function offered(title: string, q: Query): boolean {
  if (REMEDY.test(title) && !REMEDY.test(q.topic) && !/\b(treat|therap|remed|prevent|cure)\w*/i.test(q.topic)) return true;
  const other = title.match(/\b(?:effects?|impacts?|efficacy|influence) of (.{3,80}?) (?:on|in|upon|for) /i)?.[1];
  return !!other && !!q.outcome && !q.comparison && !q.subject.some((c) => matches(c, other));
}

/** How much of what was asked a source is about; 0 means it is about something else and must not be used. */
export function relevance(d: Doc, q: Query): number {
  if (!d.title || d.abstract.length < 80 || /in lieu of an abstract|^note:/i.test(d.abstract)) return 0;
  if (UNWANTED.test(d.title) || d.types.some((t) => /retract|published erratum|comment|editorial|letter|protocol|news/.test(t))) return 0;
  if (d.via !== "Wikipedia") {
    if (q.health && ANIMAL.test(d.title) && !ANIMAL.test(q.topic)) return 0;
    if (!q.topic.match(/covid|pandemic/i) && /covid|sars-cov|pandemic/i.test(d.title) && q.health && !q.subject.some((c) => /work/i.test(c.label))) return 0;
  }
  if (d.via !== "Wikipedia" && offered(d.title, q)) return 0;
  const whole = `${d.title} ${d.abstract}`;
  const inTitle = (c: Concept) => matches(c, d.title);
  if (d.via === "Wikipedia") {
    const head = `${d.title}. ${d.abstract.slice(0, 700)}`;
    const all = [...q.subject, ...(q.outcome ? [q.outcome] : [])];
    const here = all.filter((c) => matches(c, head)).length;
    const titled = all.some(inTitle) || contentWords(d.title).some((w) => contentWords(q.topic).map(stem).includes(stem(w)));
    return here && titled ? here / all.length : 0;
  }
  let score = 0;
  if (q.comparison) {
    if (!q.subject.every((c) => matches(c, whole)) || !q.subject.some(inTitle)) return 0;
    if (q.outcome && !matches(q.outcome, whole)) return 0;
    score = q.subject.filter(inTitle).length + (q.outcome && inTitle(q.outcome) ? 1.5 : 0);
  } else if (q.outcome) {
    // the study has to be about the thing asked about, and reach the outcome asked about
    if (!inTitle(q.subject[0]!) || !q.subject.every((c) => matches(c, whole)) || !matches(q.outcome, whole)) return 0;
    score = 1 + (inTitle(q.outcome) ? 1.5 : 0);
  } else {
    const found = q.subject.filter((c) => matches(c, whole)).length;
    const titled = q.subject.filter(inTitle).length;
    const need = q.subject.length <= 2 ? q.subject.length : Math.ceil(q.subject.length * 0.7);
    if (found < need || titled < Math.min(q.subject.length, q.subject.length >= 3 ? 2 : 1)) return 0;
    score = found / q.subject.length + titled / q.subject.length;
  }
  if (q.lens) {
    if (!q.lens.test(whole)) return 0;
    if (q.lens.test(d.title)) score += 1;
  }
  if (/\bschool weeks?\b|\bschool week\b/i.test(d.title) && !/school/i.test(q.topic)) return 0;
  if (/\bdeficien\w+/i.test(d.title) && /\bsupplement\w*/i.test(q.topic) && !/\bsupplement\w*/i.test(d.title)) return 0;
  // a study of giving the thing up is not a study of the thing
  if (/\b(cessation|quitting|continued|abstinence|withdrawal)\b/i.test(d.title) && !/\b(cessation|quit\w*|stop\w*|abstinence|withdrawal)\b/i.test(q.topic)) return 0;
  if (GROUP.test(d.title) && !GROUP.test(q.topic)) score -= 0.8;
  return Math.max(0.1, score);
}

const HEDGE = /\b(further|future|more|additional|larger) ([\w-]+ ){0,4}(research|studies|study|trials|work|evidence|investigations?)\b|\b(is|are) (needed|warranted|required|necessary)\b/i;
const PURPOSE = /\b(conducted to (examine|investigate|assess|test|determine)|to examine (if|whether)|(review|study) is guided|this ([\w-]+ )?(review|study) (examines|investigates|explores)|aim(s|ed)?|objectives?|purpose|this (study|review|paper|article) (investigat|examin|explor|assess|evaluat|discuss|present|provid|analy[sz]|address|summari[sz]|seek)|we (aimed|sought|investigated|examined|conducted|performed|searched|discuss|review|explore))\b/i;
const METHOD = /\b(databases?|were searched|pubmed|embase|inclusion criteria|were included|were extracted|random-effects model|registered)\b/i;
const CUE = /\b(in conclusion|conclusions?|overall|our (findings|results|analysis)|these (findings|results|data)|the (findings|results|evidence) (suggest|show|indicat)|we (conclude|found|find|show)|this (study|review|meta-analysis) (shows|found|suggests|indicates)|evidence (suggests|indicates|shows)|taken together)\b/i;
/** What others had found before is context, not this source's finding. */
const PRIOR = /\b(previous|prior|earlier|existing) (randomi[sz]ed [\w ]+|stud(y|ies)|research|reviews?|trials?|meta-analys[ei]s)\b|^keywords?\b/i;
const EMPTY = /\b(are|is) (discussed|presented|reviewed|described|summari[sz]ed|outlined|highlighted)\b|\bimplications? (of|for) [\w ]+(are|is) /i;

/** The one sentence of an abstract that best states its finding on what was asked. */
export function claimOf(d: Doc, q: Query): { claim: string; score: number; verdict?: Verdict } | null {
  const own = d.conclusion ? sentences(d.conclusion) : [];
  const all = sentences(d.abstract);
  const pool = own.length ? own : all;
  let best: { claim: string; score: number; verdict?: Verdict } | null = null;
  pool.forEach((s, i) => {
    if (s.length < 40 || s.length > 600 || /\?$/.test(s)) return;
    const subject = q.subject.filter((c) => matches(c, s)).length;
    const outcome = q.outcome ? matches(q.outcome, s) : false;
    if (!subject && !outcome) return;
    // a conclusion about some other outcome is not used, whatever the rest of the abstract mentions
    if (q.outcome && !outcome && !matches(q.outcome, d.title)) return;
    // a sentence about something else's effect on the outcome is not read for direction
    const refers = subject > 0 || /\b(it|its|consumption|intake|supplementation|intervention|treatment|programme?|polic(y|ies)|these|this)\b/i.test(s);
    const verdict = refers && !PRIOR.test(s) ? judge(s, q, subject > 0 && !!q.outcome && matches(q.outcome, d.title)) : undefined;
    let score = Math.min(subject, 2) * 2 + (outcome ? 3 : 0) + (verdict ? 2 : 0) + (own.length ? 3 : 0);
    if (CUE.test(s)) score += 3;
    if (q.lens?.test(s)) score += 3;
    if (!own.length) score += (i / pool.length) * 2;
    if (HEDGE.test(s)) score -= 4;
    if (PURPOSE.test(s)) score -= 7;
    if (METHOD.test(s)) score -= 5;
    if (EMPTY.test(s)) score -= 5;
    if (PRIOR.test(s)) score -= 4;
    if (/^keywords?\b/i.test(s)) return;
    if (!best || score > best.score) best = { claim: s, score, verdict };
  });
  const chosen = best as { claim: string; score: number; verdict?: Verdict } | null;
  return chosen && chosen.score > 0 ? chosen : null;
}

export function read(docs: Doc[], q: Query, year: number): Reading[] {
  const seen = new Set<string>();
  const out: Reading[] = [];
  for (const d of docs) {
    if (d.via === "Wikipedia") continue;
    const keys = [d.doi, words(d.title).join(" ")].filter((k): k is string => !!k);
    if (keys.some((k) => seen.has(k))) continue;
    const fit = relevance(d, q);
    if (!fit) continue;
    const claim = claimOf(d, q);
    if (!claim) continue;
    keys.forEach((k) => seen.add(k));
    const { kind, weight } = kindOf(d);
    const age = d.year ? Math.max(0, year - d.year) : 10;
    const score = fit * 4 + weight * 1.3 + Math.min(claim.score, 10) * 0.35 + Math.log10(1 + d.cited) - Math.min(age, 20) * (q.latest ? 0.35 : 0.1) - (kind === "preprint" ? 2.5 : 0);
    out.push({ doc: d, kind, weight, claim: claim.claim, verdict: claim.verdict, score });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Sentences of reference pages that answer the question, best first. */
export function background(docs: Doc[], q: Query, max: number): Reading[] {
  const terms = [...new Set(contentWords(q.topic).map(stem))];
  const concepts = [...q.subject, ...(q.outcome ? [q.outcome] : [])];
  const want: RegExp | null = q.why ? /\b(because|due to|caus\w+|led to|result\w* (in|from)|factors?|contribut\w+|owing to|attribut\w+)\b/i : /^when\b/i.test(q.topic) ? /\b(1\d{3}|20\d{2}|BC|AD|century)\b/ : null;
  const out: Reading[] = [];
  // nor is a namesake: "Silk Road (marketplace)" is not about the road
  const namesake = (title: string) => {
    const tag = title.match(/\(([^)]+)\)$/)?.[1];
    return !!tag && !contentWords(tag).some((w) => q.topic.toLowerCase().includes(w));
  };
  // a novel or a film that shares the words is not an account of the thing
  const fiction = /^[^.]{0,200}\b(is|was) an? [^.]{0,80}\b(book|novel|film|album|song|video game|television series|TV series|band|comic)\b/i;
  const pages = docs.filter((d) => d.via === "Wikipedia" && relevance(d, q) > 0 && !namesake(d.title) && (!fiction.test(d.abstract) || /\b(book|novel|film|album|song|game|series|band|comic)\b/i.test(q.topic)));
  pages.forEach((d, page) => {
    if (page > 0 && relevance(d, q) < 0.5) return;
    sentences(d.abstract).forEach((s, i) => {
      if (s.length < 40 || s.length > 450 || /[=\\{}]|\?$/.test(s)) return;
      // one writer's opinion is not what the page reports
      if (/\b(wrote|writes|said|says|argued|argues|claimed|claims|stated|states) that\b|\b(wrote|stated) in \d{4}\b/i.test(s)) return;
      const have = new Set(words(s).map(stem));
      const hit = terms.filter((t) => have.has(t)).length / Math.max(1, terms.length);
      const named = concepts.filter((c) => matches(c, s)).length / concepts.length;
      const cue = want?.test(s) ? (hit > 0 ? 4 : 1.5) : 0;
      const opening = i === 0 ? 2.5 : i < 4 ? 1.2 : 0;
      if (hit + named === 0 && !opening && !cue) return;
      if (/^(this|these|it|they|he|she|however|but|also|for example)\b/i.test(s) && i > 0) return;
      const asked = (q.lens?.test(s) || (q.weighing && /\b(benefit|advantage|risk|concern|safe|drawback|criticis|support|oppos)\w*/i.test(s)) ? 2.5 : 0) + (/scientific consensus/i.test(s) && (q.weighing || q.lens) ? 10 : 0);
      const score = hit * 4 + named * 3 + cue + opening + asked - page * 0.8 - Math.min(i, 100) * 0.01;
      out.push({ doc: d, kind: "reference work", weight: 1, claim: s, verdict: q.subject.some((c) => matches(c, s)) ? judge(s, q, false) : undefined, score });
    });
  });
  out.sort((a, b) => b.score - a.score);
  const picked: Reading[] = [];
  for (const r of out) {
    if (picked.length >= max) break;
    if (picked.filter((p) => p.doc === r.doc).length >= (pages.length > 1 ? 2 : max)) continue;
    picked.push(r);
  }
  // weighing something up needs the other side of the scale
  const against = /\b(risks?|concerns?|accidents?|dangers?|drawbacks?|harm\w*|criticis\w+|oppos\w+|disadvantages?)\b/i;
  if (q.weighing && !picked.some((p) => against.test(p.claim))) {
    const other = out.find((r) => against.test(r.claim));
    if (other) picked.splice(1, picked.length >= max ? 1 : 0, other);
  }
  // a comparison needs both sides
  if (q.comparison)
    for (const c of q.subject)
      if (!picked.some((p) => matches(c, p.doc.title))) {
        const extra = out.find((r) => matches(c, r.doc.title));
        if (extra) picked.splice(Math.max(0, picked.length - 1), 1, extra);
      }
  return picked;
}

/** A figure in a sentence, not a mention of the method or of the interval's width. */
const hasSize = (s: string) => SIZE.test(s.replace(/\b95 ?%( ?(CI|confidence interval)s?)?|\bI ?(2|\u00b2)\b/gi, " "));
const SIZE = /(\b(RR|OR|HR|SMD|MD|WMD|IRR|RD|CI)\b\s*[=:,]?\s*[-\u2212]?\d|(relative risk|risk ratio|odds ratio|hazard ratio|mean difference|effect size|elasticit\w+)[^.]{0,40}\d|\d+(\.\d+)?\s?(%|percent\b|percentage points?|mm ?Hg|kg\b))/i;
export const effectSizes = (r: Reading, q: Query): string[] =>
  sentences(r.doc.abstract).filter((s) => s.length <= 340 && hasSize(s) && !METHOD.test(s) && !/^(methods?|background|design|setting|participants)\b|\b(were (randomly )?(assigned|randomi[sz]ed|recruited|enrolled)|participants aged)\b/i.test(s) && (q.outcome ? matches(q.outcome, s) : q.subject.some((c) => matches(c, s))) && !/\b(95 ?% )?(CI|confidence interval)s? (was|were) (calculated|used|estimated)/i.test(s));

const SAYS: Record<Verdict, (o: string) => string> = {
  favourable: (o) => `a favourable effect or link on ${o} (benefit or lower risk)`,
  unfavourable: (o) => `an unfavourable effect or link on ${o} (harm or higher risk)`,
  up: (o) => `higher ${o}`,
  down: (o) => `lower ${o}`,
  null: () => "no significant or clear effect",
  mixed: () => "a mixed, uncertain or dose-dependent picture",
};
const SHORT: Record<Verdict, string> = { favourable: "favourable", unfavourable: "unfavourable", up: "increase", down: "decrease", null: "no clear effect", mixed: "mixed" };

const year = (r: Reading) => (r.doc.year ? String(r.doc.year) : "");
const tag = (r: Reading) => [r.kind, year(r)].filter(Boolean).join(", ");
const quote = (s: string, max = 300) => `"${clip(s.replace(/^(conclusions?|interpretation|originality\/value|findings|results|discussion|significance|implications?|summary)\s*:\s*/i, ""), max).replace(/"/g, "'")}"`;
const cite = (r: Reading, n: number) =>
  `[${n}] ${[r.doc.author && `${r.doc.author} et al.`, clip(r.doc.title, 110) + ".", [r.doc.venue && clip(r.doc.venue, 50), year(r)].filter(Boolean).join(" ")].filter(Boolean).join(" ")} ${r.doc.url}`;
const count = (n: number, word: string) => `${n} ${n === 1 ? word : /y$/.test(word) ? `${word.slice(0, -1)}ies` : /sis$/.test(word) ? `${word.slice(0, -2)}es` : `${word}s`}`;
const list = (ns: number[]) => ns.map((n) => `[${n}]`).join("");

/** Terms that more than one source raises and the question did not itself use. */
function themes(rs: Reading[], q: Query): string[] {
  const asked = new Set(contentWords(q.topic).map(stem));
  const counts = new Map<string, { word: string; in: Set<number> }>();
  rs.forEach((r, i) => {
    for (const w of contentWords(r.claim)) {
      const k = stem(w);
      if (w.length < 5 || asked.has(k) || /^(result|conclu|signific|associat|analys|effect|increas|reduc|suggest|indicat|higher|lower|potential|improv|includ|provid|highlight|which|however|further|import|differ|overall|level|group|based|present|relat|compar|demonstrat|report|found|show|need|futur|approach|outcom|influenc|factor|consider)/.test(k)) continue;
      const c = counts.get(k) ?? { word: w, in: new Set<number>() };
      c.in.add(i);
      counts.set(k, c);
    }
  });
  return [...counts.values()].filter((c) => c.in.size >= Math.max(2, Math.ceil(rs.length / 2))).sort((a, b) => b.in.size - a.in.size).slice(0, 4).map((c) => c.word);
}

export function nothing(q: Query, searched: string[], failed: string[]): Result {
  const what = q.outcome ? `${q.subject.map((c) => c.label).join(" and ")} in relation to ${q.outcome.label}` : q.topic;
  const answer =
    `No relevant findings: nothing returned by ${searched.join(", ") || "the sources"} was clearly about ${clip(what, 200)}, so there is nothing to synthesise and no conclusion is offered. ` +
    (failed.length ? `${failed.join(", ")} could not be reached for this question, so this may be incomplete. ` : "") +
    "Narrower or more standard terms for the subject and the outcome may find studies.";
  return { answer, brief: clip(`No relevant sources found on ${what}`, 80), sources: [], confidence: 0, status: "nothing_found", reason: "no source passed the relevance filter" };
}

/** A page about the thing asked, not about it in some narrower setting. */
function onTopic(title: string, q: Query): boolean {
  const asked = [q.topic, ...q.subject.flatMap((c) => c.terms), ...(q.outcome?.terms ?? [])].join(" ");
  const have = new Set(contentWords(asked).map(stem));
  return contentWords(title).every((w) => have.has(stem(w)) || /^(effects?|impacts?|performance|health)$/.test(w));
}

export function compose(q: Query, docs: Doc[], now: number, searched: string[], failed: string[]): Result {
  const studies = read(docs, q, now);
  const refs = background(docs, q, q.reference ? 4 : 2);
  const studyLimit = q.reference ? 2 : 5;
  const top = studies.filter((r) => !q.reference || r.kind !== "preprint").slice(0, studyLimit);
  const wantRefs = q.reference || top.length < 3;
  const rs = q.reference ? [...refs, ...top] : [...top, ...(wantRefs ? refs.slice(0, top.length ? 1 : 3) : [])];
  if (!rs.length) return nothing(q, searched, failed);

  // one number per source, however many sentences come from it
  const urls = [...new Set(rs.map((r) => r.doc.url))];
  const no = (r: Reading) => urls.indexOf(r.doc.url) + 1;
  const outcome = q.outcome?.label ?? "the outcome";
  // for a disease or a harm, "higher" and "lower" say more than "harmful" and "beneficial"
  const risk = q.polarity === "bad" && !q.quantity && !/\b(treat|therap|manag|cur)\w*/i.test(q.topic);
  const itself = /\b(risk|incidence)$/i.test(outcome) ? outcome : `${outcome} or risk of it`;
  const says = (v: Verdict) => (risk && v === "favourable" ? `lower ${itself}` : risk && v === "unfavourable" ? `higher ${itself}` : SAYS[v](outcome));
  const short = (v: Verdict) => (risk && v === "favourable" ? "lower risk" : risk && v === "unfavourable" ? "higher risk" : SHORT[v]);
  const who = !q.outcome && !q.comparison && q.subject.length > 1 ? q.topic.replace(/^(what|how|why)\s+(caused|causes|did|does|do|is|are|was|were)\s+/i, "") : q.subject.map((c) => c.label).join(q.comparison ? " versus " : " and ");
  const about = q.outcome ? `${who} and ${outcome}` : who;

  const judged = rs.filter((r) => r.verdict);
  const tally = new Map<Verdict, { n: number[]; w: number }>();
  for (const r of judged) {
    const t = tally.get(r.verdict!) ?? { n: [], w: 0 };
    t.n.push(no(r));
    t.w += r.weight;
    tally.set(r.verdict!, t);
  }
  const ranked = [...tally.entries()].sort((a, b) => b[1].w - a[1].w);
  const total = ranked.reduce((s, [, t]) => s + t.w, 0);
  const [first, second] = ranked;
  const share = first ? first[1].w / total : 0;
  const clear = judged.length >= 2 && share >= 0.65;

  const parts: string[] = [];
  let brief: string;
  // what a reference work states about the two together, which a narrow set of recent papers can miss
  const settled = !q.reference && q.outcome && !q.comparison ? background(docs, q, 4).find(
    (r) => onTopic(r.doc.title, q) && q.subject.every((c) => matches(c, r.claim)) && matches({ ...q.outcome!, loose: false }, r.claim) && /\b(caus\w+|rais\w+|increas\w+|lower\w*|reduc\w+|improv\w+|risk|affect\w*|associat\w+|impair\w*|linked)\b/i.test(r.claim),
  ) : undefined;
  if (settled && !urls.includes(settled.doc.url)) urls.push(settled.doc.url);
  const strongestOf = (v?: Verdict) => rs.find((r) => r.verdict === v) ?? rs[0]!;
  const strongest = strongestOf(first?.[0]);
  const reports = (ns: number[], v: Verdict) => `${ns.length} ${ns.length === 1 ? "reports" : "report"} ${says(v)} ${list(ns)}`;
  const rest = ranked.slice(1).map(([v, t]) => reports(t.n, v)).join("; ");
  let led: Reading | null = first ? strongest : null;

  if (first && clear) {
    parts.push(
      `Combined finding: on ${about}, the weight of what was found points to ${says(first[0])}: ${first[1].n.length} of ${count(judged.length, "source")} with a readable conclusion ${first[1].n.length === 1 ? "says" : "say"} so ${list(first[1].n)}${rest ? `, while ${rest}` : ""}. ` +
        `The strongest of these (${tag(strongest)}) states: ${quote(strongest.claim)} [${no(strongest)}]`,
    );
    brief = `${about}: mostly ${short(first[0])} (${first[1].n.length} of ${judged.length} sources)`;
  } else if (first && second && !tally.has(q.quantity ? "up" : "unfavourable") !== !tally.has(q.quantity ? "down" : "favourable")) {
    // only one direction is reported; the others found nothing clear
    const lean = ranked.find(([v]) => v !== "null" && v !== "mixed")!;
    const flat = ranked.filter(([v]) => v === "null" || v === "mixed");
    parts.push(
      `Combined finding: on ${about}, the evidence leans towards ${says(lean[0])} but is not settled: ${reports(lean[1].n, lean[0])}, ${flat.map(([v, t]) => reports(t.n, v)).join(" and ")}, and none read here reports the opposite. ` +
        `A source for the leaning (${tag(strongestOf(lean[0]))}) states: ${quote(strongestOf(lean[0]).claim)} [${no(strongestOf(lean[0]))}]`,
    );
    brief = `${about}: leans ${short(lean[0])}, not settled (${lean[1].n.length} of ${judged.length} sources)`;
    led = strongestOf(lean[0]);
  } else if (first && second) {
    parts.push(
      `Combined finding: the sources on ${about} do not agree, so no single conclusion is safe. ${ranked.map(([v, t]) => reports(t.n, v)).join("; ")}. ` +
        `The weightiest source (${tag(strongest)}) states: ${quote(strongest.claim)} [${no(strongest)}]`,
    );
    brief = `${about}: sources disagree (${ranked.map(([v, t]) => `${t.n.length} ${short(v)}`).join(", ")})`;
  } else if (first) {
    parts.push(
      `Combined finding: only ${judged.length === 1 ? "one source gives" : `${judged.length} sources give`} a readable direction on ${about}, pointing to ${says(first[0])}; treat this as tentative. It states: ${quote(strongest.claim)} [${no(strongest)}]`,
    );
    brief = `${about}: limited evidence, ${short(first[0])}`;
  } else {
    const lead = rs.slice(0, 2);
    parts.push(
      `${q.directional && q.outcome ? `Combined finding: the sources found on ${about} do not state a clear direction of effect. The most relevant conclusions are: ` : `Combined finding on ${clip(about, 160)}: `}` +
        lead.map((r) => `${quote(r.claim)} [${no(r)}]`).join(" Also: "),
    );
    brief = lead[0]!.claim;
  }

  const used = new Set([led, ...(first ? [] : rs.slice(0, 2))]);
  const others = rs.filter((r) => !used.has(r));
  if (others.length)
    parts.push(`${first ? "What each other source says" : "Further findings"}: ${others.map((r) => `[${no(r)}] ${tag(r)}${r.verdict ? ` (${short(r.verdict)})` : ""}: ${quote(r.claim, 240)}`).join(" ")}`);

  if (settled && !rs.some((r) => r.claim === settled.claim)) parts.splice(1, 0, `Reference background: ${quote(settled.claim, 280)} [${urls.indexOf(settled.doc.url) + 1}]`);
  const common = themes(rs, q);
  if (first && clear) parts.push(`Agreement and disagreement: ${first[1].n.length > 1 ? `${list(first[1].n)} agree` : `${list(first[1].n)} is the main support`}${rest ? `; they differ from the sources where ${rest}` : "; no source read here points the other way"}.${common.length ? ` Recurring points: ${common.join(", ")}.` : ""}`);
  else if (common.length) parts.push(`Common ground: more than one source raises ${common.join(", ")}.`);

  const kinds = new Map<string, number>();
  for (const r of rs) {
    if (kinds.has(r.kind)) continue;
    kinds.set(r.kind, new Set(rs.filter((x) => x.kind === r.kind).map((x) => x.doc.url)).size);
  }
  const years = rs.map((r) => r.doc.year).filter((y): y is number => !!y);
  const pooled = rs.filter((r) => /meta-analysis|systematic|umbrella|randomised trial/.test(r.kind)).length;
  const strength = pooled >= 3 ? "relatively strong" : pooled >= 1 ? "moderate" : studies.length >= 2 ? "limited" : "weak";
  const notes = [
    `Strength of evidence: ${strength}${first && !clear ? " and conflicting" : ""}. Based on ${[...kinds].map(([k, n]) => count(n, k)).join(", ")}${years.length ? `, published ${Math.min(...years) === Math.max(...years) ? Math.min(...years) : `${Math.min(...years)}-${Math.max(...years)}`}` : ""}.`,
  ];
  if (rs.some((r) => r.kind === "preprint")) notes.push("Preprints are not peer reviewed.");
  if (q.health && first && !rs.some((r) => r.kind === "randomised trial")) notes.push("Observational findings show association, not proof of cause.");
  notes.push("This reads selected abstracts and reference pages, not full texts or every study.");
  if (failed.length) notes.push(`Not reached this time: ${failed.join(", ")}.`);
  parts.push(notes.join(" "));

  const sizes = rs
    .filter((r) => r.doc.via !== "Wikipedia")
    .flatMap((r) => effectSizes(r, q).slice(0, 1).map((s) => ({ s, r })))
    .filter(({ s, r }) => s !== r.claim)
    .slice(0, 3);
  if (sizes.length) parts.push(`Effect sizes as reported in the abstracts: ${sizes.map(({ s, r }) => `${quote(s, 340)} [${no(r)}]`).join(" ")}`);

  parts.push(`Sources: ${urls.map((u, i) => cite(rs.find((r) => r.doc.url === u) ?? settled!, i + 1)).join(" ")}`);
  const confidence = Math.round(Math.min(0.85, 0.25 + pooled * 0.1 + (clear ? 0.2 : 0) + urls.length * 0.02) * 100) / 100;
  return {
    answer: parts.join("\n\n"),
    brief: clip(brief.replace(/^(first|second|third|finally|moreover|furthermore|however|notably|thus|overall|in conclusion|in addition|additionally),\s*/i, "").replace(/^./, (c) => c.toUpperCase()), 80),
    sources: urls,
    confidence,
    status: "synthesised",
    reason: `${urls.length} relevant source(s) from ${[...new Set(rs.map((r) => r.doc.via))].join(", ")}`,
  };
}
