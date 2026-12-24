/** One session per question: a shared deadline, a per-request timeout, one retry and polite spacing per host. */
export const USER_AGENT = "spillway/0.1 (https://telegraph-hub.belgiumcentral.cloudapp.azure.com/spillway)";

export interface HttpDeps {
  fetch: typeof fetch;
  budgetMs?: number;
  requestTimeoutMs?: number;
  spacingMs?: Record<string, number>;
  queueMs?: number;
}

export interface Http {
  text(url: string): Promise<string>;
  json(url: string): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Time left for this question. */
  left(): number;
}

// NCBI allows 3 requests a second without a key and arXiv asks for one every 3 seconds. The rest are politeness.
const SPACING: Record<string, number> = {
  "eutils.ncbi.nlm.nih.gov": 500,
  "export.arxiv.org": 3100,
  "api.crossref.org": 250,
  "www.ebi.ac.uk": 120,
  "en.wikipedia.org": 150,
  "api.openalex.org": 250,
};

// Crossref's public pool and arXiv allow one request at a time from a caller.
const ONE_AT_A_TIME = new Set(["api.crossref.org", "export.arxiv.org"]);

class HttpStatus extends Error {
  status: number;
  constructor(status: number, url: string) {
    super(`HTTP ${status} from ${new URL(url).host}`);
    this.status = status;
  }
}

export function createHttpFactory(deps: HttpDeps) {
  const spacing = deps.spacingMs ?? SPACING;
  const next = new Map<string, number>();
  const cache = new Map<string, { at: number; body: string }>();
  /** A host that answered 429 or 403 is left alone for a while. */
  const resting = new Map<string, number>();
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  /** The last request to each one-at-a-time host, which the next waits for. */
  const busy = new Map<string, Promise<unknown>>();

  return function session(): Http {
    const deadline = Date.now() + (deps.budgetMs ?? 27_000);

    async function text(url: string): Promise<string> {
      const only = new URL(url).host;
      if (!ONE_AT_A_TIME.has(only)) return request(url);
      // wait a turn, but not so long that one slow answer holds every question behind it
      let gaveUp = false;
      let started = () => {};
      const turn = (busy.get(only) ?? Promise.resolve()).then(() => {
        if (gaveUp) throw new Error(`${only} is busy`);
        started();
        return request(url);
      });
      busy.set(only, turn.catch(() => {}));
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => ((gaveUp = true), reject(new Error(`${only} is busy`))), deps.queueMs ?? 9_000);
        started = () => clearTimeout(timer);
        turn.then(resolve, reject).finally(() => clearTimeout(timer));
      });
    }

    async function request(url: string): Promise<string> {
      const hit = cache.get(url);
      if (hit && Date.now() - hit.at < 3_600_000) return hit.body;
      const host = new URL(url).host;
      if (Date.now() < (resting.get(host) ?? 0)) throw new HttpStatus(429, url);
      let last: unknown = new Error(`no time left for ${host}`);
      for (let attempt = 0; attempt < 2; attempt++) {
        const slot = Math.max(Date.now(), next.get(host) ?? 0);
        // a queue longer than the question can wait for is not joined, so it does not grow without end
        if (deadline - slot < 1_000) break;
        next.set(host, slot + (spacing[host] ?? 50));
        if (slot > Date.now()) await wait(slot - Date.now());
        try {
          const res = await deps.fetch(url, {
            headers: { "user-agent": USER_AGENT, accept: "application/json, application/xml;q=0.9" },
            signal: AbortSignal.timeout(Math.max(1, Math.min(deps.requestTimeoutMs ?? 11_000, deadline - Date.now()))),
          });
          if (res.status === 429 || res.status === 403) resting.set(host, Date.now() + Math.min(300, Number(res.headers.get("retry-after")) || 60) * 1000);
          if (!res.ok) throw new HttpStatus(res.status, url);
          const body = await res.text();
          if (cache.size > 400) cache.clear();
          cache.set(url, { at: Date.now(), body });
          return body;
        } catch (e) {
          last = e;
          // only a timeout, a dropped connection or a 5xx is worth a second try
          if (e instanceof HttpStatus && e.status < 500) break;
        }
      }
      throw last;
    }

    return { text, json: async (url) => JSON.parse(await text(url)), left: () => deadline - Date.now() };
  };
}
