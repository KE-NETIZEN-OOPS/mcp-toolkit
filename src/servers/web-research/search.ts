import type { Fetcher } from './fetcher.js';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * The search boundary. Real search engines require an API key and network, so
 * the server depends only on this interface. Tests inject a fixed-result
 * provider; production code can implement it against any SERP API.
 */
export interface SearchProvider {
  search(query: string, limit: number): Promise<SearchResult[]>;
}

/**
 * A {@link SearchProvider} that queries DuckDuckGo's HTML endpoint through the
 * shared {@link Fetcher} and parses anchor results. This is provided as a
 * realistic default; it is exercised by no test (it would need the network),
 * which is exactly why search sits behind an interface.
 */
export class DuckDuckGoSearchProvider implements SearchProvider {
  constructor(private readonly fetcher: Fetcher) {}

  async search(query: string, limit: number): Promise<SearchResult[]> {
    const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await this.fetcher.fetch(endpoint);
    return parseDuckDuckGoHtml(res.body, limit);
  }
}

/**
 * Parse DuckDuckGo HTML SERP markup into results. Exported so it can be unit
 * tested with a captured/synthetic HTML fixture (no network).
 */
export function parseDuckDuckGoHtml(html: string, limit: number): SearchResult[] {
  const results: SearchResult[] = [];
  const anchorRe = /<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = anchorRe.exec(html)) && results.length < limit) {
    const url = decodeURIComponent(extractRedirectTarget(m[1] ?? ''));
    const title = stripTags(m[2] ?? '').trim();
    if (url && title) {
      results.push({ title, url, snippet: '' });
    }
  }
  return results;
}

function extractRedirectTarget(href: string): string {
  // DuckDuckGo wraps targets like //duckduckgo.com/l/?uddg=<encoded-url>
  const uddg = /[?&]uddg=([^&]+)/.exec(href);
  if (uddg && uddg[1]) return uddg[1];
  return href;
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
}
