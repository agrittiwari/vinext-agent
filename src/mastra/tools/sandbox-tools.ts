import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import type { Sandbox } from '@daytonaio/sdk'

export interface SkillMetadata {
  name: string
  description: string
  path: string
}

export function createMastraSandboxTools(
  sandbox: Sandbox,
  sessionId: string,
  skills: SkillMetadata[]
) {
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

  const readFile = createTool({
    id: 'readFile',
    description: 'Read a file from the sandbox filesystem',
    inputSchema: z.object({
      path: z.string().describe('The path to the file to read'),
    }),
    execute: async ({ context }) => {
      return await readFileFn(context.path)
    },
  })

  const bash = createTool({
    id: 'bash',
    description: 'Execute a bash command in the sandbox',
    inputSchema: z.object({
      command: z.string().describe('The bash command to execute'),
    }),
    execute: async ({ context }) => {
      return await execFn(context.command)
    },
  })

  const loadSkill = createTool({
    id: 'loadSkill',
    description: 'Load a skill to get specialized instructions',
    inputSchema: z.object({
      name: z.string().describe('The skill name to load'),
    }),
    execute: async ({ context }) => {
      const skill = skills.find(s => s.name.toLowerCase() === context.name.toLowerCase())
      if (!skill) {
        return { error: `Skill '${context.name}' not found` }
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
    readFile,
    bash,
    loadSkill,
    readFileFn,
    readdirFn,
    execFn,
  }
}

function stripFrontmatter(content: string): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return match ? content.slice(match[0].length).trim() : content.trim()
}
