import { Agent } from '@mastra/core/agent'
import { createMastraSandboxTools, type SkillMetadata } from '../tools/sandbox-tools'
import { Daytona } from '@daytonaio/sdk'

const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal'

function parseFrontmatter(content: string) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match?.[1]) throw new Error('No frontmatter found')
  const lines = match[1].split('\n')
  const result: Record<string, string> = {}
  for (const line of lines) {
    const colonIndex = line.indexOf(':')
    if (colonIndex > 0) {
      const key = line.slice(0, colonIndex).trim()
      const value = line.slice(colonIndex + 1).trim().replace(/^["']|["']$/g, '')
      result[key] = value
    }
  }
  if (!result.name || !result.description) {
    throw new Error('Missing name or description in frontmatter')
  }
  return result as { name: string; description: string }
}

async function discoverSkills(
  readFile: (path: string) => Promise<string>,
  readdir: (path: string) => Promise<{ name: string; isDirectory: boolean }[]>,
  directories: string[]
): Promise<SkillMetadata[]> {
  const skills: SkillMetadata[] = []
  const seenNames = new Set<string>()

  for (const dir of directories) {
    let entries: { name: string; isDirectory: boolean }[]
    try {
      entries = await readdir(dir)
    } catch {
      continue
    }

    for (const entry of entries) {
      if (!entry.isDirectory) continue

      const skillDir = `${dir}/${entry.name}`
      const skillFile = `${skillDir}/SKILL.md`

      try {
        const content = await readFile(skillFile)
        const frontmatter = parseFrontmatter(content)

        if (seenNames.has(frontmatter.name)) continue
        seenNames.add(frontmatter.name)

        skills.push({
          name: frontmatter.name,
          description: frontmatter.description,
          path: skillDir,
        })
      } catch {
        continue
      }
    }
  }
  return skills
}

function buildSkillsPrompt(skills: SkillMetadata[]): string {
  const skillsList = skills
    .map(s => `- ${s.name}: ${s.description}`)
    .join('\n')

  return `
## Available Skills
${skillsList}

Use the \`loadSkill\` tool to load a skill when the user's request
would benefit from specialized instructions.
`
}

export async function createSkillAgent(sandboxId?: string) {
  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    throw new Error('Missing DAYTONA_API_KEY')
  }

  const daytona = new Daytona({ apiKey, organizationId, apiUrl })

  let sandbox
  if (sandboxId) {
    sandbox = await daytona.get(sandboxId)
  } else {
    sandbox = await daytona.create({
      snapshot: snapshotName,
      public: true,
      name: `skill-agent-${Date.now()}`,
      autoDeleteInterval: 300,
    })
  }

  await sandbox.waitUntilStarted(300)

  const sessionId = `session-${Date.now()}`
  await sandbox.process.createSession(sessionId)

  // Create initial tools for skill discovery
  const initialTools = createMastraSandboxTools(sandbox, sessionId, [])
  const skills = await discoverSkills(initialTools.readFileFn, initialTools.readdirFn, [
    '/home/daytona/skills/pdf-generator',
  ])

  // Recreate tools with discovered skills
  const sandboxTools = createMastraSandboxTools(sandbox, sessionId, skills)
  const systemPrompt = `
You are a helpful coding assistant with access to PDF processing skills.
When the user asks about PDF generation, manipulation, or extraction, use the loadSkill tool to get detailed instructions.
Then use the bash tool to execute commands and readFile tool to read files.
${buildSkillsPrompt(skills)}
`

  const agent = new Agent({
    id: 'skill-agent',
    name: 'Skill Agent',
    instructions: systemPrompt,
    model: {
      id: 'openai/gpt-4o',
    },
    tools: {
      readFile: sandboxTools.readFile,
      bash: sandboxTools.bash,
      loadSkill: sandboxTools.loadSkill,
    },
  })

  return {
    agent,
    sandbox,
    sessionId,
    previewUrl: await sandbox.getSignedPreviewUrl(80, 86400),
  }
}
