import { tool } from 'ai'
import { z } from 'zod'
import type { Sandbox } from '@daytonaio/sdk'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyTool = any

export interface SandboxTools {
  readFile: AnyTool
  bash: AnyTool
  bashStream: AnyTool
  loadSkill: AnyTool
  readFileFn: (path: string) => Promise<string>
  readdirFn: (path: string) => Promise<{ name: string; isDirectory: boolean }[]>
  execFn: (command: string) => Promise<{ stdout: string; stderr: string }>
}

export function createSandboxTools(
  sandbox: Sandbox,
  sessionId: string,
  skills: Array<{ name: string; description: string; path: string }>
): SandboxTools {
  // Filesystem helpers
  const readFileFn = async (path: string): Promise<string> => {
    const result = await sandbox.process.executeCommand(`cat "${path}"`)
    return result.result
  }

  const readdirFn = async (path: string): Promise<{ name: string; isDirectory: boolean }[]> => {
    const result = await sandbox.process.executeCommand(`ls -la "${path}"`)
    const lines = result.result.split('\n').slice(1)
    const entries = []
    for (const line of lines) {
      if (!line.trim()) continue
      const parts = line.split(/\s+/)
      const permissions = parts[0]
      const name = parts.slice(8).join(' ')
      if (name === '.' || name === '..') continue
      entries.push({
        name,
        isDirectory: permissions.startsWith('d'),
      })
    }
    return entries
  }

  const execFn = async (command: string): Promise<{ stdout: string; stderr: string }> => {
    const cmdResult = await sandbox.process.executeSessionCommand(sessionId, {
      command,
      runAsync: false,
    })
    return {
      stdout: cmdResult.stdout || cmdResult.output || '',
      stderr: cmdResult.stderr || '',
    }
  }

  const execWithStreaming = async (
    command: string,
    onStdout?: (data: string) => void,
    onStderr?: (data: string) => void
  ): Promise<{ stdout: string; stderr: string; cmdId: string }> => {
    const cmdResult = await sandbox.process.executeSessionCommand(sessionId, {
      command,
      runAsync: true,
    })

    const cmdId = cmdResult.cmdId || ''

    if (onStdout || onStderr) {
      const logsPromise = sandbox.process.getSessionCommandLogs(
        sessionId,
        cmdId,
        (stdout: string) => onStdout?.(stdout),
        (stderr: string) => onStderr?.(stderr)
      )
      logsPromise.catch(err => console.error('Log streaming error:', err))
    }

    return {
      stdout: cmdResult.stdout || '',
      stderr: cmdResult.stderr || '',
      cmdId,
    }
  }

  // Tools
  const readFileTool = tool({
    description: 'Read a file from the sandbox filesystem',
    inputSchema: z.object({ path: z.string() }),
    execute: async ({ path }) => readFileFn(path),
  })

  const bashTool = tool({
    description: 'Execute a bash command in the sandbox',
    inputSchema: z.object({ command: z.string() }),
    execute: async ({ command }) => execFn(command),
  })

  const bashStreamTool = tool({
    description: 'Execute a bash command with real-time log streaming',
    inputSchema: z.object({
      command: z.string(),
      streamLogs: z.boolean().optional().default(true),
    }),
    execute: async ({ command, streamLogs }) => {
      if (streamLogs) {
        const result = await execWithStreaming(
          command,
          (stdout) => console.log('[STREAM STDOUT]', stdout),
          (stderr) => console.log('[STREAM STDERR]', stderr)
        )
        return {
          stdout: result.stdout,
          stderr: result.stderr,
          cmdId: result.cmdId,
          message: `Command started. Stream logs via /api/sandbox-logs?sandboxId=${sandbox.id}&cmdId=${result.cmdId}`,
        }
      }
      return execFn(command)
    },
  })

  const loadSkillTool = tool({
    description: 'Load a skill to get specialized instructions',
    inputSchema: z.object({
      name: z.string().describe('The skill name to load'),
    }),
    execute: async ({ name }) => {
      const skill = skills.find(s => s.name.toLowerCase() === name.toLowerCase())
      if (!skill) {
        return { error: `Skill '${name}' not found` }
      }

      const skillFile = `${skill.path}/SKILL.md`
      const content = await readFileFn(skillFile)
      const body = stripFrontmatter(content)

      return {
        skillDirectory: skill.path,
        content: body,
      }
    },
  })

  return {
    readFile: readFileTool,
    bash: bashTool,
    bashStream: bashStreamTool,
    loadSkill: loadSkillTool,
    readFileFn,
    readdirFn,
    execFn,
  }
}

function stripFrontmatter(content: string): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return match ? content.slice(match[0].length).trim() : content.trim()
}
