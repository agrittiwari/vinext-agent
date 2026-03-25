import { wrapLanguageModel } from 'ai'
import { openai } from '@ai-sdk/openai'
import { createWorkersAI } from 'workers-ai-provider'

// Workers AI model for Cloudflare deployment
let workersAIModel: ReturnType<ReturnType<typeof createWorkersAI>> | null = null

// Create model based on environment
function getBaseModel() {
  // Check if we're in Cloudflare Workers environment
  if (typeof globalThis !== 'undefined' && (globalThis as any).AI) {
    if (!workersAIModel) {
      const workersai = createWorkersAI({ binding: (globalThis as any).AI })
      workersAIModel = workersai('@cf/qwen/qwen2.5-coder-32b-instruct')
    }
    return workersAIModel
  }
  
  // Fallback to OpenAI for local development
  return openai(process.env.MODEL || 'gpt-4o')
}

const baseModel = getBaseModel()

// Only use DevTools middleware in development
const isDev = typeof process !== 'undefined' && process.env.NODE_ENV !== 'production'

let devModel = baseModel

if (isDev) {
  try {
    const { devToolsMiddleware } = require('@ai-sdk/devtools')
    devModel = wrapLanguageModel({
      model: baseModel as any,
      middleware: devToolsMiddleware(),
    })
  } catch (e) {
    // devtools not available
  }
}

export { devModel, baseModel }
