/**
 * The HTTP boundary for the web-research server. Every network access goes
 * through this interface, so the server is fully testable with an injected mock
 * — no real sockets, no API keys. The production implementation wraps the
 * global `fetch`.
 */
export interface FetchResponse {
  status: number;
  /** Final URL after redirects (or the requested URL if none). */
  url: string;
  contentType: string;
  body: string;
}

export interface Fetcher {
  fetch(url: string, init?: { signal?: AbortSignal }): Promise<FetchResponse>;
}

export interface HttpFetcherOptions {
  /** Per-request timeout in milliseconds. Defaults to 15s. */
  timeoutMs?: number;
  /** User-Agent header to send. */
  userAgent?: string;
  /** Maximum bytes of body to read. Defaults to 5 MiB. */
  maxBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_UA = 'mcp-toolkit-web-research/0.1';

/**
 * A {@link Fetcher} backed by the global `fetch` with a timeout and a body-size
 * cap. This is the only part of the server that touches the network, and it is
 * never exercised by the test suite.
 */
export class HttpFetcher implements Fetcher {
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly maxBytes: number;

  constructor(options: HttpFetcherOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.userAgent = options.userAgent ?? DEFAULT_UA;
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  }

  async fetch(url: string): Promise<FetchResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await globalThis.fetch(url, {
        signal: controller.signal,
        headers: { 'user-agent': this.userAgent, accept: 'text/html,text/plain,*/*' },
        redirect: 'follow',
      });
      const buf = await res.arrayBuffer();
      const sliced = buf.byteLength > this.maxBytes ? buf.slice(0, this.maxBytes) : buf;
      const body = new TextDecoder('utf-8', { fatal: false }).decode(sliced);
      return {
        status: res.status,
        url: res.url || url,
        contentType: res.headers.get('content-type') ?? '',
        body,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
