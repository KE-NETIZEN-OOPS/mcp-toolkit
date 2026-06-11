#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createSqliteExplorerServer } from './server.js';
import { openBetterSqlite } from './db.js';

/**
 * stdio entry point for the SQLite explorer MCP server. Wires the real
 * better-sqlite3 opener and serves over stdin/stdout, which is how MCP clients
 * (e.g. Claude Desktop) launch a local tool server.
 */
async function main(): Promise<void> {
  const server = createSqliteExplorerServer({ open: openBetterSqlite });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // The process stays alive while connected to the transport.
}

main().catch((err) => {
  console.error('sqlite-explorer failed to start:', err);
  process.exit(1);
});
