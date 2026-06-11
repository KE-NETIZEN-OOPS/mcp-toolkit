/**
 * Dependency-free HTML → readable-text extraction. This is deliberately small
 * and predictable (so it is easy to test deterministically): it removes
 * non-content elements, collapses tags to whitespace, decodes the common HTML
 * entities, and normalizes runs of blank lines. It is not a full Readability
 * port — see the README "Scope" section.
 */

const DROP_ELEMENTS = ['script', 'style', 'noscript', 'template', 'svg', 'head'];

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  '#39': "'",
  '#34': '"',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, code: string) => {
    if (code[0] === '#') {
      const isHex = code[1] === 'x' || code[1] === 'X';
      const num = parseInt(code.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isFinite(num)) {
        try {
          return String.fromCodePoint(num);
        } catch {
          return whole;
        }
      }
      return whole;
    }
    const named = ENTITIES[code.toLowerCase()];
    return named ?? whole;
  });
}

export interface ExtractResult {
  title: string | null;
  text: string;
}

/** Extract the `<title>` (decoded, trimmed) if present. */
export function extractTitle(html: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!m) return null;
  const title = decodeEntities(m[1] ?? '').replace(/\s+/g, ' ').trim();
  return title || null;
}

/**
 * Convert an HTML document into readable plain text plus its title.
 */
export function extractReadableText(html: string): ExtractResult {
  const title = extractTitle(html);

  let working = html;

  // Remove whole dropped elements (including content).
  for (const tag of DROP_ELEMENTS) {
    const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    working = working.replace(re, ' ');
    // Self-closing / unclosed variants.
    working = working.replace(new RegExp(`<${tag}\\b[^>]*/?>`, 'gi'), ' ');
  }

  // Strip HTML comments.
  working = working.replace(/<!--[\s\S]*?-->/g, ' ');

  // Turn block-level boundaries into newlines so text doesn't run together.
  working = working.replace(
    /<\/(p|div|section|article|header|footer|li|tr|h[1-6]|blockquote|pre)\s*>/gi,
    '\n',
  );
  working = working.replace(/<br\s*\/?>/gi, '\n');

  // Remove all remaining tags.
  working = working.replace(/<[^>]+>/g, ' ');

  // Decode entities, then normalize whitespace.
  working = decodeEntities(working);

  const lines = working
    .split('\n')
    .map((line) => line.replace(/[ \t\f\v ]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  // Collapse consecutive identical-ish blank handling already done by filter.
  const text = lines.join('\n');

  return { title, text };
}
