import { handleChatStream } from '@mastra/ai-sdk'
import { createUIMessageStreamResponse } from 'ai'
import { mastra } from '@/mastra'
import { NextResponse } from 'next/server'
import { createSkillAgent } from '@/mastra/agents/skill-agent'

export async function POST(req: Request) {
  try {
    const { agent, sandbox, sessionId } = await createSkillAgent()
    
    // Register agent with Mastra
    mastra.addAgent(agent)

    const params = await req.json()

    const stream = await handleChatStream({
      mastra,
      agentId: agent.id,
      params: {
        ...params,
      },
    })

    // Schedule cleanup
    setTimeout(async () => {
      try {
        await sandbox.delete()
        console.log('Sandbox cleaned up:', sandbox.id)
      } catch {
        // Ignore cleanup errors
      }
    }, 60000)

    return createUIMessageStreamResponse({ stream } as any)
  } catch (error: any) {
    console.error('Mastra chat error:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to process chat' },
      { status: 500 }
    )
  }
}

export async function GET() {
  return NextResponse.json([])
}
