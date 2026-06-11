/**
 * The narrow database surface the SQLite explorer needs. Abstracting it behind
 * an interface keeps the server logic free of any one driver and lets tests run
 * against the same `better-sqlite3` engine in-memory (no temp files, no I/O
 * setup) — the read path is real SQLite, only the connection lifecycle is
 * controlled by the test.
 */
export interface SqliteDatabase {
  /** Run a read-only query and return the resulting rows. */
  query(sql: string): Record<string, unknown>[];
  /** Close the connection. */
  close(): void;
}

/**
 * Opens a SqliteDatabase given a file path. The explorer accepts one of these
 * so the path-to-connection step (the part that touches the filesystem) is
 * injectable; tests pass an opener that returns an in-memory database.
 */
export type DatabaseOpener = (path: string) => SqliteDatabase;

/**
 * Default opener backed by better-sqlite3, opened read-only. The dynamic import
 * keeps the native module off the hot path for consumers that inject their own
 * opener (e.g. tests) and avoids loading it at module-eval time.
 */
export async function openBetterSqlite(path: string): Promise<SqliteDatabase> {
  const { default: Database } = await import('better-sqlite3');
  const db = new Database(path, { readonly: true, fileMustExist: true });
  return {
    query(sql: string) {
      return db.prepare(sql).all() as Record<string, unknown>[];
    },
    close() {
      db.close();
    },
  };
}
