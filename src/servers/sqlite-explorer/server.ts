import { z } from 'zod';
import {
  ToolkitServer,
  defineTool,
  errorResult,
  jsonResult,
  textResult,
} from '../../core/index.js';
import type { DatabaseOpener, SqliteDatabase } from './db.js';
import { assertReadOnlySelect, SqlGuardError } from './sql-guard.js';

export interface SqliteExplorerOptions {
  /**
   * Opens a database from a path. Sync or async. Tests inject one that returns
   * an in-memory database; production uses {@link openBetterSqlite}.
   */
  open: DatabaseOpener | ((path: string) => Promise<SqliteDatabase>);
}

const MAX_ROWS = 1000;

/**
 * Build a {@link ToolkitServer} exposing read-only SQLite exploration tools:
 *
 * - `open_database`   — open a DB file (one open connection at a time)
 * - `list_tables`     — list user tables and views
 * - `describe_table`  — column schema for a table via PRAGMA table_info
 * - `run_query`       — execute a single read-only SELECT (capped at 1000 rows)
 *
 * State (the active connection) lives in this closure, so each constructed
 * server is independent — ideal for both a long-lived stdio process and a
 * fresh-per-test instance.
 */
export function createSqliteExplorerServer(options: SqliteExplorerOptions): ToolkitServer {
  let db: SqliteDatabase | null = null;
  let openPath: string | null = null;

  const requireDb = (): SqliteDatabase => {
    if (!db) {
      throw new Error('No database is open. Call open_database first.');
    }
    return db;
  };

  const openDatabase = defineTool({
    name: 'open_database',
    description:
      'Open a SQLite database file (read-only). Replaces any currently open database. Must be called before listing tables or running queries.',
    schema: z.object({
      path: z.string().min(1).describe('Filesystem path to the SQLite database file.'),
    }),
    async execute({ path }) {
      if (db) {
        db.close();
        db = null;
        openPath = null;
      }
      db = await options.open(path);
      openPath = path;
      return textResult(`Opened database at ${path} (read-only).`);
    },
  });

  const listTables = defineTool({
    name: 'list_tables',
    description: 'List all user tables and views in the open database.',
    schema: z.object({}),
    execute() {
      const rows = requireDb().query(
        "SELECT name, type FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      return jsonResult({ database: openPath, objects: rows });
    },
  });

  const describeTable = defineTool({
    name: 'describe_table',
    description: 'Describe the column schema of a table or view (name, type, nullability, primary key).',
    schema: z.object({
      table: z.string().min(1).describe('Name of the table or view to describe.'),
    }),
    execute({ table }) {
      const conn = requireDb();
      // Validate the table exists to give a clean error and avoid leaking
      // PRAGMA syntax through an injectable name. PRAGMA does not accept bound
      // parameters, so we look the name up against sqlite_master first and only
      // then interpolate the verified, identifier-safe name.
      const found = conn.query(
        "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'sqlite_%'",
      ) as Array<{ name: string }>;
      const match = found.find((r) => r.name === table);
      if (!match) {
        return errorResult(`No such table or view: ${table}`);
      }
      const columns = conn.query(`PRAGMA table_info("${table.replace(/"/g, '""')}")`);
      return jsonResult({ table, columns });
    },
  });

  const runQuery = defineTool({
    name: 'run_query',
    description:
      'Run a single read-only SELECT query against the open database. Non-SELECT statements (INSERT/UPDATE/DELETE/DDL/PRAGMA) are rejected. Results are capped at 1000 rows.',
    schema: z.object({
      sql: z.string().min(1).describe('A single SELECT (or WITH ... SELECT) statement.'),
    }),
    execute({ sql }) {
      const conn = requireDb();
      let safe: string;
      try {
        safe = assertReadOnlySelect(sql);
      } catch (err) {
        if (err instanceof SqlGuardError) {
          return errorResult(`Rejected query: ${err.message}`);
        }
        throw err;
      }
      const rows = conn.query(safe);
      const truncated = rows.length > MAX_ROWS;
      return jsonResult({
        rowCount: Math.min(rows.length, MAX_ROWS),
        truncated,
        rows: truncated ? rows.slice(0, MAX_ROWS) : rows,
      });
    },
  });

  return new ToolkitServer({
    name: 'sqlite-explorer',
    version: '0.1.0',
    tools: [openDatabase, listTables, describeTable, runQuery],
  });
}
