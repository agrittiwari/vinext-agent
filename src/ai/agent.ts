import type { LanguageModelUsage, InferAgentUIMessage } from 'ai'
import { mainAgent } from '@/agents/main-agent'

export const agent = mainAgent

export type AgentMetadata = { usage: LanguageModelUsage }
export type AgentUIMessage = InferAgentUIMessage<typeof agent, AgentMetadata>
