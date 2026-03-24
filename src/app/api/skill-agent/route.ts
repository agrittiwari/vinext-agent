import { convertToModelMessages } from 'ai'
import { mainAgent } from '@/agents/main-agent'
import { AgentUIMessage } from '@/ai/agent'
import { Daytona } from '@daytonaio/sdk'

export const maxDuration = 300

// In-memory store for thread -> sandbox mapping
const threadSandboxes = new Map<string, { sandboxId: string; sessionId: string }>()

function getDaytona() {
  return new Daytona({
    apiKey: process.env.DAYTONA_API_KEY!,
    organizationId: process.env.DAYTONA_ORG_ID,
    apiUrl: process.env.DAYTONA_API_URL || 'https://app.daytona.io/api',
  })
}

async function createOrGetSandbox(threadId: string): Promise<{ sandboxId: string; sessionId: string }> {
  // Check if we already have a sandbox for this thread
  const existing = threadSandboxes.get(threadId)
  if (existing) {
    try {
      // Verify sandbox still exists
      const daytona = getDaytona()
      await daytona.get(existing.sandboxId)
      return existing
    } catch {
      // Sandbox was deleted, create a new one
      threadSandboxes.delete(threadId)
    }
  }

  // Create new sandbox
  const daytona = getDaytona()
  const sandbox = await daytona.create({
    snapshot: process.env.DAYTONA_SNAPSHOT_NAME || 'pdf-edit-minimal',
    public: true,
    name: `thread-${threadId}`,
    labels: {
      threadId,
    },
    autoDeleteInterval: 300,
  })

  await sandbox.waitUntilStarted(300)

  const sessionId = `session-${Date.now()}`
  await sandbox.process.createSession(sessionId)

  const entry = { sandboxId: sandbox.id, sessionId }
  threadSandboxes.set(threadId, entry)

  return entry
}

// GET /api/skill-agent?threadId=xxx
// Returns the sandboxId and sessionId for a given threadId
export async function GET(req: Request) {
  const url = new URL(req.url)
  const threadId = url.searchParams.get('threadId')

  if (!threadId) {
    return new Response(
      JSON.stringify({ error: 'threadId is required' }),
      { status: 400 }
    )
  }

  try {
    const { sandboxId, sessionId } = await createOrGetSandbox(threadId)
    return new Response(JSON.stringify({ sandboxId, sessionId }))
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: 'Failed to get sandbox', details: err.message }),
      { status: 500 }
    )
  }
}

// POST /api/skill-agent
// Streams agent response with sandbox context
export async function POST(req: Request) {
  const { messages, threadId }: { messages: AgentUIMessage[]; threadId?: string } = await req.json()

  if (!messages || !Array.isArray(messages)) {
    return new Response(
      JSON.stringify({ error: 'Missing or invalid messages array' }),
      { status: 400 }
    )
  }

  // Use provided threadId or generate one
  const activeThreadId = threadId || `thread-${Date.now()}`

  let sandboxId: string
  let sessionId: string

  try {
    const sandboxInfo = await createOrGetSandbox(activeThreadId)
    sandboxId = sandboxInfo.sandboxId
    sessionId = sandboxInfo.sessionId
  } catch (err: any) {
    console.error('Sandbox creation failed:', err.message)
    if (err.statusCode === 403 && err.message?.includes('memory limit')) {
      return new Response(
        JSON.stringify({
          error: 'Resource limit exceeded. Please try again later.',
          details: 'Daytona memory quota exceeded.'
        }),
        { status: 503 }
      )
    }
    return new Response(
      JSON.stringify({ error: 'Failed to create sandbox', details: err.message }),
      { status: 500 }
    )
  }

  // Inject sandboxId and sessionId into the system prompt
  const convertedMessages = await convertToModelMessages(messages)
  
  // Add data part with sandbox info that will be streamed to client
  const sandboxDataPart = {
    type: 'data-sandbox',
    data: { sandboxId, sessionId, threadId: activeThreadId }
  }
  
  const messagesWithSandbox = [
    { role: 'system' as const, content: `Sandbox context: sandboxId=${sandboxId}, sessionId=${sessionId}, threadId=${activeThreadId}` },
    ...convertedMessages
  ]

  const result = await mainAgent.stream({
    messages: messagesWithSandbox,
    experimental_onStart: (event: any) => {
      console.log('[Agent] Stream started with model:', event.model?.id)
    },
    experimental_onStepStart: (event: any) => {
      console.log('[Agent] Step started:', {
        stepNumber: event.stepNumber,
        hasText: !!event.text,
        toolCalls: event.toolCalls?.length || 0,
      })
    },
    experimental_onToolCallStart: (event: any) => {
      console.log('[Agent] Tool call started:', {
        toolName: event.toolCall?.toolName,
        toolCallId: event.toolCall?.toolCallId,
      })
    },
    experimental_onToolCallFinish: (event: any) => {
      console.log('[Agent] Tool call finished:', {
        toolName: event.toolCall?.toolName,
        toolCallId: event.toolCall?.toolCallId,
        hasResult: !!event.result,
      })
    },
    onStepFinish: (event: any) => {
      console.log('[Agent] Step finished:', {
        stepNumber: event.stepNumber,
        finishReason: event.finishReason,
        usage: {
          inputTokens: event.usage?.inputTokens,
          outputTokens: event.usage?.outputTokens,
        },
      })
    },
    onFinish: (event: any) => {
      console.log('[Agent] Stream finished:', {
        totalSteps: event.steps?.length,
        finishReason: event.finishReason,
        usage: {
          inputTokens: event.usage?.inputTokens,
          outputTokens: event.usage?.outputTokens,
        },
      })
    },
  })

  // Return threadId in headers for client to use
  const response = result.toUIMessageStreamResponse()
  response.headers.set('X-Thread-Id', activeThreadId)
  response.headers.set('X-Sandbox-Id', sandboxId)
  response.headers.set('X-Session-Id', sessionId)

  return response
}
