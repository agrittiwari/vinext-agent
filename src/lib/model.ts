import { wrapLanguageModel } from 'ai'
import { devToolsMiddleware } from '@ai-sdk/devtools'
import { openai } from '@ai-sdk/openai'

// OpenCode Provider - uncomment to switch to OpenCode SDK
import { opencode } from 'ai-sdk-provider-opencode-sdk'
const openCodeModel = opencode('mimo-v2-omni-free')

// Create the base model (switch between providers by changing this)
// const baseModel = openai(process.env.MODEL || 'gpt-4o')

// Wrap with DevTools middleware for local development
export const devModel = wrapLanguageModel({
  model: openCodeModel,
  middleware: devToolsMiddleware(),
})

// Export for agents that need the wrapped model
export { openCodeModel }
