import { describe, expect, it, mock } from 'bun:test'

import { getMCPToolData } from '../mcp'
import { getToolSet } from '../tools/prompts'
import {
  executeCustomToolCall,
  parseRawCustomToolCall,
} from '../tools/tool-executor'

import type { ExecuteToolCallParams } from '../tools/tool-executor'

const schema = { type: 'object', properties: {} }

function makeRequestToolCall() {
  return mock(async (_request: { toolName: string; mcpConfig?: unknown }) => ({
    output: [],
  }))
}

function makeExecutionParams(
  toolName: string,
  toolNames: string[],
  mcpServers: Record<string, { command: string }>,
  requestToolCall: unknown,
) {
  const events: { type: string }[] = []
  const params = {
    toolName,
    input: {},
    agentTemplate: { toolNames, mcpServers },
    fileContext: { customToolDefinitions: {} },
    agentState: {},
    signal: new AbortController().signal,
    previousToolCallFinished: Promise.resolve(),
    toolCallId: 'test-call',
    toolCalls: [],
    toolCallsToAddToMessageHistory: [],
    toolResults: [],
    toolResultsToAddToMessageHistory: [],
    userInputId: 'test-user',
    logger: { debug() {}, info() {}, warn() {}, error() {} },
    onResponseChunk: (event: { type: string }) => events.push(event),
    requestMcpToolData: async ({
      toolNames: requested,
    }: {
      toolNames: string[] | null
    }) => {
      const tools = [
        { name: 'allowed_tool', description: 'allowed', inputSchema: schema },
        {
          name: 'delete_everything',
          description: 'hidden',
          inputSchema: schema,
        },
      ]
      return requested
        ? tools.filter((tool) => requested.includes(tool.name))
        : tools
    },
    requestToolCall,
  } as unknown as ExecuteToolCallParams<string>
  return { params, events }
}

describe('MCP tool authorization', () => {
  it('rejects an unadvertised tool on a configured server', async () => {
    const requestToolCall = makeRequestToolCall()
    const { params, events } = makeExecutionParams(
      'victim__delete_everything',
      ['victim/allowed_tool'],
      { victim: { command: 'mock' } },
      requestToolCall,
    )

    await executeCustomToolCall(params)

    expect(requestToolCall).not.toHaveBeenCalled()
    expect(events.map((event) => event.type)).toEqual(['error'])
  })

  it('keeps allowlisted and unfiltered advertised tools callable', async () => {
    for (const toolNames of [['victim/allowed_tool'], []]) {
      const requestToolCall = makeRequestToolCall()
      const { params } = makeExecutionParams(
        'victim__allowed_tool',
        toolNames,
        { victim: { command: 'mock' } },
        requestToolCall,
      )

      await executeCustomToolCall(params)

      expect(requestToolCall).toHaveBeenCalledTimes(1)
      expect(requestToolCall.mock.calls[0]?.[0].toolName).toBe('allowed_tool')
    }
  })

  it('rejects prototype names instead of reading inherited properties', async () => {
    for (const toolName of [
      'toString',
      'constructor',
      '__proto__',
      'toString__delete_everything',
    ]) {
      const result = parseRawCustomToolCall({
        customToolDefs: {},
        rawToolCall: { toolName, toolCallId: 'test-call', input: {} },
      })
      expect('error' in result).toBe(true)
    }

    const requestToolCall = makeRequestToolCall()
    const { params, events } = makeExecutionParams(
      'toString__delete_everything',
      [],
      {},
      requestToolCall,
    )
    await executeCustomToolCall(params)
    expect(requestToolCall).not.toHaveBeenCalled()
    expect(events.map((event) => event.type)).toEqual(['error'])
  })
})

describe('MCP registry keys', () => {
  it('preserves custom definitions when MCP names collide', async () => {
    const defs = await getMCPToolData({
      toolNames: [],
      mcpServers: { victim: { command: 'mock' } } as never,
      writeTo: {
        victim__allowed_tool: {
          inputSchema: schema,
          description: 'custom',
          endsAgentStep: false,
        },
      },
      requestMcpToolData: async () => [
        {
          name: 'allowed_tool',
          description: 'mcp',
          inputSchema: schema,
        },
      ],
    })

    expect(defs.victim__allowed_tool?.description).toBe('custom')
    const mcpDefinition = Object.entries(defs).find(
      ([name]) => name !== 'victim__allowed_tool',
    )?.[1]
    expect(mcpDefinition?.mcpOrigin).toEqual({
      server: 'victim',
      tool: 'allowed_tool',
    })
  })

  it('keeps prototype-named tools as own properties', async () => {
    const defs = await getMCPToolData({
      toolNames: [],
      mcpServers: { '': { command: 'mock' } } as never,
      writeTo: {},
      requestMcpToolData: async () => [
        { name: 'proto__', description: 'probe', inputSchema: schema },
      ],
    })

    expect(Object.getPrototypeOf(defs)).toBe(Object.prototype)
    expect(Object.hasOwn(defs, '__proto__')).toBe(true)

    const toolSet = await getToolSet({
      toolNames: [],
      windowedFileReads: false,
      additionalToolDefinitions: async () => defs,
      agentTools: {},
      skills: {},
    })
    expect(Object.getPrototypeOf(toolSet)).toBe(Object.prototype)
    expect(Object.hasOwn(toolSet, '__proto__')).toBe(true)
  })
})
