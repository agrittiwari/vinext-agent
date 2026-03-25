// Mastra AI - Commented out for Cloudflare Workers size limit
// import { handleChatStream } from '@mastra/ai-sdk'
import { createUIMessageStreamResponse } from 'ai'
// import { mastra } from '@/mastra'
import { NextResponse } from 'next/server'
// import { skillAgent } from '@/mastra/agents/skill-agent'

// Register agent with Mastra
// mastra.addAgent(skillAgent)

export async function POST(req: Request) {
  try {
    const params = await req.json()

    // Mastra chat - disabled for Cloudflare Workers
    // const stream = await handleChatStream({
    //   mastra,
    //   agentId: skillAgent.id,
    //   params: {
    //     ...params,
    //   },
    // })

    // Fallback response when Mastra is disabled
    return new Response(JSON.stringify({ 
      error: 'Mastra AI is temporarily disabled',
      message: 'This feature requires Cloudflare Workers paid plan due to size limits'
    }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' }
    })
  } catch (error: any) {
    console.error('Chat error:', error)
    return new Response(
      JSON.stringify({ error: error.message || 'Failed to process chat' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    )
  }
}

export async function GET() {
  return new Response(JSON.stringify([]), {
    headers: { 'Content-Type': 'application/json' }
  })
}
