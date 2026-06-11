import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { z, ZodError } from 'zod';
import { errorResult, type AnyToolDefinition, type ToolResult } from './tool.js';
import { toInputSchema } from './schema.js';

export interface ToolkitServerOptions {
  name: string;
  version: string;
  tools: AnyToolDefinition[];
}

/**
 * A thin façade over the MCP SDK `Server`. It owns a registry of
 * {@link ToolDefinition}s and wires up the two requests every MCP tool server
 * must answer — `tools/list` and `tools/call` — so each server module only has
 * to declare its tools.
 *
 * The class also exposes {@link listTools} and {@link callTool} so tests can
 * drive the exact same handler code path without standing up a transport. This
 * is the key design decision that makes every server offline-testable: the SDK
 * request handlers are written *in terms of* these public methods.
 */
export class ToolkitServer {
  readonly name: string;
  readonly version: string;
  private readonly tools = new Map<string, AnyToolDefinition>();
  private readonly server: Server;

  constructor(options: ToolkitServerOptions) {
    this.name = options.name;
    this.version = options.version;

    for (const tool of options.tools) {
      if (this.tools.has(tool.name)) {
        throw new Error(`Duplicate tool name: ${tool.name}`);
      }
      this.tools.set(tool.name, tool);
    }

    this.server = new Server(
      { name: this.name, version: this.version },
      { capabilities: { tools: {} } },
    );

    this.server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: this.listTools(),
    }));

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      // Our ToolResult is a structural subset of the SDK's CallToolResult; the
      // SDK's union additionally allows a long-running "task" variant we don't
      // use, so we assert the result type at this single boundary.
      return this.callTool(name, args ?? {}) as Promise<{
        content: Array<{ type: 'text'; text: string }>;
        isError?: boolean;
      }>;
    });
  }

  /** The tool metadata served to MCP clients via `tools/list`. */
  listTools(): Array<{
    name: string;
    description: string;
    inputSchema: ReturnType<typeof toInputSchema>;
  }> {
    return [...this.tools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: toInputSchema(tool.schema),
    }));
  }

  /** Names of the registered tools, in insertion order. */
  toolNames(): string[] {
    return [...this.tools.keys()];
  }

  /**
   * Validate `args` against the named tool's Zod schema and invoke its handler.
   * Validation failures and thrown errors are converted into an error
   * `ToolResult` (`isError: true`) rather than propagated, matching MCP's
   * convention that tool-level failures are reported in-band so the model can
   * see and react to them.
   */
  async callTool(name: string, args: unknown): Promise<ToolResult> {
    const tool = this.tools.get(name);
    if (!tool) {
      return errorResult(`Unknown tool: ${name}`);
    }

    let parsed: unknown;
    try {
      parsed = tool.schema.parse(args ?? {});
    } catch (err) {
      if (err instanceof ZodError) {
        return errorResult(`Invalid arguments for ${name}: ${formatZodError(err)}`);
      }
      return errorResult(`Invalid arguments for ${name}: ${String(err)}`);
    }

    try {
      return await tool.execute(parsed);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return errorResult(`${name} failed: ${message}`);
    }
  }

  /** Connect the underlying SDK server to a transport (e.g. stdio). */
  async connect(transport: Transport): Promise<void> {
    await this.server.connect(transport);
  }

  /** Close the underlying SDK server. */
  async close(): Promise<void> {
    await this.server.close();
  }
}

function formatZodError(err: ZodError): string {
  return err.issues
    .map((issue) => {
      const path = issue.path.length ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

// Re-export z so server modules can `import { z } from '../../core/index.js'`
// if they prefer a single import surface.
export { z };
