/**
 * mcp-toolkit — a suite of Model Context Protocol servers on a shared,
 * typed mini-framework.
 *
 * The `core` export is the framework (tool definitions, Zod→JSON Schema,
 * a server builder). The three server factories build ready-to-serve MCP
 * servers; each accepts injected boundaries (DB opener, fetcher, clock) so
 * they are fully testable offline.
 */
export * from './core/index.js';

export {
  createSqliteExplorerServer,
  type SqliteExplorerOptions,
  type SqliteDatabase,
  type DatabaseOpener,
  openBetterSqlite,
  assertReadOnlySelect,
  SqlGuardError,
} from './servers/sqlite-explorer/index.js';

export {
  createWebResearchServer,
  type WebResearchOptions,
  type Fetcher,
  type FetchResponse,
  HttpFetcher,
  type SearchProvider,
  type SearchResult,
  DuckDuckGoSearchProvider,
  parseDuckDuckGoHtml,
  extractReadableText,
  extractTitle,
} from './servers/web-research/index.js';

export {
  createSchedulerServer,
  type SchedulerOptions,
  type Clock,
  SystemClock,
  ManualClock,
  ReminderStore,
  type Reminder,
  type ReminderStatus,
} from './servers/scheduler/index.js';
