import { handleChatStream } from '@mastra/ai-sdk'
import { createUIMessageStreamResponse } from 'ai'
import { mastra } from '@/mastra'
import { NextResponse } from 'next/server'
import { skillAgent } from '@/mastra/agents/skill-agent'

// Register agent with Mastra
mastra.addAgent(skillAgent)

export async function POST(req: Request) {
  try {
    const params = await req.json()

    const stream = await handleChatStream({
      mastra,
      agentId: skillAgent.id,
      params: {
        ...params,
      },
    })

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
