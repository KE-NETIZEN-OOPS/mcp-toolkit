#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSchedulerServer } from './server.js';

/**
 * stdio entry point for the scheduler MCP server. Uses the real system clock.
 */
async function main(): Promise<void> {
  const server = createSchedulerServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('scheduler failed to start:', err);
  process.exit(1);
});
