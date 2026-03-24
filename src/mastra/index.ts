import { Mastra } from '@mastra/core'
import { skillAgent } from './agents/skill-agent'

export const mastra = new Mastra({
  agents: { skillAgent },
})
