import type { z } from 'zod';

/**
 * The structured result an MCP tool returns. Mirrors the shape the MCP SDK
 * expects from a tool handler: a list of content blocks plus an optional
 * `isError` flag. We keep our own narrow type so server handlers can be tested
 * directly, without constructing an SDK request/response pair.
 */
export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
}

/**
 * A fully-defined tool: a name, a human/LLM-readable description, a Zod schema
 * describing (and validating) its input, and an `execute` function whose input
 * is statically typed to the parsed schema output.
 */
export interface ToolDefinition<TSchema extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string;
  description: string;
  schema: TSchema;
  execute: (input: z.infer<TSchema>) => ToolResult | Promise<ToolResult>;
}

/**
 * Define a tool. This is the single authoring entry point used by every server
 * in the toolkit. It is intentionally an identity-with-inference helper: it does
 * no work at runtime beyond returning the definition, but it ties the `execute`
 * argument type to `z.infer<TSchema>` so handlers get full type safety.
 */
export function defineTool<TSchema extends z.ZodTypeAny>(
  def: ToolDefinition<TSchema>,
): ToolDefinition<TSchema> {
  return def;
}

/**
 * A tool whose specific schema type has been erased, suitable for storing in a
 * heterogeneous registry. `defineTool` preserves full typing for authors; the
 * server registry holds `AnyToolDefinition`s.
 *
 * We declare `execute` with an `any` input here (rather than `z.infer<...>`) so
 * that a precisely-typed `ToolDefinition<SomeZodObject>` is assignable to it —
 * the per-tool `execute` is contravariant in its argument, which otherwise
 * blocks assignment to `ToolDefinition<z.ZodTypeAny>`.
 */
export interface AnyToolDefinition {
  name: string;
  description: string;
  schema: z.ZodTypeAny;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  execute: (input: any) => ToolResult | Promise<ToolResult>;
}

/** Convenience constructors for the two result shapes handlers need. */
export function textResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }] };
}

export function errorResult(text: string): ToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

/** Serialize a value as a pretty JSON text block. */
export function jsonResult(value: unknown): ToolResult {
  return textResult(JSON.stringify(value, null, 2));
}
