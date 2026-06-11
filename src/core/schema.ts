import type { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

/**
 * A minimal JSON Schema object as consumed by MCP clients for a tool's
 * `inputSchema`. The MCP spec requires `type: "object"` at the top level.
 */
export interface JsonSchemaObject {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

/**
 * Convert a Zod object schema into the JSON Schema shape the MCP SDK expects for
 * a tool's `inputSchema`. We strip the `$ref`/`$schema` wrapper that
 * zod-to-json-schema emits by default (`target: 'jsonSchema7'`, inline) so the
 * result is a plain top-level object schema.
 */
export function toInputSchema(schema: z.ZodTypeAny): JsonSchemaObject {
  const json = zodToJsonSchema(schema, {
    $refStrategy: 'none',
    target: 'jsonSchema7',
  }) as Record<string, unknown>;

  // zodToJsonSchema adds a "$schema" key; drop it for a cleaner inputSchema.
  delete json.$schema;

  if (json.type !== 'object') {
    // MCP tool input schemas must be objects. If someone passes a non-object
    // schema, wrap it so the contract still holds.
    return {
      type: 'object',
      properties: { value: json },
      required: ['value'],
    };
  }

  return json as JsonSchemaObject;
}
