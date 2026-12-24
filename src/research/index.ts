import type { Model } from "../gemini.ts";
import { createHttpFactory, type HttpDeps } from "./http.ts";
import { readQuestion } from "./question.ts";
import { openAlex, sourcesFor, type Doc } from "./sources.ts";
import { modelSynthesis, passagesFrom, suppliedPassages } from "./reader.ts";
import { readSupplied, synthesiseSupplied } from "./supplied.ts";
import { compose, nothing, read, type Result } from "./synth.ts";

export interface Deps extends HttpDeps {
  now?: () => Date;
  /** optional reader; without one, or when it gives nothing, the answer is extractive */
  model?: Model;
}

export function createResearch(deps: Deps) {
  const session = createHttpFactory(deps);
  return async function research(question: string) {
    const out = (r: Result) => ({ question, ...r, source_count: r.sources.length });
    // the whole answer stays within about a minute, well inside the node's 90 seconds
    const deadline = Date.now() + 60_000;
    const supplied = readSupplied(question);
    if (supplied) {
      const items = deps.model && supplied.items.every((i) => i.length >= 15) ? await modelSynthesis(deps.model, question, suppliedPassages(supplied), [], deadline) : null;
      return out(items ?? synthesiseSupplied(supplied));
    }

    const q = readQuestion(question);
    const year = (deps.now?.() ?? new Date()).getUTCFullYear();
    const http = session();
    const docs: Doc[] = [];
    const searched = new Set<string>();
    const failed = new Set<string>();
    const run = async (s: ReturnType<typeof openAlex>) => {
      try {
        docs.push(...(await s.run()));
        searched.add(s.name);
      } catch (e) {
        failed.add(s.name);
        console.warn(`${s.name}: ${e instanceof Error ? e.message : e}`);
      }
    };
    // Sources answer in any order, so they are gathered in the order asked for: the same replies give the same answer.
    const slots: Doc[][] = [];
    await Promise.all(
      sourcesFor(http, q, year).map(async (s, i) => {
        try {
          slots[i] = await s.run();
          searched.add(s.name);
        } catch (e) {
          failed.add(s.name);
          console.warn(`${s.name}: ${e instanceof Error ? e.message : e}`);
        }
      }),
    );
    docs.push(...slots.flatMap((d) => d ?? []));
    // the backup, only when the others found too little
    if (!q.reference && http.left() > 3_000 && read(docs, q, year).length < 2) await run(openAlex(http, q));
    const down = [...failed].filter((n) => !searched.has(n));
    try {
      const written = deps.model ? await modelSynthesis(deps.model, question, passagesFrom(docs, q, year), down, deadline) : null;
      if (written) return out(written);
      return out(compose(q, docs, year, [...searched], down));
    } catch (e) {
      // an abstract no one foresaw must not turn into a server error
      console.error(e);
      return out(nothing(q, [...searched], down));
    }
  };
}

export type Research = ReturnType<typeof createResearch>;
