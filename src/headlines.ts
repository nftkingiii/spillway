export type Headline = { company: string; ticker: string; date: string; headline: string; url: string };

/** Recent ASX announcement headlines for a company. The feed holds only the newest few. */
export type Headlines = (ticker: string) => Promise<{ date: string; headline: string }[]>;

const sydney = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Sydney", year: "numeric", month: "2-digit", day: "2-digit" });
export const sydneyDay = (at: Date): string => sydney.format(at);

export function liveHeadlines(): Headlines {
  const held = new Map<string, { at: number; value: Promise<{ date: string; headline: string }[]> }>();
  return (ticker) => {
    const hit = held.get(ticker);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.value;
    const value = (async () => {
      const res = await fetch(`https://asx.api.markitdigital.com/asx-research/1.0/companies/${ticker.toLowerCase()}/announcements`, {
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) throw new Error(`ASX announcements returned ${res.status}`);
      const body = (await res.json()) as { data?: { items?: { date: string; headline: string }[] } };
      return (body.data?.items ?? []).map((i) => ({ date: sydneyDay(new Date(i.date)), headline: i.headline }));
    })();
    held.set(ticker, { at: Date.now(), value });
    value.catch(() => held.delete(ticker));
    return value;
  };
}
