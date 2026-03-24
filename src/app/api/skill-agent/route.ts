
import { Daytona } from '@daytonaio/sdk'
import { generateText, LanguageModel, convertToModelMessages } from 'ai'
import { getModelClient, LLMModel, LLMModelConfig } from '@/lib/models'
import { registerSandbox, unregisterSandbox } from '@/app/api/sandbox-logs/route'
import { createSandboxTools } from '@/tools/sandbox.tools'

const sandboxTimeout = 10 * 60 * 1000 // 10 minute in ms

export const maxDuration = 300

// Use pre-built snapshot
const snapshotName = process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal';

interface SkillMetadata {
  name: string
  description: string
  path: string
}

async function discoverSkills(
  readFile: (path: string) => Promise<string>,
  readdir: (path: string) => Promise<{ name: string; isDirectory: boolean }[]>,
  directories: string[],
): Promise<SkillMetadata[]> {
  const skills: SkillMetadata[] = []
  const seenNames = new Set<string>()

  for (const dir of directories) {
    let entries: { name: string; isDirectory: boolean }[]
    try {
      entries = await readdir(dir)
    } catch {
      continue // Skip directories that don't exist
    }

    for (const entry of entries) {
      if (!entry.isDirectory) continue

      const skillDir = `${dir}/${entry.name}`
      const skillFile = `${skillDir}/SKILL.md`

      try {
        const content = await readFile(skillFile)
        const frontmatter = parseFrontmatter(content)

        // First skill with a given name wins (allows project overrides)
        if (seenNames.has(frontmatter.name)) continue
        seenNames.add(frontmatter.name)

        skills.push({
          name: frontmatter.name,
          description: frontmatter.description,
          path: skillDir,
        })
      } catch {
        continue // Skip skills without valid SKILL.md
      }
    }
  }
  return skills
}

function parseFrontmatter(content: string) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match?.[1]) throw new Error('No frontmatter found')
  // Simple YAML parser for name and description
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

function buildSkillsPrompt(skills: SkillMetadata[]): string {
  const skillsList = skills
    .map(s => `- ${s.name}: ${s.description}`)
    .join('\n')

  return `
## Skills

Use the \`loadSkill\` tool to load a skill when the user's request
would benefit from specialized instructions.

Available skills:
${skillsList}
`
}

export async function POST(req: Request) {
  const {
    messages,
    userID,
    teamID,
    template,
    model,
    config,
    currentFragment,
  }: {
    messages: any[]
    userID: string | undefined
    teamID: string | undefined
    template: any
    model: LLMModel
    config: LLMModelConfig
    currentFragment?: any
  } = await req.json()

  console.log('messages', messages)
  console.log('userID', userID)

  if (!messages || !Array.isArray(messages)) {
    return new Response(
      JSON.stringify({ error: 'Missing or invalid messages array' }),
      { status: 400 }
    )
  }

  const apiKey = process.env.DAYTONA_API_KEY
  const organizationId = process.env.DAYTONA_ORG_ID
  const apiUrl = process.env.DAYTONA_API_URL || 'https://app.daytona.io/api'

  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: 'Missing DAYTONA_API_KEY' }),
      { status: 500 }
    )
  }

  const daytona = new Daytona({ apiKey, organizationId, apiUrl })

  // Create a new sandbox with pre-built snapshot
  let sandbox
  try {
    sandbox = await daytona.create({
      snapshot: snapshotName,
      public: true,
      name: `skill-agent-${Date.now()}`,
      labels: {
        userID: userID ?? '',
        teamID: teamID ?? '',
      },
      autoDeleteInterval: 300, // Auto-delete after 5 minutes of inactivity
    })
  } catch (err: any) {
    console.error('Sandbox creation failed:', err.message)
    if (err.statusCode === 403 && err.message?.includes('memory limit')) {
      return new Response(
        JSON.stringify({ 
          error: 'Resource limit exceeded. Please try again later or contact support.',
          details: 'Daytona memory quota exceeded. Cleanup in progress.'
        }),
        { status: 503 }
      )
    }
    return new Response(
      JSON.stringify({ error: 'Failed to create sandbox', details: err.message }),
      { status: 500 }
    )
  }

  await sandbox.waitUntilStarted(300)

  // Get a signed preview URL for the sandbox (default port 80)
  const previewPort = 80
  const previewDuration = 86400 // 24 hours
  const signed = await sandbox.getSignedPreviewUrl(previewPort, previewDuration)

  // Session-based execution with log streaming support
  const sessionId = `session-${Date.now()}`
  await sandbox.process.createSession(sessionId)

  // Register sandbox for log streaming endpoint
  registerSandbox(sandbox.id, sandbox, sessionId)

  // Create tools using the abstracted sandbox tools
  const sandboxTools = createSandboxTools(sandbox, sessionId, [])

  // Discover skills using the sandbox filesystem helpers
  const skills = await discoverSkills(sandboxTools.readFileFn, sandboxTools.readdirFn, ['/home/daytona/skills/pdf-generator'])

  // Recreate tools with discovered skills for loadSkill tool
  const sandboxToolsWithSkills = createSandboxTools(sandbox, sessionId, skills)

  // Get model client
  const { model: modelNameString, apiKey: modelApiKey, ...modelParams } = config
  const modelClient = getModelClient(model, config)

  // Build system prompt with skills
  const systemPrompt = `
You are a helpful coding assistant with access to PDF processing skills.
When the user asks about PDF generation, manipulation, or extraction, use the loadSkill tool to get detailed instructions.
Then use the bash tool to execute commands and readFile tool to read files.
After completing the PDF generation, you must output a fragment object matching the fragment schema.
${buildSkillsPrompt(skills)}
`

  // Convert messages to AI SDK v5 format (uses 'parts' instead of 'content')
  const normalizedMessages = messages.map((msg: any) => {
    const textContent = typeof msg.content === 'string' 
      ? msg.content 
      : Array.isArray(msg.content) 
        ? msg.content.find((c: any) => c.type === 'text')?.text || ''
        : ''
    
    return {
      role: msg.role,
      parts: [{ type: 'text', text: textContent }],
    }
  })
  const modelMessages = await convertToModelMessages(normalizedMessages as any)

  // Use generateText with tools - let LLM use tools to generate PDF
  const result = await generateText({
    model: modelClient as unknown as LanguageModel,
    system: systemPrompt,
    messages: modelMessages,
    tools: {
      loadSkill: sandboxToolsWithSkills.loadSkill,
      readFile: sandboxToolsWithSkills.readFile,
      bash: sandboxToolsWithSkills.bash,
      bashStream: sandboxToolsWithSkills.bashStream,
    },
    maxRetries: 0,
    ...modelParams,
  })

  // Build response with preview URL and log streaming endpoint
  const response = new Response(
    JSON.stringify({
      commentary: result.text || 'PDF generation completed',
      template: 'pdf-generation',
      title: 'Offer Letter PDF',
      description: 'Generated offer letter PDF document',
      file_path: '/home/daytona/output.pdf',
      code: result.text,
      previewUrl: signed.url,
      sbxId: sandbox.id,
      logStreamUrl: `/api/sandbox-logs?sandboxId=${sandbox.id}`,
      sessionId,
    })
  )

  // Schedule sandbox cleanup after response (non-blocking)
  setTimeout(async () => {
    try {
      unregisterSandbox(sandbox.id)
      await sandbox.delete()
      console.log('Sandbox cleaned up:', sandbox.id)
    } catch {
      // Ignore cleanup errors
    }
  }, 60000) // Delete after 1 minute

  return response
}