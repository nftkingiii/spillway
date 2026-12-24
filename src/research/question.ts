import { contentWords, phrase, words } from "./text.ts";

/** One thing the question is about, with the other ways sources say it. A source matches if it uses any of them. */
export interface Concept {
  label: string;
  terms: string[];
  /** the words of a term may be apart: "housing supply" is met by "supply of rental housing" */
  loose?: boolean;
}

export interface Query {
  /** The question with its framing taken off. */
  topic: string;
  subject: Concept[];
  outcome: Concept | null;
  comparison: boolean;
  /** asks to weigh something up: benefits and risks, safety, consensus */
  weighing: boolean;
  /** asks for causes */
  why: boolean;
  /** asks which way something goes, so each source can be read for direction */
  directional: boolean;
  health: boolean;
  /** asked about "health" in general: sources must bear on people's health, whatever the outcome */
  lens: RegExp | null;
  technical: boolean;
  latest: boolean;
  /** a matter of record rather than of studies: a reference work leads */
  reference: boolean;
  /** what a higher figure for the outcome means, and whether to report a direction of change or a judgement */
  polarity: "good" | "bad" | "neutral";
  quantity: boolean;
  /** the answer a yes would give, when the question asks whether something happens */
  asked: "favourable" | "unfavourable" | "up" | "down" | null;
  /** asks for a size: how much, how far */
  howMuch: boolean;
  /** a year the question names */
  year: string | null;
}

// Other ways the literature words a concept. The first entry is the trigger.
const SYNONYMS: [RegExp, string[]][] = [
  [/\b(heart (health|disease)|cardiac health|cardiovascular( health| disease)?|the heart)\b/i, ["cardiovascular", "heart disease", "heart failure", "coronary", "cardiac", "heart health", "stroke", "heart attack", "myocardial infarction", "arrhythmia", "atrial fibrillation"]],
  [/\b(blood pressure|hypertension)\b/i, ["blood pressure", "hypertension"]],
  [/\b(weight loss|lose weight|losing weight|body weight|obesity|overweight)\b/i, ["weight loss", "body weight", "obesity", "overweight", "body mass index", "BMI"]],
  [/\b(cognition|cognitive (function|performance|health|decline)|memory|brain( health| function)?)\b/i, ["cognition", "cognitive", "memory", "dementia"]],
  [/\b(dementia|alzheimer'?s?( disease)?)\b/i, ["dementia", "Alzheimer"]],
  [/\bmental health\b/i, ["mental health", "depression", "anxiety", "psychological", "wellbeing", "well-being"]],
  [/\b(diabetes|blood sugar|glucose|insulin (resistance|sensitivity))\b/i, ["diabetes", "glycemic", "glycaemic", "glucose", "insulin", "HbA1c"]],
  [/\bcancer\b/i, ["cancer", "carcinoma", "tumor", "tumour", "neoplasm"]],
  [/\b(longevity|life ?span|life expectancy|mortality|death)\b/i, ["mortality", "longevity", "life expectancy", "survival", "death"]],
  [/\bsleep( quality)?\b/i, ["sleep", "insomnia"]],
  [/\bcholesterol\b/i, ["cholesterol", "LDL", "lipid"]],
  [/\bkidneys?( health| disease| function)?\b/i, ["kidney", "renal"]],
  [/\bliver( health| disease| function)?\b/i, ["liver", "hepatic"]],
  [/\b(remote|hybrid) work(ing)?\b|\bwork(ing)? from home\b|\btelework\w*/i, ["remote work", "working from home", "work from home", "telework", "telecommuting", "hybrid work", "remote working"]],
  [/\b(artificial intelligence|AI|large language models?|LLMs?|generative AI|chatbots?)\b/, ["artificial intelligence", "AI", "generative AI", "large language model", "LLM", "ChatGPT"]],
  [/\b(the )?(environment|environmental impact)\b/i, ["environmental impact", "environmental", "emissions", "carbon footprint", "greenhouse gas", "life cycle assessment"]],
  [/\bCRISPR( (gene|genome) editing)?\b|\b(gene|genome) editing\b/i, ["CRISPR", "gene editing", "genome editing", "base editing"]],
  [/\bnuclear (power|energy)\b/i, ["nuclear power", "nuclear energy"]],
  [/\b(climate change|global warming)\b/i, ["climate change", "global warming", "warming"]],
  [/\b(productivity|worker output)\b/i, ["productivity", "work performance", "job performance"]],
  [/\b(employment|jobs|labou?r market)\b/i, ["employment", "jobs", "unemployment", "labor market", "labour market"]],
  [/\b(electric (vehicle|car)s?|EVs?)\b/, ["electric vehicle", "electric car", "battery electric"]],
  [/\b(petrol|gasoline|diesel|conventional|combustion)[- ]?(engine )?(cars?|vehicles?)\b/i, ["petrol", "gasoline", "diesel", "combustion engine", "conventional vehicle", "ICEV"]],
  [/\b(exercise|physical activity|working out)\b/i, ["exercise", "physical activity", "training"]],
  [/\bsocial media\b/i, ["social media", "social networking"]],
  [/\b(vaping|e-?cigarettes?)\b/i, ["e-cigarette", "vaping", "electronic cigarette"]],
  [/\b(intermittent fasting|time[- ]restricted (eating|feeding))\b/i, ["intermittent fasting", "time-restricted eating", "time-restricted feeding", "alternate-day fasting"]],
  [/\b(ultra[- ]processed foods?)\b/i, ["ultra-processed", "ultraprocessed"]],
  [/\b(universal basic income|UBI|basic income)\b/, ["basic income"]],
  [/\b(four|4)[- ]day (work(ing)? )?weeks?\b/i, ["four-day week", "four-day work week", "4-day week", "four-day working week", "compressed work week", "working time reduction"]],
  [/\b(alcohol|drinking)\b/i, ["alcohol", "alcoholic", "drinking"]],
  [/\b(mobile |cell[- ]?|smart)?phones? (bans?|restrictions?)( (in|at) schools?)?\b|\b(bans?|restrictions?) on (mobile |cell |smart)?phones( in schools?)?\b/i, ["phone ban", "smartphone ban", "cell phone ban", "mobile phone ban", "phone restriction", "phone pouch"]],
  [/\b(smartphones?|screen time)\b/i, ["smartphone", "screen time", "mobile phone"]],
  [/\b(student (achievement|performance|learning|outcomes)|academic performance|learning outcomes)\b/i, ["academic performance", "achievement", "learning", "student performance"]],
  [/\b(emissions?|carbon footprint)\b/i, ["emissions", "carbon footprint", "greenhouse gas"]],
  [/\bsmoking\b/i, ["smoking", "tobacco", "cigarette"]],
  [/\b(air pollution|particulate)\b/i, ["air pollution", "particulate matter", "PM2.5"]],
];

const HEALTH = /\b(health|diarrh\w*|nausea|symptoms?|illness\w*|disease|disorder|cancer|heart|cardio\w*|stroke|diabet\w*|obes\w*|weight|blood|cholesterol|sleep|insomnia|depress\w*|anxiety|mental|cognit\w*|memory|brain|dementia|alzheimer\w*|patients?|drug|medication|therapy|treatment|vaccin\w*|infection|virus|diet\w*|food|nutrition\w*|vitamin|supplement\w*|coffee|caffeine|tea|alcohol|smok\w*|vaping|exercise|physical activity|pregnan\w*|children'?s|mortality|longevity|life expectancy|pain|injur\w*|kidney|liver|gut|microbiome|immun\w*|skin|bone|muscle|creatine|protein|fasting|sugar|salt|meat|aspirin|statins?|ozempic|semaglutide|glp-?1|covid\w*|flu|malaria|asthma|arthritis|migraine|adhd|autism)\b/i;
const TECHNICAL = /\b(AI|artificial intelligence|machine learning|deep learning|neural|language models?|LLMs?|transformer|algorithm\w*|quantum|comput\w+|software|blockchain|crypto\w*|robot\w*|cyber\w*|batter(y|ies)|semiconductor|solar|photovoltaic|fusion|superconduct\w*|physics|astronom\w*|exoplanet|dark (matter|energy)|black hole|mathemat\w*|econom\w*|inflation|finance|5g|6g|chip)\b/i;

const BAD = /\b(diarrh\w*|nausea|migraines?|asthma|symptoms?|illness\w*|complications?|relapse|disease|disorder|cancer|mortality|death|risk|blood pressure|hypertension|diabetes|obesity|depression|anxiety|stroke|heart attacks?|fractures?|pain|injur\w*|cholesterol|inflammation|unemployment|inflation|emissions?|poverty|crime|infection|insomnia|dementia|stress|burnout|cost|costs|pollution|inequality|turnover)\b/i;
const QUANTITY = /\b(supply|output|production|blood pressure|cholesterol|body weight|unemployment|employment|jobs|inflation|emissions?|prices?|wages?|poverty|crime|gdp|growth|turnover|demand|rents?|turnout|temperature)\b/i;
const GOOD = /\b(weight loss|lose weight|health|quality|performance|cognition|cognitive|memory|productivity|wellbeing|well-being|satisfaction|learning|achievement|growth|employment|jobs|survival|longevity|life expectancy|sleep|function|strength|recovery|wages?|turnout|retention)\b/i;

const clean = (s: string) =>
  s
    .replace(/["\u201c\u201d]/g, "")
    .replace(/\b(the )?(latest|recent|current|available|scientific|published|peer[- ]reviewed)\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,:;-]+|[\s,.?!:;-]+$/g, "")
    .trim();

const WHO_SAYS = "(?:the )?(?:(?:latest|recent|current|available|scientific|published|medical|academic) )*(?:stud(?:y|ies)|research(?:ers)?|evidence|literature|science|scientists|findings|sources|experts|data|reviews|meta-analys[ei]s)";
const SAY = "(?:say|says|show|shows|shown|suggest|suggests|indicate|indicates|tell us|find|finds|found|conclude|concludes|concluded|report|reports|reveal|reveals|agree|know)";
// "what have studies found about", "compare what research says on", wherever it sits
const FRAMING = new RegExp(`\\b(?:what|how much)?\\s*(?:do|does|have|has|did|can|is it that)?\\s*(?:we )?${WHO_SAYS} (?:(?:do|does|have|has) )?${SAY}(?: (?:us )?(?:about|on|regarding|concerning))?(?: whether| that)?\\b|\\bwhat (?:is|are) (?:the )?${WHO_SAYS} (?:on|about|regarding|for)\\b|\\b(?:conclude|concluded|known|found) about\\b`, "gi");

/** Takes off instruction words that sit inside the sentence, keeping a leading "compare". */
function unframe(question: string): string {
  const compare = /^\s*(please |can you |could you )?(compare|contrast)\b/i.test(question);
  let t = question.replace(FRAMING, " ").replace(/\s+/g, " ").trim();
  if (t === question.trim()) return t;
  t = t.replace(/^[\s,:]*(?:(?:please|can you|could you|summari[sz]e|synthesi[sz]e|review|explain|compare|contrast|and|about|on|whether)\b[\s,:]*)+/i, "");
  return compare ? `compare ${t}` : t;
}

/** Takes off "Summarize what the latest studies say about" and the like, leaving the thing asked about. */
export function topicOf(question: string): string {
  let t = unframe(question.replace(/\s+/g, " ").trim().replace(/^evidence map\s*:\s*/i, ""));
  // "electric and petrol cars' emissions": two kinds of one thing, and what is asked of them
  t = t.replace(/^(?:compare|contrast)\s+(?:the )?([\w-]+) (?:and|versus|vs\.?|or) ([\w-]+) (cars?|vehicles?|diets?|milks?|bags?|power|energy|engines?|training|exercise)(?:'s?|\u2019s?)? (.+)$/i, "compare $1 $3 and $2 $3 for $4");
  // "Can you pull together what research shows about whether X": the request ends where the subject starts
  t = t.replace(/^(?=(please|can|could|would|i |i'm|help)\b).*?\b(research|evidence|studies|literature|science)( \w+){0,2}? (about|on|whether|regarding|that)( whether)?\s+/i, "");
  t = t.replace(/^\s*how effective (is|are) (.+?) (at|in|for) /i, "effectiveness of $2 at ");
  t = t.replace(/^\s*(what (is|are) )?(the )?(main |leading |major |current |competing )*(theories|explanations|hypotheses) (about|of|for|on|behind)\b/i, "");
  t = t.replace(/^(please |can you |could you |i want |i need )+/i, "");
  t = t.replace(/^(give|provide|write|produce|prepare|offer)( me)?( an?| the)? (brief |short |concise |quick |combined )?(summary|synthesis|overview|review|analysis|assessment)( of| on)?( the)?/i, "");
  t = t.replace(/^(summari[sz]e|synthesi[sz]e|review|explain|describe|analy[sz]e|assess|evaluate|investigate|research|discuss|outline|report on)\b/i, "");
  t = t.replace(/^\s*(and \w+ )?(what|how)?\s*(do|does|is|are)?\s*(the )?(latest |recent |current |available |scientific |published )*(stud(y|ies)|research|evidence|literature|science|findings|sources|experts)( (say|says|show|shows|suggest|suggests|indicate|indicates|tell us|have found|has found|found|is there|exists))?( (about|on|regarding|concerning|for|into|that|whether|of))?/i, "");
  t = t.replace(/^\s*(what (is|are) )?(the )?(current |latest )?(state of (the )?(research|evidence|knowledge)|scientific consensus|consensus) (on|about|regarding)/i, "");
  t = t.replace(/^\s*(is there (any )?(good )?evidence (that|for)|what do we know about|what is known about)/i, "");
  t = t.replace(/^\s*(what (is|are) )?(the )?(latest |recent |current |newest |biggest |main )*(advances?|developments?|progress|breakthroughs?|trends?|innovations?)( been made)? (in|on|for)\b/i, "");
  t = t.replace(/\b,? (according to|based on|in light of) (the )?(latest |recent |current |available |scientific |published )*(stud(y|ies)|research|evidence|literature|science|sources)\b/gi, "");
  t = t.replace(/\b(across|from|using|drawing on) (multiple|several|various|different) (sources|studies)\b/gi, "");
  // "how much will sea level rise by 2100" is about sea level rise
  t = t.replace(/^\s*how (?:much|far|fast|high) (?:will|is|are|does|do|has|have|could|might) (?:the )?(.+?) (rise|increase|grow|fall|warm|decline|drop)\w*\b.*$/i, "$1 $2");
  t = t.replace(/^\s*why did (?:the )?(.+?) (go(?:ne)? extinct|die[d]? out)\b/i, "extinction of $1");
  t = t.replace(/^\s*why did (?:the )?(.+?) (fall|collapse|fail)\b/i, "$2 of $1");
  t = t.replace(/^\s*(why|how|what|when) (is|are|was|were|did|do|does)\b/i, (all) => (/^\s*how (do|does)/i.test(all) ? all : ""));
  t = t.replace(/^\s*what (caused|causes)\b/i, "causes of");
  t = t.replace(/^\s*what (is|are) (the )?/i, "");
  return clean(t) || clean(question);
}

/** `broad` takes the general wording even when the question qualifies it: "lifecycle emissions" is found by "emissions". */
// Qualifiers that narrow little: "lifecycle emissions" and "sleep quality" are found by "emissions" and "sleep".
const GENERIC = /^(lifecycle|life-cycle|total|overall|global|human|long-term|short-term|worker|employee|quality|performance|function|outcomes?|levels?|decline|health|adolescent|public)$/;

function concept(raw: string, broad = false): Concept | null {
  const label = clean(raw.replace(/^(the|a|an|taking|consuming|consumption of|intake of|drinking|eating|using|use of|regular|daily|moderate|having|introducing|adopting)\s+/i, "").replace(/\b(consumption|intake)\b/gi, ""));
  if (!label) return null;
  const hit = SYNONYMS.find(([re]) => re.test(label));
  // single letters count ("vitamin D"), and "supplementation" is said too many ways to insist on
  const bare = words(label).filter((w) => !/^(a|an|the|of|on|in|for|their|its|and|to|with)$/.test(w));
  const solid = bare.length > 1 ? bare.filter((w, i) => !(i === bare.length - 1 && /^(function|functions|quality|performance|outcomes?|levels?|prevention|risks?|rates?)$/.test(w))) : bare;
  const own0 = solid;
  const own = own0.length > 1 && own0.some((w) => !/^supplement/.test(w)) ? own0.filter((w) => !/^supplement/.test(w)) : own0;
  if (!hit && !own.length) return null;
  const narrowed = hit ? contentWords(label.replace(hit[0], " ")) : [];
  if (hit && (!narrowed.length || (broad && narrowed.every((w) => GENERIC.test(w))))) return { label, terms: hit[1] };
  return { label, terms: [own.length > 5 ? own.slice(0, 4).join(" ") : own.join(" ")] };
}

const VERB = "(?:affect|impact|influence|cause|impair|damage|weaken|disrupt|delay|enhance|reduce|increase|improve|prevent|lower|raise|help with|help|hurt|harm|boost|worsen|protect against|lead to|contribute to|change|decrease|kill|create|destroy)(?:s|d)?";

const ASPECT: Record<string, string> = { cheaper: "cost", costlier: "cost", "more expensive": "cost", "more affordable": "cost", safer: "safety", cleaner: "emissions", greener: "emissions", faster: "speed", healthier: "health", "more efficient": "efficiency", "more effective": "effectiveness", "more reliable": "reliability" };

/** "Solar or nuclear: which is cheaper?" and "Which is cheaper, solar or nuclear?" become "compare solar and nuclear for cost". */
function comparative(t: string): string {
  const word = `(better|worse|${Object.keys(ASPECT).join("|")})`;
  const tail = t.match(new RegExp(`^(?:is |are )?(.+?)\\s*(?:,|:|\\?|-)\\s*which (?:one )?(?:is|are) (?:the )?${word}(?: (?:for|in terms of|on) (.+))?$`, "i"));
  const head = t.match(new RegExp(`^which (?:one )?(?:is|are) (?:the )?${word}(?: (?:for|in terms of|on) ([^,:]+))?\\s*[,:]\\s*(.+)$`, "i"));
  const or = t.match(new RegExp(`^(?:is |are )(.+?) ${word} than (.+?)(?: (?:for|in terms of|on) (.+))?$`, "i"));
  let pair: string | undefined;
  let how: string | undefined;
  let extra: string | undefined;
  if (tail) [, pair, how, extra] = tail;
  else if (head) [, how, extra, pair] = head;
  else if (or) [pair, how, extra] = [`${or[1]} versus ${or[3]}`, or[2], or[4]];
  if (!pair) return t;
  const sides = pair.split(/\s+(?:versus|vs\.?|or|and|compared (?:with|to))\s+/i);
  if (sides.length !== 2) return t;
  let [a, b] = sides as [string, string];
  // "solar versus nuclear power" shares its last word
  const last = b.trim().split(" ");
  if (a.trim().split(" ").length === 1 && last.length === 2 && /^(power|energy|engines?|vehicles?|cars?|diets?|training|exercise|fuels?|milk|oil|batter(y|ies)|systems?)$/i.test(last[1]!)) a = `${a} ${last[1]}`;
  const aspect = extra ?? ASPECT[how?.toLowerCase() ?? ""];
  return `compare ${a} and ${b}${aspect ? ` for ${aspect}` : ""}`;
}

/** Splits a topic into what acts and what it acts on, where the wording says so. */
function split(t: string): { subject: string[]; outcome: string | null; comparison: boolean } {
  const s = t.replace(/\s+/g, " ");
  let m: RegExpMatchArray | null;
  const one = (a: string, b: string | null) => ({ subject: [a], outcome: b, comparison: false });
  const two = (a: string, b: string, o: string | null) => ({ subject: [a, b], outcome: o, comparison: true });
  if ((m = s.match(/^(.+?),? and (?:its|their|the) (?:main )?(?:causes|consequences|implications|drivers)$/i))) return one(m[1]!, null);
  if ((m = s.match(/^(?:the )?(.+?) (?:for|in) (?:the )?(?:primary |secondary )?prevention of (.+)$/i))) return one(m[1]!, m[2]!);
  // weighing something up is a question about it, not about an outcome
  if ((m = s.match(/^(?:what (?:are|is) )?(?:the )?(?:potential |main )?(?:benefits and (?:risks|harms|drawbacks|costs)|risks and benefits|pros and cons|advantages and disadvantages) of (.+)$/i))) return one(m[1]!, null);
  if ((m = s.match(/^(?:what (?:are|is) )?(?:the )?safety of (.+)$/i))) return one(m[1]!, "safety");
  if ((m = s.match(/^(?:is|are) (.+?) safe(?: (?:to (?:eat|use|take|drink)|for (?:humans|people|consumption|health)))?$/i))) return one(m[1]!, "safety");
  if ((m = s.match(/^(?:how (?:do|does) )?(?:compare |the difference(?:s)? between |differences? between )(.+?) (?:and|with|to|versus|vs\.?) (.+?)(?: (?:for|in terms of|on|as|regarding) (.+))?$/i))) return two(m[1]!, m[2]!, m[3] ?? null);
  if ((m = s.match(/^how (?:do|does) (.+?) compare (?:with|to|against) (.+?)(?: (?:for|in terms of|on|as|regarding|when it comes to) (.+))?$/i))) return two(m[1]!, m[2]!, m[3] ?? null);
  if ((m = s.match(/^how (?:do|does) (.+?) and (.+?) compare(?: (?:for|in terms of|on|as|regarding) (.+))?$/i))) return two(m[1]!, m[2]!, m[3] ?? null);
  if ((m = s.match(/^(?:which is (?:better|worse|safer|cheaper|more \w+)[,:]? )(.+?) or (.+?)(?: (?:for|in terms of|on) (.+))?$/i))) return two(m[1]!, m[2]!, m[3] ?? null);
  if ((m = s.match(/^(?:is |are )?(.+?) (?:versus|vs\.?|compared (?:with|to)|(?:better|worse|safer|cheaper) than) (.+?)(?: (?:for|in terms of|on) (.+))?$/i))) return two(m[1]!.replace(/^(is|are) /i, ""), m[2]!, m[3] ?? null);
  if ((m = s.match(/^(?:is|are) (.+?) (?:better|worse|safer|healthier|cheaper) for (.+?) than (.+)$/i))) return two(m[1]!, m[3]!, m[2]!);
  if ((m = s.match(/^(?:is|are) (.+?) (?:good|bad|safe|healthy|unhealthy|harmful|beneficial)(?: (?:for|to) (?:you|us|people|humans|adults|your health|health))?$/i))) return one(m[1]!, "health");
  if ((m = s.match(/^(?:do|does|are|is|can|will) (.+?) (?:produce|emit|cause|create|generate|use|need|require|have|cost|consume)s? (?:fewer|less|more|lower|higher|smaller|greater) (.+?) than (.+)$/i))) return two(m[1]!, m[3]!, m[2]!);
  if ((m = s.match(/^(.+?),? and (?:its|their) (?:effects?|impacts?|influence) (?:on|upon) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/(?:effectiveness|efficacy|ability|success|use) of (.+?) (?:at|in|for|to) (?:reducing|reduce|lowering|lower|cutting|cut|improving|improve|increasing|increase|preventing|prevent|treating|treat|managing|manage|boosting|boost) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:how )?(?:do |does |is |are )?(.+?) (?:relates?|related|linked|connected|associated|tied|correlated?) (?:to|with) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:how |whether )?(?:do|does|can) (.+?) have (?:an?|any) (?:\w+ )?(?:effect|impact|influence) on (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/(?:effects?|impacts?|influences?|consequences?) of (.+?) (?:on|upon|for) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/(?:relationship|association|link|connection|correlation) between (.+?) and (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/(?:health )?(?:benefits?|risks?|harms?) of (.+?) (?:for|on|to|in) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(.+?)(?:'s|s') (?:effects?|impacts?|influence) (?:on|upon) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(new RegExp(`^(?:how |whether |if )?(?:do|does|can|could|will|would|might|did|has|have)\\s+(.+?)\\s+(?:really |actually |significantly )?${VERB}\\s+(.+)$`, "i")))) return one(m[1]!, m[2]!);
  if ((m = s.match(new RegExp(`^(?:how |whether )?(.+?)\\s+(?:affects|impacts|influences|causes|reduces|increases|improves|prevents|lowers|raises|affect|impact)\\s+(.+)$`, "i")))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:is|are) (.+?) (?:good|bad|safe|healthy|unhealthy|harmful|beneficial|effective|helpful) (?:for|to|in treating|at treating|at|against) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:is|are) (.+?) (?:linked|associated|related) (?:to|with) (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:the )?(.+?) (?:effects?|impacts?) on (.+)$/i))) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(.+?) (?:and|for) (?:its |their )?(?:effects? on |impacts? on |risk of )?(.+)$/i)) && contentWords(m[1]!).length <= 3 && contentWords(m[2]!).length <= 4) return one(m[1]!, m[2]!);
  if ((m = s.match(/^(?:the )?(?:(health) )?(?:effects|impacts|risks|benefits|consequences) of (.+)$/i))) return one(m[2]!, m[1] ?? null);
  return one(s, null);
}

export function readQuestion(question: string): Query {
  const flat = question.replace(/\s+/g, " ").trim();
  // a long question is an ask among context: the sentence that reads most like a request for findings
  const parts_ = flat.split(/(?<=[.?!])\s+/);
  const asking = (s: string) =>
    (/\?$/.test(s) ? 2 : 0) + (/\b(research|evidence|studies|literature|findings)\b/i.test(s) ? 3 : 0) + (/\b(summari[sz]e|synthesi[sz]e|whether|effects?|impacts?|affects?|compare|what|how|does|do|is|are|why)\b/i.test(s) ? 1 : 0);
  const ask = parts_.reduce((best, s) => (asking(s) > asking(best) ? s : best), parts_[0]!);
  // searches and patterns work on a short topic, however long the sentence is
  const topic = topicOf(ask.slice(0, 300));
  const parts = split(comparative(topic));
  let subject = parts.subject.map((s) => concept(s.replace(/^(the )?history of (the )?/i, ""))).filter((c): c is Concept => c !== null);
  let outcome = parts.outcome ? concept(parts.outcome.replace(/\s+(risk|rates?|incidence)$/i, "").replace(/^(the )?(risk|incidence|rates?|levels?) of /i, "").replace(/^(reduc\w+|increas\w+|lower\w*|improv\w+|rais\w+|prevent\w*|caus\w+) (?=\w)/i, "").replace(/^(treating|preventing|managing|improving|reducing|the treatment of|the prevention of) /i, "").replace(/^(the |your |a person's |human |our |global |overall )/i, ""), true) : null;
  if (!subject.length) subject = [{ label: topic, terms: contentWords(topic).length ? contentWords(topic).slice(0, 4) : words(topic).slice(0, 4) }];
  // an unsplit topic made of many words is searched as separate words, any most of which may match
  if (!parts.outcome && !parts.comparison && subject.length === 1) {
    const w = contentWords(subject[0]!.label);
    const known = SYNONYMS.filter(([re]) => re.test(subject[0]!.label));
    if (!known.length && w.length <= 3) subject[0]!.loose = true;
    else {
      // "metformin longevity" and "creatine cognition": the second is the outcome though no verb says so
      const aim = known.find(([re]) => /heart|blood pressure|weight|cogniti|mortality|longevity|sleep|diabetes|cancer|mental health|cholesterol/i.test(re.source));
      if (aim && known.length === 1 && !outcome) {
        const others = contentWords(subject[0]!.label.replace(aim[0], " "));
        if (others.length && others.length <= 3) {
          const kindOfIt = subject[0]!.label.match(new RegExp(`\\b(lung|breast|cervical|colorectal|colon|prostate|skin|liver|gastric|bladder|pancreatic|ovarian) ${aim[0].source}`, "i"))?.[0];
          outcome = kindOfIt ? { label: kindOfIt, terms: [kindOfIt], loose: true } : { label: subject[0]!.label.match(aim[0])![0], terms: aim[1], loose: true };
          const acting = kindOfIt ? others.filter((w) => !kindOfIt.toLowerCase().includes(w)) : others;
          subject = [{ label: acting.join(" "), terms: [acting.join(" ")], loose: true }];
        }
      }
      if (subject.length === 1 && !(outcome && aim)) {
      let rest = subject[0]!.label;
      const found = known.map(([re, terms]) => {
        const label = rest.match(re)?.[0] ?? terms[0]!;
        rest = rest.replace(re, " ");
        return { label, terms };
      });
      subject = [...found, ...contentWords(rest).map((x) => ({ label: x, terms: [x] }))].slice(0, 5);
      }
    }
  }
  // "health" alone names no outcome: any study of the subject's bearing on people counts
  let lens: RegExp | null = null;
  if (outcome && /^(human |public |people's |the )?health$/i.test(outcome.label)) lens = /\b(health\w*|humans?|diseases?|patients?|toxic\w*|mortality|cancer|cardiovascular)\b/i;
  if (outcome && /^safety$/i.test(outcome.label)) lens = /\b(safe\w*|health\w*|risks?|harm\w*|toxic\w*|adverse)\b/i;
  if (outcome && (lens || !outcome.terms.length)) outcome = null;
  // "cardiovascular risk" is shown as asked, and read as something where lower is better
  if (outcome && parts.outcome && /\s(risk|incidence)$/i.test(parts.outcome)) outcome.label = `${outcome.label} ${parts.outcome.match(/(risk|incidence)$/i)![0]}`;
  // "teenagers' sleep" is found by studies of sleep, whoever's it is
  const whose = outcome?.label.match(/^(?:teenagers?|adolescents?|children|adults?|workers?|employees?|students?|people)(?:'s|')? (.+)$/i)?.[1];
  if (outcome && whose) outcome.terms = concept(whose, true)?.terms ?? outcome.terms;
  if (outcome) {
    outcome.loose = true;
    // "collaboration and innovation" is reached by a source about either
    const sides = outcome.label.split(/\s+(?:and|or)\s+/);
    if (sides.length === 2 && sides.every((x) => x.split(" ").length <= 2) && outcome.terms.length === 1) outcome.terms = sides;
  }
  for (const c of subject) if (c.terms.length === 1 && contentWords(c.label).length > 2) c.loose = true;
  const about = outcome?.label ?? "";
  // "coffee and heart health" asks which way it goes even without a verb
  const directional = (!parts.comparison && !!outcome && HEALTH.test(flat)) || !/^\s*why\b/i.test(ask) && /\b(effects?|affects?|impacts?|influences?|causes?|reduc\w+|increas\w+|improv\w+|prevent\w*|lower\w*|raises?|help\w*|harm\w*|benefi\w+|good for|bad for|safe\w*|link(s|ed)?|association|associated|relationship|risk)\b/i.test(ask) && !/^\s*(what (causes|caused)|why)\b/i.test(ask);
  const latest = /\b(latest|recent|newest|current|state of the art|advances?|breakthroughs?|this year|20[23]\d)\b/i.test(flat);
  const verb = ask.match(/\b(reduc\w*|lower\w*|cut(s)?|decreas\w*|prevent\w*|protect\w*|improv\w*|help\w*|boost\w*|benefi\w+|good for|effective|increas\w*|rais\w*|caus\w*|harm\w*|hurt\w*|worsen\w*|damag\w*|impair\w*|bad for|kill\w*)\b/i)?.[0].toLowerCase();
  const bad = BAD.test(about) && !/\b(health|loss)\b/i.test(about);
  const counted = QUANTITY.test(about) || (!!outcome && !BAD.test(about) && !GOOD.test(about) && !HEALTH.test(about));
  let asked: Query["asked"] = null;
  if (verb && outcome && /^\W*(do|does|is|are|can|will|would|could|has|have|did)\b/i.test(ask.trim().replace(FRAMING, ""))) {
    const downward = /^(reduc|lower|cut|decreas|prevent|protect)/.test(verb);
    const upward = /^(increas|rais|caus)/.test(verb);
    if (counted) asked = downward ? "down" : upward || /^(boost|improv)/.test(verb) ? "up" : null;
    else if (downward) asked = bad ? "favourable" : "unfavourable";
    else if (upward) asked = bad ? "unfavourable" : "favourable";
    else asked = /^(harm|hurt|worsen|damag|impair|bad|kill)/.test(verb) ? "unfavourable" : "favourable";
  }
  return {
    asked,
    howMuch: /\bhow (much|many|far|fast|high|big|large)\b|\bby (the year )?(20|21)\d\d\b/i.test(flat),
    year: flat.match(/\bby (?:the year )?((?:20|21)\d\d)\b/i)?.[1] ?? null,
    topic,
    subject,
    outcome,
    comparison: parts.comparison && subject.length === 2,
    weighing: !outcome && /\b(benefits|risks|pros|cons|advantages|disadvantages|safety|safe|consensus)\b/i.test(ask),
    why: /^\s*why\b|\bwhat (caused|causes|led to)\b|\bcauses? of\b|\breasons? for\b/i.test(ask),
    directional,
    health: HEALTH.test(flat),
    lens,
    technical: TECHNICAL.test(flat),
    latest,
    reference:
      (!outcome && !/\b(stud(y|ies)|research|evidence|literature|meta-analys\w+|trials?)\b/i.test(flat) && /\b(benefits and|pros and cons|advantages and|safety of|consensus)\b/i.test(ask)) ||
      /\b(state of (the )?research|theories|explanations for|hypotheses)\b/i.test(flat) ||
      !/\b(stud(y|ies)|research|evidence|literature|meta-analys\w+|trials?)\b/i.test(flat) &&
      !latest &&
      !/\b(benefits?|risks?|pros|cons|safety|safe|consensus)\b/i.test(flat) &&
      (/\b(histor\w+|empire|ancient|medieval|century|dynasty)\b/i.test(flat) || (!outcome && /\b(histor\w+|empire|war|revolution|ancient|medieval|century|dynasty|invention|invented|founded|origins?|biography|theory of|difference between|how (do|does) .+ works?|what (is|are|was|were)|who (is|was|were)|when (did|was)|why (did|was|do|does|is|are))\b/i.test(flat)) || (!outcome && parts.comparison && !directional)),
    polarity: BAD.test(about) && !/\b(health|loss)\b/i.test(about) ? "bad" : GOOD.test(about) ? "good" : "neutral",
    // anything else measured, like rainfall or house prices, goes up or down and is not good or bad in itself
    quantity: QUANTITY.test(about) || (!!outcome && !BAD.test(about) && !GOOD.test(about) && !HEALTH.test(about)),
  };
}

const holds = (term: string, text: string) => (/^[A-Z]{2,4}s?$/.test(term) ? new RegExp(`\\b${term}s?\\b`).test(text) : phrase(term).test(text));

export const matches = (c: Concept, text: string): boolean => c.terms.some((t) => holds(t, text) || (!!c.loose && words(t).length > 1 && words(t).every((w) => holds(w, text))));
