/**
 * Guards that ensure the SQLite explorer can only run a single, read-only
 * `SELECT` (or `WITH ... SELECT`) statement. This is the security boundary of
 * the server: the underlying connection is *also* opened read-only, but we
 * reject dangerous SQL up front so the model gets a clear error instead of a
 * driver-level one.
 */

const FORBIDDEN_KEYWORDS = [
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'CREATE',
  'ALTER',
  'REPLACE',
  'TRUNCATE',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'VACUUM',
  'REINDEX',
  'GRANT',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
];

export class SqlGuardError extends Error {}

/**
 * Strip SQL comments (`-- line` and `/* block *​/`) and string/identifier
 * literals so keyword scanning cannot be fooled by, e.g., a column literally
 * named "drop" or a comment containing "DELETE".
 */
function stripCommentsAndLiterals(sql: string): string {
  let out = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];

    // line comment
    if (c === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') i++;
      continue;
    }
    // block comment
    if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
      i += 2;
      out += ' ';
      continue;
    }
    // single-quoted string literal
    if (c === "'") {
      i++;
      while (i < n) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
          continue;
        }
        if (sql[i] === "'") {
          i++;
          break;
        }
        i++;
      }
      out += ' ';
      continue;
    }
    // double-quoted identifier
    if (c === '"') {
      i++;
      while (i < n) {
        if (sql[i] === '"' && sql[i + 1] === '"') {
          i += 2;
          continue;
        }
        if (sql[i] === '"') {
          i++;
          break;
        }
        i++;
      }
      out += ' ';
      continue;
    }

    out += c;
    i++;
  }
  return out;
}

/**
 * Validate that `sql` is a single read-only SELECT statement. Throws
 * {@link SqlGuardError} with a human-readable reason otherwise. Returns the
 * trimmed SQL on success.
 */
export function assertReadOnlySelect(sql: string): string {
  const trimmed = sql.trim();
  if (!trimmed) {
    throw new SqlGuardError('Query is empty.');
  }

  const cleaned = stripCommentsAndLiterals(trimmed);

  // Reject multiple statements. A trailing semicolon is allowed; anything with
  // non-whitespace after an internal semicolon is not.
  const withoutTrailing = cleaned.replace(/;\s*$/, '');
  if (withoutTrailing.includes(';')) {
    throw new SqlGuardError('Only a single statement is allowed.');
  }

  // Must start with SELECT or WITH (CTE feeding a SELECT).
  const firstToken = withoutTrailing.trimStart().split(/\s+/)[0]?.toUpperCase() ?? '';
  if (firstToken !== 'SELECT' && firstToken !== 'WITH') {
    throw new SqlGuardError(
      `Only SELECT queries are allowed (statement starts with "${firstToken}").`,
    );
  }

  // Scan remaining tokens for forbidden write/DDL keywords.
  const upper = withoutTrailing.toUpperCase();
  for (const kw of FORBIDDEN_KEYWORDS) {
    const re = new RegExp(`\\b${kw}\\b`);
    if (re.test(upper)) {
      throw new SqlGuardError(`Forbidden keyword "${kw}" is not allowed in a read-only query.`);
    }
  }

  return trimmed;
}
