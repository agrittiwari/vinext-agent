import { createTool } from '@mastra/core/tools'
import z from 'zod'
import { Daytona, Sandbox } from '@daytonaio/sdk'

const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal'

function getDaytonaClient(): Daytona {
  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    throw new Error('DAYTONA_API_KEY environment variable is required')
  }

  return new Daytona({ apiKey, organizationId, apiUrl })
}

async function getSandboxById(sandboxId: string): Promise<Sandbox> {
  const daytona = getDaytonaClient()
  return await daytona.get(sandboxId)
}

export const createSandbox = createTool({
  id: 'createSandbox',
  description: 'Create a sandbox for PDF generation and code execution',
  inputSchema: z.object({
    name: z.string().optional().describe('Custom sandbox name'),
    labels: z.record(z.string()).optional().describe('Custom sandbox labels'),
  }),
  outputSchema: z
    .object({
      sandboxId: z.string().describe('The ID of the created sandbox'),
      previewUrl: z.string().describe('The preview URL for the sandbox'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed sandbox creation'),
      }),
    ),
  execute: async ({ name, labels }) => {
    try {
      const daytona = getDaytonaClient()
      const sandbox = await daytona.create({
        snapshot: snapshotName,
        public: true,
        name: name || `skill-agent-${Date.now()}`,
        labels,
        autoDeleteInterval: 300,
      })

      await sandbox.waitUntilStarted(300)

      const preview = await sandbox.getSignedPreviewUrl(80, 86400)

      return {
        sandboxId: sandbox.id,
        previewUrl: preview.url,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const readFile = createTool({
  id: 'readFile',
  description: 'Read a file from the sandbox filesystem',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to read from'),
    path: z.string().describe('The path to the file to read'),
  }),
  outputSchema: z
    .object({
      content: z.string().describe('The content of the file'),
      path: z.string().describe('The path of the file that was read'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed file read'),
      }),
    ),
  execute: async ({ sandboxId, path }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const result = await sandbox.process.executeCommand(`cat "${path}"`)
      return {
        content: result.result,
        path,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const writeFile = createTool({
  id: 'writeFile',
  description: 'Write content to a file in the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to write to'),
    path: z.string().describe('The path where the file should be written'),
    content: z.string().describe('The content to write to the file'),
  }),
  outputSchema: z
    .object({
      success: z.boolean().describe('Whether the file was written successfully'),
      path: z.string().describe('The path where the file was written'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed file write'),
      }),
    ),
  execute: async ({ sandboxId, path, content }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const escapedContent = content.replace(/'/g, "'\\''")
      await sandbox.process.executeCommand(`mkdir -p "$(dirname "${path}")" && cat > "${path}" << 'SKILL_EOF'\n${escapedContent}\nSKILL_EOF`)
      return {
        success: true,
        path,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const writeFiles = createTool({
  id: 'writeFiles',
  description: 'Write multiple files to the sandbox at once',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to write to'),
    files: z
      .array(
        z.object({
          path: z.string().describe('The path where the file should be written'),
          data: z.string().describe('The content to write to the file'),
        }),
      )
      .describe('Array of files to write'),
  }),
  outputSchema: z
    .object({
      success: z.boolean().describe('Whether all files were written successfully'),
      filesWritten: z.array(z.string()).describe('Array of file paths that were written'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed files write'),
      }),
    ),
  execute: async ({ sandboxId, files }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const written: string[] = []

      for (const file of files) {
        const escapedContent = file.data.replace(/'/g, "'\\''")
        await sandbox.process.executeCommand(`mkdir -p "$(dirname "${file.path}")" && cat > "${file.path}" << 'SKILL_EOF'\n${escapedContent}\nSKILL_EOF`)
        written.push(file.path)
      }

      return {
        success: true,
        filesWritten: written,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const listFiles = createTool({
  id: 'listFiles',
  description: 'List files and directories in a path within the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to list files from'),
    path: z.string().default('/').describe('The directory path to list files from'),
  }),
  outputSchema: z
    .object({
      files: z.array(
        z.object({
          name: z.string().describe('The name of the file or directory'),
          path: z.string().describe('The full path of the file or directory'),
          isDirectory: z.boolean().describe('Whether this is a directory'),
        }),
      ),
      path: z.string().describe('The path that was listed'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed file listing'),
      }),
    ),
  execute: async ({ sandboxId, path }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const result = await sandbox.process.executeCommand(`ls -la "${path}"`)
      const lines = result.result.split('\n').slice(1)
      const files = []

      for (const line of lines) {
        if (!line.trim()) continue
        const parts = line.split(/\s+/)
        const permissions = parts[0]
        const name = parts.slice(8).join(' ')
        if (name === '.' || name === '..') continue
        files.push({
          name,
          path: path === '/' ? `/${name}` : `${path}/${name}`,
          isDirectory: permissions.startsWith('d'),
        })
      }

      return {
        files,
        path,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const deleteFile = createTool({
  id: 'deleteFile',
  description: 'Delete a file or directory from the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to delete from'),
    path: z.string().describe('The path to the file or directory to delete'),
  }),
  outputSchema: z
    .object({
      success: z.boolean().describe('Whether the file was deleted successfully'),
      path: z.string().describe('The path that was deleted'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed file deletion'),
      }),
    ),
  execute: async ({ sandboxId, path }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      await sandbox.process.executeCommand(`rm -rf "${path}"`)
      return {
        success: true,
        path,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const createDirectory = createTool({
  id: 'createDirectory',
  description: 'Create a directory in the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to create directory in'),
    path: z.string().describe('The path where the directory should be created'),
  }),
  outputSchema: z
    .object({
      success: z.boolean().describe('Whether the directory was created successfully'),
      path: z.string().describe('The path where the directory was created'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed directory creation'),
      }),
    ),
  execute: async ({ sandboxId, path }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      await sandbox.process.executeCommand(`mkdir -p "${path}"`)
      return {
        success: true,
        path,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const runCommand = createTool({
  id: 'runCommand',
  description: 'Run a shell command in the sandbox',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to run command in'),
    command: z.string().describe('The shell command to execute'),
    workingDirectory: z.string().optional().describe('The working directory for command execution'),
    timeoutSeconds: z.number().optional().describe('Maximum time in seconds to wait for command completion'),
  }),
  outputSchema: z
    .object({
      success: z.boolean().describe('Whether the command executed successfully'),
      exitCode: z.number().describe('The exit code of the command'),
      stdout: z.string().describe('The standard output from the command'),
      stderr: z.string().describe('The standard error from the command'),
      command: z.string().describe('The command that was executed'),
      executionTime: z.number().describe('How long the command took in milliseconds'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed command execution'),
      }),
    ),
  execute: async ({ sandboxId, command, workingDirectory, timeoutSeconds }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const startTime = Date.now()

      const execCommand = workingDirectory ? `cd "${workingDirectory}" && ${command}` : command
      const result = await sandbox.process.executeCommand(execCommand, undefined, undefined, timeoutSeconds)

      const executionTime = Date.now() - startTime

      return {
        success: result.exitCode === 0,
        exitCode: result.exitCode || 0,
        stdout: result.result || '',
        stderr: '',
        command,
        executionTime,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

export const loadSkill = createTool({
  id: 'loadSkill',
  description: 'Load a skill to get specialized instructions for PDF generation',
  inputSchema: z.object({
    sandboxId: z.string().describe('The sandbox ID to load skill from'),
    name: z.string().describe('The skill name to load (e.g., pdf-generator)'),
  }),
  outputSchema: z
    .object({
      skillDirectory: z.string().describe('The directory containing the skill'),
      content: z.string().describe('The skill instructions'),
    })
    .or(
      z.object({
        error: z.string().describe('The error from a failed skill load'),
      }),
    ),
  execute: async ({ sandboxId, name }) => {
    try {
      const sandbox = await getSandboxById(sandboxId)
      const skillDir = `/home/daytona/skills/${name}`
      const skillFile = `${skillDir}/SKILL.md`

      const result = await sandbox.process.executeCommand(`cat "${skillFile}"`)
      const content = result.result
      const body = stripFrontmatter(content)

      return {
        skillDirectory: skillDir,
        content: body,
      }
    } catch (e) {
      return {
        error: JSON.stringify(e),
      }
    }
  },
})

function stripFrontmatter(content: string): string {
  const match = content.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)
  return match ? content.slice(match[0].length).trim() : content.trim()
}
