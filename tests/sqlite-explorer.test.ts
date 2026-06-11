import { describe, it, expect, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import {
  createSqliteExplorerServer,
  assertReadOnlySelect,
  SqlGuardError,
  type SqliteDatabase,
} from '../src/servers/sqlite-explorer/index.js';
import type { ToolkitServer } from '../src/core/index.js';

/**
 * Build an in-memory better-sqlite3 database seeded with a tiny schema, wrapped
 * in the SqliteDatabase interface. This is real SQLite — only the connection is
 * created by the test, via the injected opener.
 */
function makeInMemoryDb(): SqliteDatabase {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT);
    CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total REAL);
    INSERT INTO users (id, name, email) VALUES (1, 'Ada', 'ada@example.com'), (2, 'Linus', NULL);
    INSERT INTO orders (id, user_id, total) VALUES (1, 1, 9.99), (2, 1, 4.50), (3, 2, 100.0);
    CREATE VIEW user_totals AS SELECT user_id, SUM(total) AS spent FROM orders GROUP BY user_id;
  `);
  return {
    query: (sql) => db.prepare(sql).all() as Record<string, unknown>[],
    close: () => db.close(),
  };
}

function parse(text: string): any {
  return JSON.parse(text);
}

describe('assertReadOnlySelect', () => {
  it('accepts a plain SELECT', () => {
    expect(assertReadOnlySelect('SELECT * FROM users')).toBe('SELECT * FROM users');
  });
  it('accepts a WITH ... SELECT (CTE)', () => {
    expect(() => assertReadOnlySelect('WITH x AS (SELECT 1) SELECT * FROM x')).not.toThrow();
  });
  it('accepts a trailing semicolon', () => {
    expect(() => assertReadOnlySelect('SELECT 1;')).not.toThrow();
  });
  it.each(['INSERT INTO users VALUES (3)', 'update users set name=1', 'DELETE FROM users', 'DROP TABLE users', 'PRAGMA table_info(users)'])(
    'rejects non-SELECT: %s',
    (sql) => {
      expect(() => assertReadOnlySelect(sql)).toThrow(SqlGuardError);
    },
  );
  it('rejects stacked statements', () => {
    expect(() => assertReadOnlySelect('SELECT 1; DROP TABLE users')).toThrow(/single statement/);
  });
  it('is not fooled by a forbidden keyword inside a string literal', () => {
    expect(() => assertReadOnlySelect("SELECT 'please do not delete me' AS note")).not.toThrow();
  });
  it('is not fooled by a comment containing a keyword', () => {
    expect(() => assertReadOnlySelect('SELECT 1 -- drop everything')).not.toThrow();
  });
});

describe('sqlite-explorer server', () => {
  let server: ToolkitServer;

  beforeEach(() => {
    server = createSqliteExplorerServer({ open: () => makeInMemoryDb() });
  });

  it('requires a database to be opened first', async () => {
    const res = await server.callTool('list_tables', {});
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/No database is open/);
  });

  it('opens, lists tables and views', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('list_tables', {});
    const data = parse(res.content[0]!.text);
    const names = data.objects.map((o: any) => o.name);
    expect(names).toEqual(['orders', 'user_totals', 'users']);
  });

  it('describes a table schema', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('describe_table', { table: 'users' });
    const data = parse(res.content[0]!.text);
    const cols = data.columns.map((c: any) => c.name);
    expect(cols).toEqual(['id', 'name', 'email']);
    const name = data.columns.find((c: any) => c.name === 'name');
    expect(name.notnull).toBe(1);
  });

  it('errors on describing a non-existent table', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('describe_table', { table: 'ghosts' });
    expect(res.isError).toBe(true);
  });

  it('runs a read-only SELECT and returns rows', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('run_query', {
      sql: 'SELECT name FROM users ORDER BY id',
    });
    const data = parse(res.content[0]!.text);
    expect(data.rowCount).toBe(2);
    expect(data.rows).toEqual([{ name: 'Ada' }, { name: 'Linus' }]);
  });

  it('runs a CTE/join query against a view', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('run_query', {
      sql: 'SELECT u.name, t.spent FROM users u JOIN user_totals t ON t.user_id = u.id ORDER BY u.id',
    });
    const data = parse(res.content[0]!.text);
    expect(data.rows).toEqual([
      { name: 'Ada', spent: 14.49 },
      { name: 'Linus', spent: 100.0 },
    ]);
  });

  it('rejects a non-SELECT query through the tool', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('run_query', { sql: 'DELETE FROM users' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/Rejected query/);
  });

  it('re-opening replaces the previous connection', async () => {
    await server.callTool('open_database', { path: ':memory:' });
    const res = await server.callTool('open_database', { path: ':memory:' });
    expect(res.isError).toBeUndefined();
    const list = await server.callTool('list_tables', {});
    expect(list.isError).toBeUndefined();
  });
});
