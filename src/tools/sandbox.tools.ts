import { tool } from 'ai'
import { z } from 'zod'
import { Daytona, type Sandbox } from '@daytonaio/sdk'
import type { InterpreterContext } from '@daytonaio/toolbox-api-client'

const contextStore = new Map<string, InterpreterContext>()

const getDaytona = () => {
  return new Daytona({
    apiKey: process.env.DAYTONA_API_KEY!,
    organizationId: process.env.DAYTONA_ORG_ID,
    apiUrl: process.env.DAYTONA_API_URL || 'https://app.daytona.io/api',
  })
}

async function getSandbox(sandboxId: string): Promise<Sandbox> {
  const daytona = getDaytona()
  const sandboxes = await daytona.list()
  const sandbox = sandboxes.items?.find((s: Sandbox) => s.id === sandboxId)
  if (!sandbox) throw new Error(`Sandbox ${sandboxId} not found`)
  return sandbox
}

export const readFileTool = tool({
  description: 'Read a file from the sandbox filesystem',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    path: z.string().describe('The file path to read'),
  }),
  execute: async ({ sandboxId, path }) => {
    const sandbox = await getSandbox(sandboxId)
    const result = await sandbox.process.executeCommand(`cat "${path}"`)
    return { content: result.result }
  },
})

export const bashTool = tool({
  description: 'Execute a bash command in the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    command: z.string().describe('The bash command to execute'),
  }),
  execute: async ({ sandboxId, command }) => {
    const sandbox = await getSandbox(sandboxId)
    const result = await sandbox.process.executeSessionCommand('default', {
      command,
      runAsync: false,
    })
    return {
      stdout: result.stdout || result.output || '',
      stderr: result.stderr || '',
    }
  },
})

export const bashStreamTool = tool({
  description: 'Execute a bash command with real-time log streaming',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    command: z.string().describe('The bash command to execute'),
  }),
  execute: async ({ sandboxId, command }) => {
    const sandbox = await getSandbox(sandboxId)
    const cmdResult = await sandbox.process.executeSessionCommand('default', {
      command,
      runAsync: true,
    })

    const cmdId = cmdResult.cmdId || ''

    sandbox.process.getSessionCommandLogs(
      'default',
      cmdId,
      (stdout: string) => console.log('[STREAM STDOUT]', stdout),
      (stderr: string) => console.log('[STREAM STDERR]', stderr)
    ).catch((err: Error) => console.error('Log streaming error:', err))

    return {
      stdout: cmdResult.stdout || '',
      stderr: cmdResult.stderr || '',
      cmdId,
      message: `Command started. Stream logs via /api/sandbox-logs?sandboxId=${sandboxId}&cmdId=${cmdId}`,
    }
  },
})

export const runCodeTool = tool({
  description: 'Run code with stateful execution using the code interpreter. Variables persist within a context.',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    code: z.string().describe('The code to execute'),
    contextId: z.string().optional().describe('Context ID for stateful execution (variables persist within context)'),
  }),
  execute: async ({ sandboxId, code, contextId }) => {
    const sandbox = await getSandbox(sandboxId)

    const options: {
      context?: InterpreterContext
      onStdout?: (msg: { output: string }) => void
      onStderr?: (msg: { output: string }) => void
    } = {}

    if (contextId) {
      const ctx = contextStore.get(contextId)
      if (ctx) {
        options.context = ctx
      }
    }

    const stdoutChunks: string[] = []
    const stderrChunks: string[] = []
    options.onStdout = (msg: { output: string }) => {
      stdoutChunks.push(msg.output)
    }
    options.onStderr = (msg: { output: string }) => {
      stderrChunks.push(msg.output)
    }

    const result = await sandbox.codeInterpreter.runCode(code, options)
    return {
      stdout: result.stdout || stdoutChunks.join(''),
      stderr: result.stderr || stderrChunks.join(''),
      error: result.error || null,
    }
  },
})

export const createCodeContextTool = tool({
  description: 'Create an isolated context for stateful code execution',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
  }),
  execute: async ({ sandboxId }) => {
    const sandbox = await getSandbox(sandboxId)
    const ctx = await sandbox.codeInterpreter.createContext()
    const contextId = ctx.id
    contextStore.set(contextId, ctx)
    return { contextId }
  },
})

export const deleteCodeContextTool = tool({
  description: 'Delete a code execution context',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    contextId: z.string().describe('The context ID to delete'),
  }),
  execute: async ({ sandboxId, contextId }) => {
    const sandbox = await getSandbox(sandboxId)
    const ctx = contextStore.get(contextId)
    if (ctx) {
      await sandbox.codeInterpreter.deleteContext(ctx)
      contextStore.delete(contextId)
    }
    return { deleted: true }
  },
})

export const executeCommandTool = tool({
  description: 'Execute a shell command with working directory, timeout, and environment variable options',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    command: z.string().describe('The shell command to execute'),
    workingDir: z.string().optional().describe('Working directory (default: sandbox workdir)'),
    timeout: z.number().optional().describe('Timeout in seconds'),
    env: z.record(z.string()).optional().describe('Environment variables'),
  }),
  execute: async ({ sandboxId, command, workingDir, timeout, env }) => {
    const sandbox = await getSandbox(sandboxId)
    const result = await sandbox.process.executeCommand(
      command,
      workingDir || '.',
      env,
      timeout,
    )
    return {
      output: result.result,
      exitCode: result.exitCode,
    }
  },
})

export const loadSkillTool = tool({
  description: 'Load a skill to get specialized instructions from a SKILL.md file',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID'),
    skillPath: z.string().describe('The full path to the skill directory containing SKILL.md'),
  }),
  execute: async ({ sandboxId, skillPath }) => {
    const sandbox = await getSandbox(sandboxId)
    const result = await sandbox.process.executeCommand(`cat "${skillPath}/SKILL.md"`)
    const content = result.result
    const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
    return {
      content: match ? content.slice(match[0].length).trim() : content.trim(),
      path: skillPath,
    }
  },
})
