import { z } from 'zod';
import {
  ToolkitServer,
  defineTool,
  errorResult,
  jsonResult,
} from '../../core/index.js';
import type { Fetcher } from './fetcher.js';
import { extractReadableText } from './extract.js';
import type { SearchProvider } from './search.js';

export interface WebResearchOptions {
  /** Injected HTTP boundary. Tests pass a mock; production wraps `fetch`. */
  fetcher: Fetcher;
  /** Optional search backend. If omitted, the `search` tool reports it is unconfigured. */
  search?: SearchProvider;
  /** Cap on extracted characters returned to the model. Defaults to 20000. */
  maxChars?: number;
}

const DEFAULT_MAX_CHARS = 20_000;

/**
 * Build a {@link ToolkitServer} for web research:
 *
 * - `fetch_url` — fetch a URL and return readable text + title (via the injected
 *   {@link Fetcher})
 * - `search`    — run a query through the injected {@link SearchProvider}
 *
 * Both network-touching capabilities are injected, so the entire server is
 * exercisable in tests with deterministic fakes.
 */
export function createWebResearchServer(options: WebResearchOptions): ToolkitServer {
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;

  const fetchUrl = defineTool({
    name: 'fetch_url',
    description:
      'Fetch a URL over HTTP(S) and return its readable text content and title. HTML is reduced to plain text.',
    schema: z.object({
      url: z.string().url().describe('Absolute http(s) URL to fetch.'),
    }),
    async execute({ url }) {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return errorResult(`Unsupported protocol: ${parsed.protocol}`);
      }
      const res = await options.fetcher.fetch(url);
      if (res.status >= 400) {
        return errorResult(`Fetch failed with HTTP ${res.status} for ${res.url}`);
      }

      const isHtml = res.contentType.includes('html') || /<html[\s>]/i.test(res.body);
      const { title, text } = isHtml
        ? extractReadableText(res.body)
        : { title: null, text: res.body };

      const truncated = text.length > maxChars;
      return jsonResult({
        url: res.url,
        status: res.status,
        contentType: res.contentType,
        title,
        truncated,
        text: truncated ? text.slice(0, maxChars) : text,
      });
    },
  });

  const search = defineTool({
    name: 'search',
    description:
      'Search the web for a query and return a ranked list of results (title, url, snippet).',
    schema: z.object({
      query: z.string().min(1).describe('Search query.'),
      limit: z.number().int().min(1).max(20).default(5).describe('Max results to return.'),
    }),
    async execute({ query, limit }) {
      if (!options.search) {
        return errorResult(
          'Search is not configured for this server (no SearchProvider injected).',
        );
      }
      const results = await options.search.search(query, limit);
      return jsonResult({ query, count: results.length, results });
    },
  });

  return new ToolkitServer({
    name: 'web-research',
    version: '0.1.0',
    tools: [fetchUrl, search],
  });
}
