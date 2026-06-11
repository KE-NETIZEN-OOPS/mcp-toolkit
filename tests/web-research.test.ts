import { describe, it, expect } from 'vitest';
import {
  createWebResearchServer,
  extractReadableText,
  parseDuckDuckGoHtml,
  type Fetcher,
  type FetchResponse,
  type SearchProvider,
  type SearchResult,
} from '../src/servers/web-research/index.js';

/** A fully deterministic, offline fetcher driven by a fixed route table. */
class MockFetcher implements Fetcher {
  public calls: string[] = [];
  constructor(private readonly routes: Record<string, FetchResponse>) {}
  async fetch(url: string): Promise<FetchResponse> {
    this.calls.push(url);
    const r = this.routes[url];
    if (!r) throw new Error(`No mock route for ${url}`);
    return r;
  }
}

class MockSearch implements SearchProvider {
  public lastQuery?: string;
  constructor(private readonly results: SearchResult[]) {}
  async search(query: string, limit: number): Promise<SearchResult[]> {
    this.lastQuery = query;
    return this.results.slice(0, limit);
  }
}

describe('extractReadableText', () => {
  it('strips scripts/styles, extracts title, and collapses whitespace', () => {
    const html = `
      <html><head><title>  My &amp; Page  </title><style>.x{color:red}</style></head>
      <body>
        <script>var x = 'DELETE FROM users';</script>
        <h1>Hello</h1>
        <p>First   paragraph.</p>
        <p>Second &lt;paragraph&gt;.</p>
      </body></html>`;
    const { title, text } = extractReadableText(html);
    expect(title).toBe('My & Page');
    expect(text).toContain('Hello');
    expect(text).toContain('First paragraph.');
    expect(text).toContain('Second <paragraph>.');
    expect(text).not.toContain('DELETE FROM users');
    expect(text).not.toContain('color:red');
  });

  it('decodes numeric entities', () => {
    const { text } = extractReadableText('<p>caf&#233; &#x2014; ok</p>');
    expect(text).toContain('café — ok');
  });
});

describe('parseDuckDuckGoHtml', () => {
  it('parses result anchors and unwraps redirect targets', () => {
    const html = `
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa">Example A</a>
      <a class="result__a" href="https://example.org/b">Example <b>B</b></a>`;
    const results = parseDuckDuckGoHtml(html, 5);
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ title: 'Example A', url: 'https://example.com/a' });
    expect(results[1]).toMatchObject({ title: 'Example B', url: 'https://example.org/b' });
  });
});

describe('web-research server: fetch_url', () => {
  it('fetches and extracts readable text from HTML', async () => {
    const fetcher = new MockFetcher({
      'https://example.com/': {
        status: 200,
        url: 'https://example.com/',
        contentType: 'text/html; charset=utf-8',
        body: '<html><head><title>Doc</title></head><body><p>Body text here.</p></body></html>',
      },
    });
    const server = createWebResearchServer({ fetcher });
    const res = await server.callTool('fetch_url', { url: 'https://example.com/' });
    const data = JSON.parse(res.content[0]!.text);
    expect(data.title).toBe('Doc');
    expect(data.text).toContain('Body text here.');
    expect(fetcher.calls).toEqual(['https://example.com/']);
  });

  it('returns an error result on HTTP >= 400', async () => {
    const fetcher = new MockFetcher({
      'https://example.com/404': {
        status: 404,
        url: 'https://example.com/404',
        contentType: 'text/html',
        body: 'nope',
      },
    });
    const server = createWebResearchServer({ fetcher });
    const res = await server.callTool('fetch_url', { url: 'https://example.com/404' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/HTTP 404/);
  });

  it('rejects an invalid URL via schema validation', async () => {
    const fetcher = new MockFetcher({});
    const server = createWebResearchServer({ fetcher });
    const res = await server.callTool('fetch_url', { url: 'not-a-url' });
    expect(res.isError).toBe(true);
    expect(fetcher.calls).toEqual([]);
  });

  it('truncates text beyond maxChars', async () => {
    const long = 'x'.repeat(100);
    const fetcher = new MockFetcher({
      'https://example.com/long': {
        status: 200,
        url: 'https://example.com/long',
        contentType: 'text/plain',
        body: long,
      },
    });
    const server = createWebResearchServer({ fetcher, maxChars: 10 });
    const res = await server.callTool('fetch_url', { url: 'https://example.com/long' });
    const data = JSON.parse(res.content[0]!.text);
    expect(data.truncated).toBe(true);
    expect(data.text).toHaveLength(10);
  });
});

describe('web-research server: search', () => {
  it('returns results from the injected provider', async () => {
    const fetcher = new MockFetcher({});
    const search = new MockSearch([
      { title: 'R1', url: 'https://a.test', snippet: 's1' },
      { title: 'R2', url: 'https://b.test', snippet: 's2' },
    ]);
    const server = createWebResearchServer({ fetcher, search });
    const res = await server.callTool('search', { query: 'mcp', limit: 1 });
    const data = JSON.parse(res.content[0]!.text);
    expect(search.lastQuery).toBe('mcp');
    expect(data.count).toBe(1);
    expect(data.results[0].title).toBe('R1');
  });

  it('reports when search is not configured', async () => {
    const server = createWebResearchServer({ fetcher: new MockFetcher({}) });
    const res = await server.callTool('search', { query: 'x' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/not configured/);
  });
});
