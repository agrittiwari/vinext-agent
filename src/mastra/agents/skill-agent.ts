import { Agent } from '@mastra/core/agent'
import { Workspace, LocalFilesystem, LocalSandbox } from '@mastra/core/workspace'
import { DaytonaSandbox } from '../tools/daytona-sandbox'

export interface SkillAgentOptions {
  /** Use local sandbox instead of Daytona cloud */
  local?: boolean
  /** Custom workspace base path (local mode) */
  workspacePath?: string
  /** Daytona sandbox ID to connect to */
  sandboxId?: string
  /** Custom model ID */
  model?: string
}

function createWorkspace(options: SkillAgentOptions = {}): Workspace {
  if (options.local) {
    // Local development workspace
    const basePath = options.workspacePath || './workspace'
    return new Workspace({
      filesystem: new LocalFilesystem({ basePath }),
      sandbox: new LocalSandbox({ workingDirectory: basePath }),
      skills: ['/home/daytona/skills'],
    })
  }

  // Cloud Daytona workspace
  const daytonaSandbox = new DaytonaSandbox({
    sandboxId: options.sandboxId,
    snapshot: process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal',
    autoDeleteInterval: 300,
  })

  return new Workspace({
    sandbox: daytonaSandbox,
    skills: ['/home/daytona/skills'],
  })
}

const agentInstructions = `
# Mastra Skill Agent

You are a PDF processing assistant with access to sandbox tools for code execution and file management.

## Core Capabilities

You have access to workspace tools for:
- **Filesystem Operations**: Read, write, list, delete files and directories
- **Command Execution**: Run shell commands, build scripts, and install packages
- **Skills**: Load specialized instructions for PDF generation/manipulation

## Workflow

1. **Check Environment**: Use file tools to explore the workspace
2. **Load Skills**: Use skill tools to get PDF-specific instructions when needed
3. **Write Files**: Create necessary files using write_file tool
4. **Execute Code**: Run commands using execute_command tool
5. **Read Results**: Use read_file to verify outputs

## Best Practices

- Use appropriate timeouts for long-running operations
- Check file existence with list_files before operations when uncertain
- Provide clear, actionable error messages when operations fail
- Work within the sandbox environment - all operations are isolated

## Output Format

When completing a task, provide:
- A summary of what was accomplished
- Any relevant file paths or outputs
- Next steps if applicable
`

let currentAgent: Agent | null = null

export function createSkillAgent(options: SkillAgentOptions = {}): Agent {
  const modelId = options.model || process.env.MODEL || 'openai/gpt-4o'

  const workspace = createWorkspace(options)

  currentAgent = new Agent({
    id: 'skill-agent',
    name: 'Skill Agent',
    instructions: agentInstructions,
    model: {
      id: modelId as `${string}/${string}`,
    },
    workspace,
    defaultOptions: { maxSteps: 20 },
  })

  return currentAgent
}

// Export a default agent instance for cloud use
export const skillAgent = createSkillAgent()

// Export local agent factory
export const createLocalSkillAgent = (workspacePath?: string) =>
  createSkillAgent({ local: true, workspacePath })
