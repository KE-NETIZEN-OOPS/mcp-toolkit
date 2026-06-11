#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createWebResearchServer } from './server.js';
import { HttpFetcher } from './fetcher.js';
import { DuckDuckGoSearchProvider } from './search.js';

/**
 * stdio entry point for the web-research MCP server. Wires the real
 * `fetch`-backed {@link HttpFetcher} and a DuckDuckGo search provider.
 */
async function main(): Promise<void> {
  const fetcher = new HttpFetcher();
  const server = createWebResearchServer({
    fetcher,
    search: new DuckDuckGoSearchProvider(fetcher),
  });
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('web-research failed to start:', err);
  process.exit(1);
});
