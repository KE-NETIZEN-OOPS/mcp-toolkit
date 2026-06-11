import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  ToolkitServer,
  defineTool,
  textResult,
  errorResult,
  jsonResult,
  toInputSchema,
} from '../src/core/index.js';

describe('toInputSchema', () => {
  it('produces a top-level object schema with properties and required', () => {
    const schema = z.object({
      name: z.string(),
      age: z.number().optional(),
    });
    const json = toInputSchema(schema);
    expect(json.type).toBe('object');
    expect(json.properties).toHaveProperty('name');
    expect(json.properties).toHaveProperty('age');
    expect(json.required).toEqual(['name']);
    expect(json).not.toHaveProperty('$schema');
  });

  it('wraps a non-object schema so the inputSchema is still an object', () => {
    const json = toInputSchema(z.string());
    expect(json.type).toBe('object');
    expect(json.required).toEqual(['value']);
  });
});

describe('ToolkitServer registration', () => {
  const echo = defineTool({
    name: 'echo',
    description: 'Echo a message back.',
    schema: z.object({ message: z.string() }),
    execute: ({ message }) => textResult(message),
  });

  it('lists registered tools with name, description, inputSchema', () => {
    const server = new ToolkitServer({ name: 't', version: '1', tools: [echo] });
    const tools = server.listTools();
    expect(tools).toHaveLength(1);
    expect(tools[0]?.name).toBe('echo');
    expect(tools[0]?.inputSchema.type).toBe('object');
    expect(server.toolNames()).toEqual(['echo']);
  });

  it('rejects duplicate tool names at construction', () => {
    expect(
      () => new ToolkitServer({ name: 't', version: '1', tools: [echo, echo] }),
    ).toThrow(/Duplicate tool name/);
  });
});

describe('ToolkitServer.callTool', () => {
  const server = new ToolkitServer({
    name: 't',
    version: '1',
    tools: [
      defineTool({
        name: 'add',
        description: 'Add two numbers.',
        schema: z.object({ a: z.number(), b: z.number() }),
        execute: ({ a, b }) => jsonResult({ sum: a + b }),
      }),
      defineTool({
        name: 'boom',
        description: 'Always throws.',
        schema: z.object({}),
        execute: () => {
          throw new Error('kaboom');
        },
      }),
    ],
  });

  it('validates args and runs the handler', async () => {
    const res = await server.callTool('add', { a: 2, b: 3 });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(res.content[0]!.text)).toEqual({ sum: 5 });
  });

  it('returns an error result for invalid args (no throw)', async () => {
    const res = await server.callTool('add', { a: 'x' });
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/Invalid arguments for add/);
  });

  it('returns an error result for an unknown tool', async () => {
    const res = await server.callTool('nope', {});
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/Unknown tool: nope/);
  });

  it('converts a thrown handler error into an error result', async () => {
    const res = await server.callTool('boom', {});
    expect(res.isError).toBe(true);
    expect(res.content[0]!.text).toMatch(/boom failed: kaboom/);
  });
});

describe('result helpers', () => {
  it('errorResult sets isError', () => {
    expect(errorResult('x').isError).toBe(true);
  });
  it('jsonResult pretty-prints', () => {
    expect(jsonResult({ a: 1 }).content[0]!.text).toBe('{\n  "a": 1\n}');
  });
});
