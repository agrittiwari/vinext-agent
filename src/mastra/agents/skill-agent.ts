// Mastra AI Agent - Commented out for Cloudflare Workers size limit
// To re-enable: uncomment and upgrade Cloudflare Workers plan (10MB limit)
//
// import { Agent } from '@mastra/core/agent'
// import { createTool } from '@mastra/core/tools'
// import { z } from 'zod'
// import { createCodingGenerationAgent } from './coding-generation'
//
// const codingGenerationAgent = createCodingGenerationAgent()
//
// const pdfGenerationTool = createTool({
//   id: 'generatePdf',
//   description: 'Generate a PDF document',
//   inputSchema: z.object({
//     prompt: z.string().describe('Description of the PDF to generate'),
//     maxRetries: z.number().optional().default(3),
//   }),
//   execute: async ({ prompt }) => {
//     const result = await codingGenerationAgent.generate(`Generate a PDF: ${prompt}`)
//     return result.text
//   },
// })
//
// export const skillAgent = new Agent({
//   id: 'skill-agent',
//   name: 'Skill Agent',
//   instructions: 'You are a PDF processing assistant.',
//   model: 'openai/gpt-4o',
//   tools: { generatePdf: pdfGenerationTool },
//   defaultOptions: { maxSteps: 10 },
// })

// Placeholder export
export const skillAgent = null
