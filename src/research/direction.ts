import { matches, type Concept, type Query } from "./question.ts";
import { phrase, words } from "./text.ts";

/** Which way one sentence points. favourable/unfavourable is a judgement; up/down is used for measured quantities. */
export type Verdict = "favourable" | "unfavourable" | "up" | "down" | "null" | "mixed";

const MIXED = /\b(effects? (may )?(vary|varies|differs?)|varies (with|by|according)|context[- ](in)?dependent|not yet (support|clear|settled|conclusive)|mixed\b|ambiguous|inconclusive|conflicting|mixed (results|evidence|findings|effects)|inconsistent|unclear|controvers\w+|insufficient (evidence|data)|remains? (uncertain|unknown|to be)|equivocal|[ju][- ]shaped|double[- ]edged|both positive and negative|both benefits and|depends? (up)?on)\b/i;
const NULL = [
  /\b(no|not) (statistically )?significant(ly)?\b/gi,
  /\bneither\b[^.]{0,120}\bnor\b/gi,
  /\blittle (to no|or no) [\w-]+/gi,
  /\bno ([\w-]+ ){0,4}?(association|effect|difference|evidence|relationship|impact|benefit|link|increase|reduction|change|improvement|correlation)s?\b/gi,
  /\b(unrelated to|(do|does|did) not (\w+ )?(cause|support)|not (causally )?(a )?cause)\b/gi,
  /\b(not|nor) (statistically )?(significantly )?((be|been) )?(associated|related|linked|correlated|affected|reduced|increased|improved|changed|altered)\b/gi,
  /\b(did|does|do|was|were|is|are|had|has|have)(n't| not) (\w+ )?(significantly )?(affect|reduce|increase|improve|change|differ|alter|influence|have (a |an )?(significant )?(effect|impact))\w*/gi,
  /\b(not|no) (significantly )?(more|less) (beneficial|effective)\b/gi,
  /\b(not|without) (significantly )?(harm|reduc|increas|improv|affect|worsen|chang)\w*/gi,
  /\bnot (an? )?effective\b/gi,
  /\b(hard|difficult|unable|fails?|failed) to (find|detect|identify)( [\w-]+){0,3} (effects?|associations?|evidence)\b/gi,
  /\binsignificant( [\w-]+){0,2}\b/gi,
  /\b(evidence against|no support for|argues? against)\b/gi,
  /\b(little (or no|to no)|neutral|negligible|similar between)\b( (effect|impact|difference))?/gi,
];
const RISK = "(risk|incidence|mortality|odds|prevalence|likelihood|hazard)";
const LESS = "(lower|lowers|lowered|reduce|reduces|reduced|reducing|decrease|decreases|decreased|fewer|less)";
const MORE = "(higher|increase|increases|increased|increasing|elevated|elevates|greater|raise|raised|raises)";
const GOOD_SIGN = [
  new RegExp(`\\b${LESS}\\b( [\\w-]+){0,3} ${RISK}\\b`, "i"),
  new RegExp(`\\b${RISK}\\b( [\\w,-]+){0,6} (was|were|is|are|be) (significantly )?${LESS}\\b`, "i"),
  /\b(effective (in|for|at|strategy|intervention|treatment|approach|method|tool|means|way)|promotes? (weight loss|recovery))\b/i,
  /\b((considerable|significant|substantial|clear|measurable) (benefits|gains)|productivity gains|gains? in productivity)\b/i,
  /\b(beneficial|protective|protects? against|favou?rabl[ey]|benefits (on|for|to)|positive (effect|impact|influence)s?)\b/i,
  new RegExp(`\\binverse(ly)?( [\\w-]+){0,2} (associat|relat|correlat)\\w*( [\\w-]+){0,6} ${RISK}\\b`, "i"),
];
const BAD_SIGN = [
  new RegExp(`\\b${MORE}\\b( [\\w-]+){0,3} ${RISK}\\b`, "i"),
  new RegExp(`\\b${RISK}\\b( [\\w,-]+){0,6} (was|were|is|are|be) (significantly )?${MORE}\\b`, "i"),
  /\b(threaten\w*|undermin\w*|endanger\w*|jeopardi[sz]\w*|exacerbat\w*)\b/i,
  /\b(detrimental|harmful|deleterious|adverse(ly)? (effect|impact|affect|influence)\w*|negative(ly)? (effect|impact|influence|affect)\w*|worsen\w*|impairs?|impaired|impairing)\b/i,
];
const WORSE = /\b(poorer|worse|shorter|disrupt\w*|delay\w*|insufficient|inadequate|declin\w*|impair\w*|suppress\w*|weaken\w*)\b/i;
const BETTER = /\b(better|longer|strengthen\w*)\b/i;
const PREVENTS = /\b(prevent(s|ed|ing)?|preventive (effects?|role)|(effective|beneficial) (for|in|to) (the )?prevent\w*|protects? against|protective)\b/i;
const UP = /\b(increas|rais|elevat|boost|higher|greater|rose|rise|grow|gain|improv|enhanc)\w*|\bpositive(ly)? (associat|correlat|relat)\w*/i;
const DOWN = /\b(reduc|lower|decreas|declin|drop|fell|fall|attenuat|fewer|loss|losses|shrink|diminish|alleviat|mitigat)\w*|\binverse(ly)?\b|\bnegative(ly)? (associat|correlat|relat)\w*/i;

/** The words either side of the outcome, which is where a change to it is stated. */
function near(sentence: string, outcome: Concept, reach: number): { window: string; flipped: boolean } | null {
  for (const t of outcome.terms) {
    // the head of a phrase is enough: "diminishes the supply of housing" is about housing supply
    const parts = words(t);
    const m = sentence.match(phrase(t)) ?? (outcome.loose && parts.length > 1 && parts.every((w) => phrase(w).test(sentence)) ? sentence.match(phrase(parts.at(-1)!)) : null);
    if (m?.index === undefined) continue;
    const before = sentence.slice(0, m.index).split(/\s+/).slice(-reach - 1).join(" ");
    const after = sentence.slice(m.index + m[0].length).split(/\s+/).slice(0, reach + 1).join(" ");
    // "rent increases" or "price rises" next to the outcome are changes to something else
    const window = `${before}${m[0]}${after}`.replace(/\b(rents?|prices?|costs?|wages?|taxes|rates?) (increase|rise|hike|cut)s?\b/gi, " ");
    return { window, flipped: /unemploy/i.test(m[0]) && !/unemploy/i.test(outcome.label) };
  }
  return null;
}

export function judge(sentence: string, q: Query, outcomeImplied: boolean): Verdict | undefined {
  const outcome = q.outcome;
  if (!q.directional || !outcome) return undefined;
  if (!matches(outcome, sentence) && !outcomeImplied) return undefined;
  if (MIXED.test(sentence)) return "mixed";
  // "minimum wage increases" names the subject; its "increases" says nothing about the outcome
  let text = sentence;
  for (const c of q.subject)
    for (const t of [c.label, ...c.terms]) {
      const own = phrase(t).source.slice(2);
      text = text.replace(new RegExp(`\\b((increas|ris|hik|rais|reduc|cut)\\w*( (in|of|to))?( the)? ${own}( (increase|rise|hike|cut)s?)?|${own} (increase|rise|hike|cut)s?)`, "gi"), " the change ");
    }
  // a harm other than the one asked about is not a change in the outcome
  text = text.replace(/\b(increased |higher |elevated )?(bleeding risks?|risk of ([\w-]+ )?(bleeding|side effects|adverse (events|effects)))\b/gi, " other harms ");
  // "reducing pollution would reduce dementia" is about taking the subject away, so it says the reverse of what it seems to
  if (q.polarity === "bad" && q.subject.some((c) => new RegExp(`\\b(reduc|control|lower|cut|limit|decreas|quit|cessation)\\w*( of| in| the)?( exposure( to)?| ${phrase(c.terms[0]!).source.slice(2)})`, "i").test(text))) return undefined;
  // A clause that denies a link is read as that denial: "no association with increased risk" reports no increase.
  const found: Verdict[] = [];
  for (const clause of text.split(/;|\b(?:but|however|although|though|whereas|while|whilst|yet|without)\b/i)) {
    const v = judgeClause(clause, q, outcome);
    if (v) found.push(v);
  }
  const ways = new Set(found.filter((v) => v !== "null"));
  if (!ways.size) return found[0];
  // "reduces heart attacks without affecting strokes" reports the reduction; "no link, but higher in smokers" is mixed
  return ways.size === 1 && found[0] !== "null" ? found[0] : "mixed";
}

function judgeClause(clause: string, q: Query, outcome: Concept): Verdict | undefined {
  if (NULL.some((re) => ((re.lastIndex = 0), re.test(clause)))) {
    // "was negligible in the short term, negative in the long": a sign stated besides the denial
    return q.quantity && /,[^,]*\b(negative|positive)\b/i.test(clause) ? "mixed" : "null";
  }
  // a sentence about measuring or studying something reports nothing
  if (/\b(difficult|hard) to\b|\b(measur|examin|investigat|estimat)\w* (how|whether)\b/i.test(clause)) return undefined;
  // acting on the thing ("interventions targeting the microbiome") is not the thing acting
  if (/\b(target\w*|modulat\w*|intervention\w*)\b[^,.]{0,40}\b(mitigat|improv|reduc|alleviat|treat)\w*/i.test(clause) && !/\b(intervention|program|therap|policy)/i.test(q.topic)) return undefined;
  if (/\b(target\w*|modulat\w*)\b/i.test(clause) && /\b(mitigat|improv|alleviat|treat)\w*/i.test(clause)) return undefined;
  const hit = near(clause, outcome, q.quantity ? 5 : 8);
  if (q.quantity) {
    if (!hit) return undefined;
    let up = UP.test(hit.window) || /\bpositive\b/i.test(hit.window);
    let down = DOWN.test(hit.window) || /\b(negative|harm)\w*/i.test(hit.window);
    if (hit.flipped) [up, down] = [down, up];
    return up && down ? "mixed" : up ? "up" : down ? "down" : undefined;
  }
  // losing weight is the aim, so a fall in any weight measure is the good direction
  if (/weight|obes/i.test(outcome.label) && hit && /\b(weight loss|reduc\w*|decreas\w*|lower\w*|los[ts]\w*)\b/i.test(hit.window)) return "favourable";
  if (q.polarity === "good" && hit) {
    const worse = WORSE.test(hit.window), better = BETTER.test(hit.window);
    if (worse !== better) return worse ? "unfavourable" : "favourable";
  }
  if (q.polarity === "bad" && hit && PREVENTS.test(clause)) return "favourable";
  let good = GOOD_SIGN.some((re) => re.test(clause));
  let bad = BAD_SIGN.some((re) => re.test(clause));
  // tied to a disease and not said to protect against it: more of it
  if (!good && !bad && q.polarity === "bad" && hit && /\b(risk factors?|significant(ly)? (positive )?associat\w+|associated with (the |an )?(development|incidence|onset|occurrence))\b/i.test(clause) && !/\b(lower|reduced|decreas\w*|inverse\w*|negative\w*)\b/i.test(clause)) bad = true;
  if (!good && !bad && hit) {
    if (/\b(improv|enhanc|boost)\w*/i.test(hit.window)) good = true;
    else {
      const up = UP.test(hit.window);
      const down = DOWN.test(hit.window);
      if (up !== down && q.polarity !== "neutral") {
        good = q.polarity === "good" ? up : down;
        bad = !good;
      }
    }
  }
  return good && bad ? "mixed" : good ? "favourable" : bad ? "unfavourable" : undefined;
}
